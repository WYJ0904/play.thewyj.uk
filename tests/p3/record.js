"use strict";
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");
const { pathToFileURL } = require("node:url");
const { fixture } = require("../../demo/p3/fixtures");
const dir = "evidence/p3";
const url = pathToFileURL(path.resolve("dist/p3/index.html")).href;
function captureMix() {
  // Branch the same three gain nodes to a recorder, without microphone or OS loopback.
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (dest === this.context.destination && this instanceof GainNode) {
      if (!window.recording) {
        const sink = this.context.createMediaStreamDestination();
        const rec = new MediaRecorder(sink.stream, {
          mimeType: "audio/webm;codecs=opus",
        });
        const chunks = [];
        rec.ondataavailable = (e) => chunks.push(e.data);
        const result = new Promise(
          (resolve) =>
            (rec.onstop = () => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result.split(",")[1]);
              reader.readAsDataURL(new Blob(chunks));
            }),
        );

        window.recording = { sink, rec, result };
      }
      connect.call(this, window.recording.sink);
    }
    return connect.call(this, dest, ...rest);
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (!window.sources) {
      window.recording.start =
        (performance.timeOrigin + performance.now()) / 1000;
      window.recording.rec.start();
      const stop = this.stop.bind(this);
      this.stop = (...a) => {
        window.recording.end =
          (performance.timeOrigin + performance.now()) / 1000;
        window.recording.rec.stop();
        return stop(...a);
      };
    }
    window.sources = (window.sources || 0) + 1;
    return start.apply(this, args);
  };
}
async function record(browser, game) {
  const p = await browser.newPage({
    offline: true,
    viewport: { width: 1280, height: 820 },
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  await p.addInitScript(captureMix);
  await p.goto(url + "#" + game);
  const cdp = await p.context().newCDPSession(p);
  const frames = [],
    folder = fs.mkdtempSync(dir + "/" + game + "-");
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    frames.push({ t: metadata.timestamp, jpeg: data });
  });
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 92,
    everyNthFrame: 1,
  });
  await p.waitForTimeout(500);
  await p.locator("#play").click();
  await p.mouse.move(0, 0);
  await p.waitForSelector('#play[aria-label="暂停"]');
  await p.waitForSelector('#play[aria-label="播放"]', { timeout: 45000 });
  await p.waitForTimeout(500);
  const data = await p.evaluate(async () => {
    const end = (performance.timeOrigin + performance.now()) / 1000;
    return {
      end,
      began: window.recording.start,
      finished: window.recording.end,
      sources: window.sources,
      base64: await window.recording.result,
    };
  });
  await cdp.send("Page.stopScreencast");
  await p.close();
  assert.deepEqual(errors, []);
  assert.ok(data.sources > 10);
  assert.ok(frames.length > 80);
  fs.writeFileSync(folder + "/mix.webm", Buffer.from(data.base64, "base64"));
  const length = Number(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "packet=pts_time",
        "-of",
        "csv=p=0",
        folder + "/mix.webm",
      ],
      { encoding: "utf8" },
    )
      .trim()
      .split(/\s+/)
      .at(-1),
  );
  const origin = data.began - 0.38;
  const offset = data.began - origin;
  const rate = (length + 0.02) / (data.finished - data.began);
  assert.ok(Math.abs(1 - rate) < 0.055, JSON.stringify({ length, rate }));
  frames.sort((a, b) => a.t - b.t);
  assert.ok(frames[0].t < data.began && frames.at(-1).t >= data.finished - 0.1);
  let j = 0,
    unique = 0,
    previous = -1;
  const out = fs.openSync(folder + "/frames.mjpg", "w");
  for (let i = 0; origin + i / 30 < data.end; i++) {
    while (j + 1 < frames.length && frames[j + 1].t <= origin + i / 30) j++;
    if (j !== previous) unique++;
    previous = j;
    fs.writeSync(out, Buffer.from(frames[j].jpeg, "base64"));
  }
  fs.closeSync(out);
  const ff = (...args) =>
    execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
  ff(
    "-f",
    "mjpeg",
    "-framerate",
    "30",
    "-i",
    folder + "/frames.mjpg",
    "-itsoffset",
    String(offset),
    "-i",
    folder + "/mix.webm",
    "-af",
    "atempo=" + rate,
    "-vf",
    "format=yuv420p",
    "-c:v",
    "libx264",
    "-threads",
    "4",
    "-preset",
    "veryfast",
    "-crf",
    "17",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-movflags",
    "+faststart",
    dir + "/" + game + ".mp4",
  );
  const { timeline, events } = fixture(game);
  const index = events.findIndex(
    (e) => e.kind === { mah: "Pon", poker: "Flop", dd: "Rocket" }[game],
  );
  const lead = { mah: 0.42, poker: 0.35, dd: 0.65 }[game];
  const duration = { mah: 3.24, poker: 2.99, dd: 4.03 }[game];
  const from = offset + timeline.steps[index].start / 1000 - lead;
  ff(
    "-ss",
    String(Math.max(0, from)),
    "-i",
    dir + "/" + game + ".mp4",
    "-t",
    String(duration),
    "-af",
    "afade=t=in:d=0.03,afade=t=out:st=" + (duration - 0.08) + ":d=0.08",
    "-threads",
    "4",
    "-c:v",
    "libx264",
    "-crf",
    "17",
    "-c:a",
    "aac",
    dir + "/" + game + "-clip.mp4",
  );
  ff("-i", dir + "/" + game + ".mp4", "-f", "null", "-");
  fs.unlinkSync(folder + "/frames.mjpg");
  console.log(
    JSON.stringify({
      game,
      chromium: browser.version(),
      frames: frames.length,
      sources: data.sources,
      length,
      offset,
      rate,
      unique,
      folder,
      errors,
    }),
  );
}
(async () => {
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    for (const game of process.argv.length > 2
      ? process.argv.slice(2)
      : ["mah", "poker", "dd"])
      await record(browser, game);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
