"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  newRoom,
  reserve,
  connect,
  disconnect,
  command,
  wake,
  packet,
  alarmAt,
  configFor,
} = require("../../server/room");
const { decide } = require("../../src/p4/decision");
const seats = [
  { kind: "human" },
  { kind: "bot", difficulty: "easy", style: "safe" },
  { kind: "bot", difficulty: "hard", style: "attack" },
];
const now = 100000;
const config = {
  game: "dd",
  mode: "bid",
  n: 3,
  timed: false,
  hints: false,
  seats,
};
const profile = {
  name: "测试",
  id: "owner",
  xp: 1900,
  samples: { dd: [1, 1, 1, 1] },
};
const msg = (r, type, extra = {}) => ({
  id: crypto.randomUUID(),
  room: r.room,
  v: 1,
  type,
  matchId: r.matchId,
  revision: r.snapshot?.revision,
  handId: r.snapshot?.handId,
  ...extra,
});
function setup(kind = "friend", samples = profile.samples) {
  const r = newRoom("ABC345", kind, configFor(config, kind), seats, now);
  reserve(r, { ...profile, samples }, now);
  connect(r, 0, now);
  if (kind === "friend") command(r, 0, msg(r, "start"), now);
  else wake(r, now + 25000);
  return r;
}
test("host bot settings, no hidden fields and actual averaged multiplier in receipt", () => {
  const r = setup();
  assert.deepEqual(r.members.slice(1), seats.slice(1));
  assert.equal(r.deadline, null);
  assert.throws(() => command(r, 0, msg(r, "hint"), now), /NO_HINT/);
  assert.throws(() => reserve(r, { ...profile, id: "other" }, now), /CLOSED/);
  for (let i = 0; i < 300 && r.status === "playing"; i++) {
    const p = packet(r, 0, now);
    assert.equal(p.members[0].level, 20);
    assert.doesNotMatch(
      JSON.stringify(p),
      /"(?:samples|idOwner|rng|deck|snapshot|seed|claims|lease|outbox|commandIds)":/,
    );
    if (p.view.legal)
      command(r, 0, msg(r, "act", { action: decide(p.view).action }), now);
    else wake(r, r.deadline);
  }
  assert.equal(r.status, "finished");
  assert.equal(r.outbox.length, 1);
  assert.equal(r.outbox[0].result.multiplier, 1.1);
});
test("public rolling results influence bots only, hint tier stays normal", () => {
  for (const [history, difficulty] of [
    [[1, 1, 1], "normal"],
    [[1, 1, 1, 1], "hard"],
    [[1, 1, 1, 1, 0, 0, 0], "hard"],
    [[0, 0, 0, 0], "easy"],
    [[0, 0, 0, 0, 1, 1, 1, 1], "normal"],
  ]) {
    const r = setup("public", { dd: history });
    assert.equal(r.members[1].difficulty, difficulty);
    assert.equal(r.deadline, now + 45000);
    const hint = command(r, 0, msg(r, "hint"), now + 25000);
    assert.deepEqual(
      hint.action,
      decide(packet(r, 0, now).view, { difficulty: "normal", hint: true })
        .action,
    );
    assert.equal(hint.difficulty, "normal");
  }
});
test("late packets, timeouts, idle cleanup and rejoining the same seat", () => {
  const r = setup("public");
  const b = msg(r, "act", { action: { type: "bid", arg: 3 } });
  assert.throws(() => command(r, 0, b, r.deadline), /TIMEOUT/);
  wake(r, r.deadline);
  wake(r, r.deadline - 1);
  assert.equal(r.snapshot.revision, 1);
  assert.throws(() => command(r, 0, b, now + 46000), /STALE/);
  const other = setup();
  disconnect(other, 0, now);
  assert.equal(alarmAt(other), now + 300000);
  wake(other, now + 5000);
  assert.equal(other.snapshot.revision, 0);
  connect(other, 0, now + 6000);
  assert.equal(other.deadline, null);
  const bet = msg(other, "act", { action: { type: "bid", arg: 3 } });
  command(other, 0, bet, now + 6100);
  assert.throws(() => command(other, 0, bet, now + 6200), /DUPLICATE/);
  assert.equal(other.snapshot.revision, 1);
  command(other, 0, msg(other, "leave"), now + 6300);
  assert.equal(alarmAt(other), now + 126300);
  assert.throws(() => connect(other, 0, now + 6500), /CLOSED/);
});
test("untrusted room options do not reach engine constructors", () => {
  for (const wrong of [
    { game: ["dd"] },
    { n: 4 },
    { mode: "cash" },
    { seats: seats.slice(1) },
    { hints: 1 },
    { timed: null },
    {
      seats: [
        seats[0],
        seats[1],
        { kind: "bot", style: "safe", difficulty: "x" },
      ],
    },
  ]) {
    assert.throws(
      () => configFor({ ...config, ...wrong }, "friend"),
      /INVALID_REQUEST/,
    );
  }
});
