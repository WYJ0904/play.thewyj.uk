"use strict";
// Deterministic legal inputs only. This produces animation traces, not video.
const fs = require("node:fs");
const { a, G } = require("./common");
const { table } = require("../src/p4/table");
const { adapt } = require("../src/project");
const { layout } = require("../src/surface");
const { plan } = require("../src/timeline");
const { plan: compile } = require("../src/presentation/plan");
const { sample } = require("../src/presentation/motion");
const chankan = require("./chankan");

async function scenario(config, expected, choose) {
  const t = table({ game: "mah", ...config });
  const history = [],
    traces = [];
  let scene, cursor;
  function capture() {
    const v = t.view(),
      facts = t.events();
    a.equal(G.sum(v.scores) + 1000 * v.sticks, 100000);
    const next = layout("mah", adapt(v, t.config, facts), [], 892, 355, scene);
    const steps = plan(scene, next, facts);
    const batch = compile("mah", 0, steps, cursor);
    a.equal(compile("mah", 0, steps, batch.last).tracks.length, 0);
    scene = next;
    cursor = batch.last;
    const focus = batch.steps.find(
      (e) => e.kind === expected || e.kind === "DeclareKan",
    );
    if (!focus) return false;
    const poses = batch.tracks.map((track) => {
      const mid = sample(track, track.start + track.duration / 2);
      a.ok([mid.x, mid.y, mid.w, mid.h].every(Number.isFinite));
      a.deepEqual(sample(track, batch.end), track.to);
      return mid;
    });
    traces.push({ revision: t.cursor.expectedRevision, facts, batch, poses });
    if (focus.kind === "DeclareKan") {
      a.equal(v.phase, "offer");
      a.equal(v.legal.type, "ron");
      a.equal(v.indicators.length, 1);
      a.deepEqual(
        facts.map((f) => f.kind),
        ["kakan"],
      );
      const replay = t.replay();
      const pub = replay.at(replay.length - 1);
      a.equal(pub.view.turn, null);
      a.equal(pub.view.seat, null);
      a.doesNotMatch(
        JSON.stringify(pub),
        /"(legal|hand|drawn|wall|seed|winners|shown|ura|score)":/,
      );
      return false;
    }
    a.ok(batch.tracks.some((m) => m.kind === expected));
    const kinds = batch.steps.map((s) => s.kind);
    if (expected.endsWith("Kan")) {
      a.deepEqual(kinds.slice(-2), ["Indicator", "Draw"]);
      a.equal(facts.at(-1).rinshan, true);
      a.equal(v.indicators.length, 2);
      const draw = batch.tracks.find((m) => m.kind === "Draw");
      a.equal(draw.key, "w134");
      const indicator = batch.tracks.find((m) => m.kind === "Indicator");
      a.ok(draw.start >= indicator.start + indicator.duration);
      a.ok(Math.hypot(draw.to.x - draw.from.x, draw.to.y - draw.from.y) > 24);
      a.equal(draw.from.face, null);
      if (facts.at(-1).actor !== 0) a.equal(draw.to.face, null);
      if (expected === "OpenKan")
        a.equal(batch.tracks.filter((m) => m.kind === expected).length, 4);
      if (expected === "AddedKan") {
        const source = traces[0].batch.tracks.find(
          (m) => m.kind === "DeclareKan",
        ).to;
        const target = batch.tracks.find((m) => m.kind === "AddedKan").from;
        a.deepEqual(
          [source.x, source.y, source.face],
          [target.x, target.y, target.face],
        );
      }
    } else {
      a.deepEqual(kinds.slice(-2), [expected, "Settle"]);
      a.ok(v.done);
      if (expected === "Ron") {
        a.ok(facts[0].chankan);
        a.deepEqual(kinds, ["Ron", "Settle"]);
        a.equal(v.indicators.length, 1);
      } else {
        const e = facts.find((f) => f.kind === "exhaustive");
        a.equal(e.reason, config.seed === 60 ? "四风连打" : "荒牌流局");
        a.equal(v.left, config.seed === 60 ? 66 : 0);
        a.ok(
          batch.tracks.some(
            (m) => m.kind === "Exhaustive" && m.from.face === e.reason,
          ),
        );
      }
    }
    return true;
  }
  capture();
  while (history.length < 160 && !t.view().done) {
    const result = await t.decide((view) => {
      const action = choose(view, history.length);
      history.push({ seat: view.seat, action });
      return { action };
    });
    if (result.action) t.submit(t.command(result.action));
    if (capture())
      return { config: t.config, seed: config.seed, expected, history, traces };
  }
  a.fail("Missing " + expected + " at seed " + config.seed);
}

module.exports = async function rare() {
  const cases = [];
  const discard = (arg) => ({ type: "discard", arg });
  const drawCut = ({ legal, drawn }) =>
    legal.type
      ? { type: "respond", arg: "pass" }
      : discard(drawn ?? legal.discard.at(-1));
  cases.push(
    await scenario({ seed: 63 }, "ClosedKan", (v) => ({
      type: "ankan",
      arg: v.legal.kan[0],
    })),
  );
  cases.push(
    await scenario({ seed: 10 }, "OpenKan", (v) => {
      const index = v.legal.options?.findIndex((o) => o.kind === "kan");
      return index >= 0 ? { type: "respond", arg: index } : drawCut(v);
    }),
  );
  cases.push(
    await scenario({ seed: 60 }, "Exhaustive", (_, k) => discard(112 + k)),
  );
  cases.push(await scenario({ seed: 1 }, "Exhaustive", drawCut));
  for (const pass of [false, true]) {
    cases.push(
      await scenario(chankan.config, pass ? "AddedKan" : "Ron", (_, k) =>
        pass && k === chankan.actions.length - 1
          ? { type: "respond", arg: "pass" }
          : chankan.actions[k],
      ),
    );
  }
  fs.mkdirSync("evidence", { recursive: true });
  fs.writeFileSync(
    "evidence/rare-mah.json",
    JSON.stringify(
      { type: "scripted P4 → P3, not random match footage", cases },
      null,
      2,
    ),
  );
};
