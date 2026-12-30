"use strict";
// node build.js && node qa/dd-voices.js [new-output-directory]
// Fixed legal actions, not random match footage or a listening verdict.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { table } = require("../src/p4/table");
const { ddNames, ddCandidates } = require("../src/landlord");
const { adapt } = require("../src/project");
const { layout } = require("../src/surface");
const { plan } = require("../src/timeline");
const { plan: compile } = require("../src/presentation/plan");
const { voiceFor, voiceClip } = require("../src/audio/cast");
const { chromium } = require("playwright");
const ids = [7, 3, 2];
const labels = {
  bid1: "一分",
  bid2: "二分",
  bid3: "三分",
  bid: "叫地主",
  rob: "抢地主",
  decline: "不叫",
  noRob: "不抢",
  ...ddNames,
  pass: "Pass",
};
assert.equal(Object.keys(ddNames).length, 14);
assert.equal(Object.keys(labels).length, 22);
const expected = (actor, name) => ({
  pack: ids[actor] < 4 ? "zh0" : "zh4",
  key: ids[actor] + "." + name,
});
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const out = path.resolve(
  process.argv[2] ||
    path.join(
      "evidence",
      "dd-voices",
      new Date().toISOString().replace(/[:.]/g, "-"),
    ),
);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.mkdirSync(out);
const write = (file, data) => fs.writeFileSync(path.join(out, file), data);
const report = {
  scope:
    "Legal scripted P4 fixtures, P3 steps and Chromium Web Audio voice bus. No live UI, microphone or physical speaker measurement.",
  ids,
  labels,
  packs: {},
  matrix: [],
  sequences: [],
  captures: [],
  errors: [],
};
const save = () => write("report.json", JSON.stringify(report, null, 2));
const errors = report.errors;
const banks = {};
const bid = (arg) => ({ type: "bid", arg });
const pass = { type: "pass" };
// Find distinct original deals only via the acting player's own legal view.
function play(name) {
  return (v) => {
    const option = ddCandidates(v.hand, v.current?.combo, true).find(
      (x) => x.combo.type === name,
    );
    assert.ok(option, name);
    return { type: "play", arg: option.cards.map((c) => c.id) };
  };
}
async function fixture(mode, seed, commands) {
  const t = table({ game: "dd", mode, seed });
  let prior, cursor;
  function capture() {
    const facts = t.events();
    const next = layout(
      "dd",
      adapt(t.view(), t.config, facts),
      [],
      892,
      355,
      prior,
    );
    const steps = plan(prior, next, facts);
    const batch = compile("dd", 0, steps, cursor, voiceFor);
    cursor = batch.last;
    prior = next;
    assert.deepEqual(compile("dd", 0, steps, cursor, voiceFor).cues, []);
    return { facts, steps, batch };
  }
  capture();
  const rows = [];
  for (const cmd of commands) {
    let action;
    const actor = t.cursor.seat;
    const r = await t.decide((view) => {
      assert.equal(view.seat, actor);
      action = typeof cmd === "function" ? cmd(view) : cmd;
      return { action };
    });
    if (r.action) t.submit(t.command(r.action));
    const { facts, steps, batch } = capture();
    const cues = batch.cues.filter((c) => c.channel === "voice");
    const sources = steps.filter((e) =>
      compile("dd", 0, [e], null, voiceFor).cues.some(
        (c) => c.channel === "voice",
      ),
    );
    const ref = sources.length === 1 ? facts[sources[0].sourceIndex] : null;
    rows.push({
      action,
      actor,
      revision: t.cursor.expectedRevision,
      fact: facts[0],
      kind: sources[0]?.kind,
      source: ref?.kind,
      cues,
      steps,
      windowMs: batch.end,
    });
  }
  return rows;
}
function check(row, name, actor) {
  const { cues, source, fact, kind } = row;
  assert.equal(actor, row.actor);
  assert.equal(fact.actor, actor);
  if (Object.hasOwn(ddNames, name)) assert.equal(fact.combo.type, name);
  const ref = expected(actor, name);
  const problems = [];
  const target =
    name === "bomb" || name === "rocket"
      ? "multiplier"
      : Object.hasOwn(ddNames, name)
        ? "play"
        : name === "pass"
          ? "pass"
          : "bid";
  if (
    cues.length !== 1 ||
    cues[0].actor !== actor ||
    cues[0].name !== name ||
    source !== target
  )
    problems.push("voice cue or triggering event mismatch");
  if (target === "multiplier" && kind !== (name === "bomb" ? "Bomb" : "Rocket"))
    problems.push("expected multiplier accent");
  if (cues.length === 1) {
    const got = voiceClip(cues[0]);
    if (got?.key !== ref.key || got.pack !== ref.pack)
      problems.push("incorrect voice");
  }
  const slice = banks[ref.pack][ref.key];
  if (
    !Array.isArray(slice) ||
    !slice.every(Number.isFinite) ||
    !(slice[0] >= 0 && slice[1] > 0)
  )
    problems.push("missing or malformed slice");
  if (problems.length) errors.push({ actor, name, problems });
  return { name, actor, ref, slice, cues, kind, source, problems };
}
async function matrix() {
  // Each seed supplies the requested shape after that seat bids 3 points.
  const seeds = [
    [1, 1, 1, 1, 1, 1, 4, 1, 1, 1, 3, 3, 3, 19],
    [1, 1, 2, 2, 2, 1, 1, 16, 16, 16, 23, 23, 23, 4],
    [1, 1, 1, 1, 1, 1, 2, 10, 10, 10, 4, 4, 4, 15],
  ];
  const lead = (actor) => [...Array(actor).fill(bid(0)), bid(3)];
  for (let actor = 0; actor < 3; actor++) {
    const skip = Array(actor).fill(bid(0));
    for (const name of Object.keys(labels)) {
      let seed = 1,
        mode = "bid",
        commands;
      if (Object.hasOwn(ddNames, name)) {
        seed = seeds[actor][Object.keys(ddNames).indexOf(name)];
        commands = [...lead(actor), play(name)];
      } else if (name === "pass") {
        commands = [...lead((actor + 2) % 3), play("single"), pass];
      } else if (/^bid\d$/.test(name)) commands = [...skip, bid(+name.at(-1))];
      else {
        mode = "rob";
        commands =
          name === "bid" || name === "decline"
            ? [...skip, bid(name === "bid" ? 1 : 0)]
            : [
                ...[[1, 1, 0], [1], [1, 0]][actor].map(bid),
                bid(name === "rob" ? 1 : 0),
              ];
      }
      const rows = await fixture(mode, seed, commands);
      const row = rows.at(-1);
      report.matrix.push({
        ...check(row, name, actor),
        mode,
        seed,
        actions: rows.map((r) => r.action),
        fact: row.fact,
      });
    }
  }
  assert.equal(new Set(report.matrix.map((r) => r.ref.key)).size, 66);
  const slices = report.matrix
    .filter((r) => r.slice)
    .map((r) => r.ref.pack + "." + r.slice.join("/"));
  if (new Set(slices).size !== slices.length)
    errors.push("different syllables or actors share a slice");
  // Bidding, bottom reveal, consecutive passes and actual multiplier actions.
  const sequences = [];
  for (const [mode, seed, bids, names] of [
    [
      "bid",
      15,
      [1, 2, 3],
      ["bid1", "bid2", "bid3", "pair", "pass", "pass", "rocket"],
    ],
    [
      "rob",
      23,
      [1, 1, 0, 0],
      ["bid", "rob", "noRob", "noRob", "single", "pass", "pass", "bomb"],
    ],
  ]) {
    const rows = await fixture(mode, seed, [
      ...bids.map(bid),
      mode === "bid"
        ? play("pair")
        : (v) => ({ type: "play", arg: [v.hand.at(-1).id] }),
      pass,
      pass,
      play(names.at(-1)),
    ]);
    const list = rows.map((r, i) => ({
      ...check(r, names[i], r.actor),
      action: r.action,
      windowMs: r.windowMs,
    }));
    report.sequences.push({ mode, seed, list });
    sequences.push({ mode, list, steps: rows.map((r) => r.steps) });
  }
  return sequences;
}

// Mirror the mixer's existing gain outputs. Only speech is enabled.
// The silent output of the meter is separate from the unmodified destination.
async function openTap() {
  const gains = [],
    sources = [],
    hashes = new WeakMap();
  const connect = AudioNode.prototype.connect,
    start = AudioBufferSourceNode.prototype.start;
  const decode = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = function (bytes, ...args) {
    const digest = crypto.subtle
      .digest("SHA-256", bytes)
      .then((buf) =>
        Array.from(new Uint8Array(buf), (x) =>
          x.toString(16).padStart(2, "0"),
        ).join(""),
      );
    const result = decode.call(this, bytes, ...args);
    result.then((b) => hashes.set(b, digest));
    return result;
  };
  AudioNode.prototype.connect = function (dst, ...args) {
    if (this instanceof GainNode && dst === this.context.destination)
      gains.push(this);
    return connect.call(this, dst, ...args);
  };
  AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
    const row = {
      hash: hashes.get(this.buffer),
      called: this.context.currentTime,
      when,
      offset,
      duration,
      rate: this.playbackRate.value,
      detune: this.detune.value,
    };
    this.addEventListener(
      "ended",
      () => (row.ended = this.context.currentTime),
    );
    sources.push(row);
    return start.call(this, when, offset, duration);
  };
  const audio = window.localMixer();
  audio.set("fx", 0);
  audio.set("music", 0);
  audio.prepare("dd");
  if (!(await audio.unlock())) throw Error("audio did not unlock");
  if (gains.length !== 3) throw Error("missing buses");
  const ctx = gains[0].context,
    rate = ctx.sampleRate;
  const url = URL.createObjectURL(
    new Blob(
      [
        `
    registerProcessor("tap",class extends AudioWorkletProcessor {
      serial=0;
      process(inputs) {
        const samples=inputs[0][0] || new Float32Array(128);
        this.port.postMessage({serial:this.serial++,frame:currentFrame,samples});
        return true;
      }
    });
  `,
      ],
      { type: "text/javascript" },
    ),
  );
  await ctx.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const meter = new AudioWorkletNode(ctx, "tap", {
    channelCount: 1,
    channelCountMode: "explicit",
  });
  for (const gain of gains) gain.connect(meter);
  meter.connect(ctx.destination);
  let blocks = [];
  meter.port.onmessage = ({ data }) => blocks.push(data);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  window.listen = async ({ list, steps }) => {
    blocks = [];
    sources.length = 0;
    const calls = [];
    let player;
    if (steps)
      player = window.presenter({
        audio,
        game: "dd",
        viewer: 0,
        speed: "normal",
        stage: { draw() {}, remove() {}, sync() {} },
      });
    await wait(160);
    for (const [i, r] of list.entries()) {
      const at = ctx.currentTime;
      if (steps) {
        const status = await player.play(steps[i], []);
        if (status !== "finished") throw Error(status);
        calls.push({ at, end: ctx.currentTime });
        // The human seat may respond immediately. Only automated seats get the standard delay.
        if (i + 1 < list.length && list[i + 1].actor !== 0) await wait(480);
      } else {
        const ok = audio.cue(r.cues[0], "normal");
        calls.push({ at, ok: !!ok });
        await wait(1000 * r.slice[1] + 220);
      }
    }
    await wait(steps ? 1400 : 180);
    const data = blocks;
    const first = data[0].frame;
    // Chromium may report the same currentFrame for adjacent render
    // quanta and catch up in the next block. Preserve every sample in
    // worklet order and check serial continuity and the audio clock.
    const pcm = new Int16Array(data.reduce((n, b) => n + b.samples.length, 0));
    const clockOffsets = [];
    let index = 0,
      clipped = 0;
    for (const [k, { serial, frame, samples }] of data.entries()) {
      if (serial !== data[0].serial + k) throw Error("missing worklet quantum");
      const drift = frame - first - index;
      if (drift) clockOffsets.push({ k, drift });
      if (Math.abs(drift) > samples.length)
        throw Error("audio clock diverged: " + drift);
      for (const sample of samples) {
        if (Math.abs(sample) >= 1) clipped++;
        pcm[index++] = Math.round(Math.max(-1, Math.min(1, sample)) * 32767);
      }
    }
    if (player) {
      player.destroy();
      await audio.unlock();
    }
    const bytes = new Uint8Array(pcm.buffer);
    let s = "";
    for (let i = 0; i < bytes.length; i += 16384)
      s += String.fromCharCode(...bytes.subarray(i, i + 16384));
    return {
      rate,
      first,
      calls,
      clipped,
      clockOffsets,
      sources: await Promise.all(
        sources.map(async (row) => ({ ...row, hash: await row.hash })),
      ),
      base64: btoa(s),
    };
  };
  await wait(180);
}
function exportAudio(id, pcm, rate) {
  const wav = path.join(out, id + ".wav");
  const ffmpeg = (args, input) =>
    execFileSync("ffmpeg", ["-v", "error", "-n", ...args], {
      input,
      windowsHide: true,
    });
  ffmpeg(
    ["-f", "s16le", "-ar", String(rate), "-ac", "1", "-i", "pipe:0", wav],
    pcm,
  );
  ffmpeg([
    "-i",
    wav,
    "-c:a",
    "libmp3lame",
    "-b:a",
    "160k",
    path.join(out, id + ".mp3"),
  ]);
  return sha(fs.readFileSync(wav));
}
async function capture(page, id, list, steps) {
  const { base64, ...mix } = await page.evaluate(
    (input) => window.listen(input),
    { list, steps },
  );
  const pcm = Buffer.from(base64, "base64");
  const result = {
    id,
    ...mix,
    sha256: exportAudio(id, pcm, mix.rate),
    timeline: [],
  };
  report.captures.push(result);
  if (mix.clipped) errors.push({ id, clipped: mix.clipped });
  if (mix.sources.length !== list.length)
    errors.push({ id, actual: mix.sources.length, want: list.length });
  const lines = ["start_s\tend_s\tactor\tkey\taction\tlabel"];
  for (const [i, row] of list.entries()) {
    const source = mix.sources[i],
      call = mix.calls[i];
    const issue = (reason) =>
      errors.push({ id, index: i, expected: row.ref.key, reason });
    if (!source) {
      issue("source missing");
      continue;
    }
    const { when, duration, offset, ended, called } = source;
    const [target, length] = row.slice;
    if (
      source.hash !== report.packs[row.ref.pack] ||
      offset !== target ||
      duration !== length
    )
      issue("wrong pack, offset or duration");
    if (source.rate !== 1 || source.detune !== 0)
      issue("unnatural rate or pitch");
    // The audio clock can advance between the mixer's currentTime read
    // and start(). A past time means start immediately, never retroactively.
    const onset = Math.max(when, called);
    if (when - called > 0.140001) issue("late voice start");
    if (!ended || ended < onset + duration - 128 / mix.rate - 1e-6)
      issue("source did not finish");
    if (when < call.at || (steps && onset >= call.end))
      issue("start outside action");
    if (!steps && !call.ok) issue("mixer refused cue");
    const prev = mix.sources[i - 1];
    if (
      prev &&
      onset < Math.max(prev.called, prev.when) + prev.duration - 1 / mix.rate
    )
      issue("voice overlap");
    const start = Math.round(onset * mix.rate) - mix.first,
      end = start + Math.round(duration * mix.rate);
    if (start < 0 || end * 2 > pcm.length) {
      issue("incomplete PCM capture");
      continue;
    }
    let peak = 0;
    for (let j = start; j < end; j++)
      peak = Math.max(peak, Math.abs(pcm.readInt16LE(2 * j)));
    if (!peak) issue("silent PCM");
    const from = start / mix.rate,
      to = end / mix.rate;
    result.timeline.push({
      from,
      to,
      key: row.ref.key,
      actor: row.actor,
      peak,
    });
    lines.push(
      [
        from.toFixed(3),
        to.toFixed(3),
        row.actor,
        row.ref.key,
        row.name,
        labels[row.name],
      ].join("\t"),
    );
  }
  write(id + ".tsv", lines.join("\n") + "\n");
  save();
}
async function main() {
  const html = fs.readFileSync("dist/index.html");
  report.head = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  report.html = sha(html);
  for (const pack of ["zh0", "zh4"]) {
    banks[pack] = require("../src/audio/" + pack + ".json");
    const bytes = fs.readFileSync("src/audio/" + pack + ".mp3");
    assert.ok(
      html.includes(bytes.toString("base64")),
      "wrong audio bank in dist: " + pack,
    );
    report.packs[pack] = sha(bytes);
  }
  const sequences = await matrix();
  save();
  const script = require("esbuild").buildSync({
    stdin: {
      contents:
        'window.localMixer=require("./src/audio/local").localMixer;window.presenter=require("./src/presentation").presenter;',
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    loader: { ".mp3": "base64" },
    target: "es2022",
  }).outputFiles[0].text;
  report.probeHash = sha(script);
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    report.chromium = browser.version();
    const page = await browser.newPage({ offline: true });
    page.on("pageerror", (err) => errors.push(err.message));
    const origin = "http://127.0.0.1/voice-qa";
    await page.route("**/*", (r) =>
      r.request().url() === origin
        ? r.fulfill({ contentType: "text/html", body: "<title>DD QA</title>" })
        : r.abort(),
    );
    await page.goto(origin);
    await page.addScriptTag({ content: script });
    await page.evaluate(openTap);
    for (const actor of [0, 1, 2]) {
      const list = report.matrix.filter(
        (r) => r.actor === actor && !r.problems.length,
      );
      if (list.length)
        await capture(
          page,
          "actor-" + actor + (list.length === 22 ? "" : "-incomplete"),
          list,
        );
    }
    for (const seq of sequences)
      if (seq.list.every((r) => !r.problems.length))
        await capture(page, "sequence-" + seq.mode, seq.list, seq.steps);
    if (report.captures.length !== 5)
      errors.push("missing sequence or speaker");
  } finally {
    await browser.close();
  }
}
console.log(out);
main()
  .catch((e) => errors.push(e.stack))
  .finally(() => {
    report.status = errors.length ? "FAIL" : "PASS";
    save();
    console.log(
      report.status,
      report.matrix.filter((r) => !r.problems.length).length,
      "/66",
      report.captures.map((r) => [r.id, r.sources.length]),
      errors.slice(0, 4),
      errors.at(-1),
    );
    if (errors.length) process.exitCode = 1;
  });
