"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { table } = require("../../src/p4/table");
const { decide } = require("../../src/p4/decision");
const { adapt } = require("../../src/project");
const { layout } = require("../../src/surface");
const { plan } = require("../../src/timeline");
const { plan: compile } = require("../../src/presentation/plan");

function trace(t) {
  let prior, cursor;
  const { game } = t.config;
  const log = [];
  function capture() {
    const facts = t.events(),
      view = t.view();
    if (facts[0]?.kind === "deal") prior = null;
    const next = layout(
      game,
      adapt(view, t.config, facts),
      [],
      892,
      333,
      prior,
    );
    const steps = plan(prior, next, facts);
    const batch = compile(game, 0, steps, cursor);
    assert.equal(batch.steps.length, steps.length);
    assert.equal(compile(game, 0, steps, batch.last).tracks.length, 0);
    for (const e of steps) {
      const source = facts[e.sourceIndex];
      assert.equal(source.handId, e.handId);
      assert.equal(source.revision, e.revision);
      for (const { from, to } of e.moves) {
        for (const p of [from, to]) {
          if (p.visibility === "back") assert.equal(p.face, undefined);
          if (p.visibility === "self") assert.equal(p.owner, 0);
          for (const key of [
            "html",
            "hand",
            "cards",
            "seed",
            "log",
            "wall",
            "deck",
            "rng",
            "result",
          ])
            assert.equal(key in p, false);
        }
      }
    }
    log.push(...steps);
    prior = next;
    cursor = batch.last;
    return steps;
  }
  async function play(choose = decide) {
    const r = await t.decide(choose);
    if (r.action) t.submit(t.command(r.action));
    return capture();
  }
  return { capture, play, log };
}
test("P4 opening → anonymous geometry → P3 order, hidden faces and duplicate suppression", () => {
  for (const [game, n, first, count] of [
    ["mah", 4, "Wall", 52],
    ["poker", 6, "Shuffle", 12],
    ["dd", 3, "Shuffle", 54],
  ]) {
    const t = table({ game, seed: 7, n });
    const steps = trace(t).capture();
    assert.equal(steps[0].kind, first);
    const cards = steps.find((x) => x.kind.endsWith("Deal")).moves;
    assert.equal(cards.length, count);
    assert.equal(
      cards.filter((m) => m.to.visibility === "self").length,
      game === "mah" ? 13 : game === "dd" ? 17 : 2,
    );
    assert.equal(cards.filter((m) => m.to.visibility === "public").length, 0);
    const pub = compile(game, null, steps);
    assert.ok(
      pub.tracks
        .filter((x) => x.kind.endsWith("Deal"))
        .every((x) => x.to.face === null),
    );
    if (game === "mah") {
      assert.equal(steps[0].moves.length, 136);
      assert.equal(steps.at(-1).moves[0].key, "w52");
      assert.deepEqual(
        cards.filter((m) => m.to.visibility === "self").map((m) => m.to.face),
        t.view().dealt.map((id) => "m" + id),
      );
    }
  }
});
test("P4 forced all-in → three burns and streets, showdown, exact payouts and championship", async () => {
  const t = table({ game: "poker", n: 2, mode: "tournament", seed: 10 });
  const { capture, play, log } = trace(t);
  capture();
  for (let k = 0; k < 5 && !t.view().done; k++)
    await play((v) => ({
      action: v.legal.canRaise
        ? { type: "raise", arg: v.legal.max }
        : { type: "call" },
    }));
  assert.equal(t.finished, true);
  const names = log.map((e) => e.kind);
  assert.deepEqual(
    names.slice(names.indexOf("Burn"), names.indexOf("Showdown") + 1),
    ["Burn", "Flop", "Burn", "Turn", "Burn", "River", "Showdown"],
  );
  assert.ok(names.includes("Champion"));
  assert.equal(names.at(-1), "Settle");
  assert.equal(
    log
      .find((e) => e.kind === "Award")
      .moves.reduce((a, m) => a + Number(m.to.face), 0),
    2000,
  );
  assert.ok(
    log
      .filter((e) => e.kind === "Burn")
      .every((e) => e.moves.every((m) => !m.from.face && !m.to.face)),
  );
});
test("Unclaimed DD deal sweeps with no bottom reveal, then actual landlord and anonymous hand", async () => {
  const t = table({ game: "dd", seed: 6 });
  const { capture, play, log } = trace(t);
  capture();
  for (let j = 0; j < 3; j++)
    await play(() => ({ action: { type: "bid", arg: 0 } }));
  assert.equal(log.filter((e) => e.kind === "Deal").length, 2);
  assert.ok(log.some((e) => e.kind === "Sweep" && e.moves.length === 54));
  assert.ok(!log.some((e) => e.kind === "RevealBottom"));
  const result = await play(() => ({ action: { type: "bid", arg: 3 } }));
  assert.ok(
    result
      .find((e) => e.kind === "TakeBottom")
      .moves.every(
        (m) => m.to.visibility === "back" && m.key.startsWith("back-"),
      ),
  );
  for (let j = 0; j < 150 && !t.view().done; j++) await play();
  assert.ok(log.some((e) => e.kind === "Play"));
  assert.equal(log.at(-1).kind, "Settle");
});
test("Real mahjong hands retain the river stop on an immediate claim and move the correct wall slots", async () => {
  const kinds = new Set();
  let claims = 0;
  for (const seed of [1, 2, 3, 4, 5, 9]) {
    const t = table({ game: "mah", seed });
    const { capture, play, log } = trace(t);
    capture();
    for (let j = 0; j < 200 && !t.view().done; j++) {
      const steps = await play();
      const discard = steps.find(
        (e) => e.kind === "Discard" || e.kind === "Riichi",
      );
      const claim = steps.find((e) =>
        ["Chi", "Pon", "OpenKan"].includes(e.kind),
      );
      if (discard && claim) {
        const cut = discard.moves[0];
        const taken = claim.moves.find((m) => m.key === cut.key);
        assert.equal(taken.from.x, cut.to.x);
        assert.equal(taken.from.y, cut.to.y);
        assert.notDeepEqual(
          [taken.to.x, taken.to.y],
          [taken.from.x, taken.from.y],
        );
        claims++;
      }
      const draw = steps.find((e) => e.kind === "Draw");
      if (draw)
        assert.equal(
          draw.moves[0].key,
          "w" + t.events()[draw.sourceIndex].slot,
        );
    }
    assert.equal(log.at(-1).kind, "Settle");
    for (const e of log) kinds.add(e.kind);
  }
  assert.ok(claims > 0, JSON.stringify([...kinds]));
});
test("Closed kan moves exactly the four announced tiles, anonymizes the ends and draws from the dead wall", async () => {
  const t = table({ game: "mah", seed: 63 });
  const { capture, play } = trace(t);
  capture();
  const original = t.view();
  const kind = original.legal.kan[0],
    own = original.hand.filter((t) => t.t === kind).map((t) => "m" + t.id);
  assert.equal(own.length, 4);
  const steps = await play(() => ({ action: { type: "ankan", arg: kind } }));
  const kan = steps.find((e) => e.kind === "ClosedKan");
  assert.deepEqual(kan.moves.map((m) => m.key).sort(), own.sort());
  const ends = kan.moves.filter((m) => m.to.visibility === "back");
  assert.equal(ends.length, 2);
  assert.ok(ends.every((m) => m.to.key.startsWith("mhidden-")));
  assert.equal(steps.at(-2).kind, "Indicator");
  assert.equal(steps.at(-1).kind, "Draw");
  assert.equal(steps.at(-1).moves[0].key, "w134");
});
test("Real rob order distinguishes 不叫 from the 不抢 recording", async () => {
  const t = table({ game: "dd", mode: "rob", seed: 18 });
  const { capture, play } = trace(t);
  capture();
  const [first] = await play(() => ({ action: { type: "bid", arg: 0 } }));
  assert.equal(first.kind, "Decline");
  assert.equal(
    compile("dd", 0, [first]).cues.filter((c) => c.channel === "voice").length,
    0,
  );
  const [bid] = await play(() => ({ action: { type: "bid", arg: 1 } }));
  assert.equal(bid.kind, "Bid");
  const [rob] = await play(() => ({ action: { type: "bid", arg: 1 } }));
  assert.equal(rob.kind, "Rob");
  const [decline] = await play(() => ({ action: { type: "bid", arg: 0 } }));
  assert.equal(
    compile("dd", 0, [decline]).cues.find((c) => c.channel === "voice").name,
    "decline",
  );
});

test("DD 14 legal leads × 3 speakers map once, including the multiplier accents", async () => {
  const { ddCandidates, ddNames } = require("../../src/landlord");
  const { restore } = require("../../src/p4/table");
  const { voiceFor, voiceClip } = require("../../src/audio/cast");
  // Each seed starts from a real deal. Branch only via a verified checkpoint
  // and choose each lead from the acting seat's own legal candidates.
  const seeds = [
    [1, 3, 22],
    [1, 17, 23],
    [1, 10, 15],
  ];
  const board = (t) => layout("dd", adapt(t.view(), t.config), [], 892, 333);
  for (const [actor, deals] of seeds.entries()) {
    const seen = new Set();
    for (const seed of deals) {
      const t = table({ game: "dd", seed });
      for (let i = 0; i <= actor; i++) {
        const action = { type: "bid", arg: i === actor ? 3 : 0 };
        if (i) await t.decide(() => ({ action }));
        else t.submit(t.command(action));
      }
      const before = board(t);
      let options;
      await t.decide((v) => {
        options = ddCandidates(v.hand, null, true);
        return null;
      });
      for (const {
        combo: { type },
        cards,
      } of options) {
        if (seen.has(type)) continue;
        seen.add(type);
        const branch = restore(t.checkpoint());
        const action = { type: "play", arg: cards.map((c) => c.id) };
        if (actor) await branch.decide(() => ({ action }));
        else branch.submit(branch.command(action));
        const steps = plan(before, board(branch), branch.events());
        assert.equal(steps[0].combo, type);
        const batch = compile("dd", 0, steps, null, voiceFor);
        const voices = batch.cues.filter((c) => c.channel === "voice");
        assert.equal(voices.length, 1);
        const [cue] = voices;
        assert.equal(cue.actor, actor);
        assert.equal(voiceClip(cue).key, [7, 3, 2][actor] + "." + type);
        const kind = { bomb: "Bomb", rocket: "Rocket" }[type] ?? "Play";
        assert.equal(cue.at, batch.steps.find((s) => s.kind === kind).start);
      }
    }
    assert.equal(seen.size, 14);
    assert.deepEqual(seen, new Set(Object.keys(ddNames)));
  }
});

test("Pass badge, persistent seat label, button and replay agree after restoring", async () => {
  const { restore } = require("../../src/p4/table");
  const { history } = require("../../src/history");
  const t = table({ game: "dd", seed: 1 });
  const { capture, play } = trace(t);
  capture();
  await play(() => ({ action: { type: "bid", arg: 0 } }));
  await play(() => ({ action: { type: "bid", arg: 3 } }));
  await play((v) => ({ action: { type: "play", arg: [v.hand[0].id] } }));
  const [step] = await play(() => ({ action: { type: "pass" } }));
  assert.equal(step.moves[0].to.face, "Pass");
  const next = restore(t.checkpoint());
  const g = adapt(next.view(), next.config);
  const surface = layout("dd", g, [], 892, 333);
  assert.equal(surface.parts.get("said2").html, "Pass");
  assert.match(
    require("../../src/view").table("dd", g, []).controls,
    /data-cmd="pass"[^>]*>Pass<\/button>/,
  );
  const h = history();
  const review = await h.open("history", 0, (p) => next.replay(p));
  assert.match(review.body, / Pass/);
  next.submit(next.command({ type: "pass" }));
  assert.deepEqual(h.describe(next.events(), "dd"), [
    "你 Pass",
    "两家 Pass，重新领出",
  ]);
});

test("DD recording audit rejects missing, duplicate, late and collapsed calls", () => {
  const { verifyActions } = require("../r1/films-audit");
  const actions = [
    { kind: "bid", mode: "bid", bid: 0 },
    { kind: "bid", mode: "rob", bid: 0, rob: true },
    { kind: "play", combo: "triple1" },
    { kind: "pass" },
    { kind: "play", combo: "plane2" },
    { kind: "play", combo: "bomb" },
    { kind: "multiplier", cause: "bomb" },
  ].map((a) => ({ ...a, actor: 1, revision: 1 }));
  const steps = [
    "decline",
    "decline",
    "play",
    "pass",
    "play",
    "play",
    "bomb",
  ].map((event, at) => ({ event, at }));
  const report = { id: "dd", opponentDelay: 480, actions, steps };
  const sources = ["decline", "noRob", "triple1", "pass", "plane2", "", "bomb"]
    .map((name, at) => name && { name: "zh0/3." + name, at })
    .filter(Boolean);
  const audit = (sources) => verifyActions(report, { sources });
  audit(sources);
  assert.equal(report.voiceChecks.length, 6);
  for (const item of sources)
    assert.throws(
      () => audit(sources.filter((c) => c !== item)),
      /Missing DD speech/,
    );
  assert.throws(() => audit([...sources, sources[2]]), /Speech without action/);
  assert.throws(
    () => audit([{ ...sources[0], at: 0.15 }]),
    /Speech without action/,
  );
  assert.throws(() => audit([{ name: "zh0/3.triple", at: 2 }]), /expectedClip/);
  assert.throws(() => audit([{ name: "zh0/3.plane", at: 4 }]), /expectedClip/);
  assert.throws(
    () => audit([{ name: "zh0/3.bomb", at: 5 }]),
    /Speech without action/,
  );
});
