"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { randomBytes } = require("node:crypto");
const { Accounts } = require("../../server/accounts");
const { reward, offlineRecord } = require("../../src/online/xp");
const { verifyOffline } = require("../../server/offline");
const { table } = require("../../src/p4/table");
const { decide } = require("../../src/p4/decision");

function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const storage = {
    sql: {
      exec(query, ...args) {
        if (!args.length) return db.exec(query);
        const statement = db.prepare(query);
        if (statement.columns().length)
          return { toArray: () => statement.all(...args) };
        return statement.run(...args);
      },
    },
    transactionSync(run) {
      db.exec("BEGIN");
      try {
        const data = run();
        db.exec("COMMIT");
        return data;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  const pepper = randomBytes(32).toString("hex");
  const restart = () => new Accounts(storage, pepper);
  const accounts = restart();
  const { profile, token } = accounts.create();
  return { db, accounts, profile, token, restart, id: profile.id };
}

const dd = {
  id: "table/match",
  game: "dd",
  mode: "bid",
  n: 3,
  win: true,
  multiplier: 1,
};
const solo = (n) => ({
  ...dd,
  id: "solo/game" + n + "/1",
  proof: n.toString(16).padStart(64, "0"),
});

test("one complete solo table, replay verification, receipt and cross-device retry", async (t) => {
  const { accounts: a, id, restart } = setup(t);
  const game = table({ game: "dd", mode: "bid", seed: 21 });
  for (let i = 0; game.cursor.seat !== -1 && i < 300; i++) {
    const turn = await game.decide(decide);
    if (turn.action) game.submit(game.command(turn.action));
  }
  const record = offlineRecord(game);
  const verified = await verifyOffline(record);
  const settled = a.settle(id, verified, "offline");
  assert.equal(settled.xp, record.win ? 20 : 10);
  const recovered = restart().recover(a.rotate(id));
  assert.deepEqual(recovered.profile, settled);
  assert.deepEqual(
    restart().settle(
      recovered.profile.id,
      await verifyOffline(record),
      "offline",
    ),
    settled,
  );
});

test("private high entropy session, nickname normalization and persistence", (t) => {
  const { db, accounts: a, id, token, profile, restart } = setup(t);
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.deepEqual(restart().authenticate(token), profile);
  for (const wrong of [id, profile.name, "0".repeat(64), null, [token]])
    assert.equal(a.authenticate(wrong), null);
  assert.notEqual(
    db.prepare("SELECT digest FROM sessions").get().digest,
    token,
  );
  assert.equal(a.rename(id, "  小林Ａ_8-雨·野 ").name, "小林A_8-雨·野");
  for (const name of [
    "<b>",
    "\u202eab",
    "Ａ＜Ｂ＞",
    "中\n文",
    "··_-",
    "a".repeat(13),
    1,
  ])
    assert.throws(() => a.rename(id, name), { code: "INVALID_NAME" });
  assert.equal(restart().profileFor(id).name, "小林A_8-雨·野");
  assert.throws(() => a.profileFor("missing"), { code: "INVALID_SESSION" });
});

test("recovery changes only device session and code, never XP; used, replaced and expired codes fail", (t) => {
  const { db, accounts: a, id, token, restart } = setup(t);
  a.settle(id, dd, "friend");
  const old = a.rotate(id);
  const code = a.rotate(id);
  assert.match(code, /^\d{8}$/);
  assert.notEqual(code, old);
  assert.equal(a.authenticate(code), null);
  assert.notEqual(
    db.prepare("SELECT recovery FROM guests").get().recovery,
    code,
  );
  assert.throws(() => a.recover(old), { code: "INVALID_CODE" });
  const next = restart().recover(code);
  assert.notEqual(next.token, token);
  assert.notEqual(next.code, code);
  assert.equal(next.profile.id, id);
  assert.equal(next.profile.xp, 20);
  assert.throws(() => a.recover(code), { code: "INVALID_CODE" });
  a.settle(id, { ...dd, id: "two/match" }, "friend");
  assert.equal(a.authenticate(token).xp, 40);
  assert.deepEqual(a.authenticate(next.token), a.authenticate(token));
  db.exec("UPDATE guests SET expires=0");
  assert.throws(() => a.recover(next.code), { code: "INVALID_CODE" });
});

test("recovery preserves leading zeroes; session issue and code replacement roll back together", (t) => {
  const { db, accounts: a, id, token } = setup(t);
  const digest = a.digest("recovery", "00000042");
  db.prepare("UPDATE guests SET recovery=?, expires=? WHERE id=?").run(
    digest,
    Date.now() + 60000,
    id,
  );
  for (const invalid of [42, "42", "00000042 ", ["00000042"]])
    assert.throws(() => a.recover(invalid), { code: "INVALID_CODE" });
  db.exec(
    "CREATE TRIGGER crash BEFORE UPDATE OF recovery ON guests BEGIN SELECT raise(ABORT,'test fault'); END",
  );
  assert.throws(() => a.recover("00000042"), /test fault/);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sessions").get().n, 1);
  db.exec("DROP TRIGGER crash");
  let next = a.recover("00000042");
  assert.equal(next.profile.id, id);
  for (let i = 1; i < 6; i++) next = a.recover(next.code);
  assert.throws(() => a.recover(next.code), { code: "RATE_LIMIT" });
  db.exec("UPDATE account_limits SET reset=0");
  for (let i = 0; i < 2; i++) next = a.recover(next.code);
  assert.equal(a.authenticate(token), null);
  assert.equal(a.authenticate(next.token).id, id);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sessions").get().n, 8);
});

test("limit repeated guesses and code changes across hibernation", (t) => {
  const { accounts: a, id, restart } = setup(t);
  for (let i = 0; i < 30; i++)
    assert.throws(() => a.recover("00000000"), { code: "INVALID_CODE" });
  assert.throws(() => restart().recover("00000000"), { code: "RATE_LIMIT" });
  for (let i = 0; i < 5; i++) a.rotate(id);
  assert.throws(() => restart().rotate(id), { code: "RATE_LIMIT" });
});

test("global solo receipt + proof prevent replay across users or match ids; online key is per participant", (t) => {
  const { accounts: a, id, restart } = setup(t);
  const other = a.create().profile.id;
  const record = solo(1);
  assert.equal(a.settle(id, record, "offline").xp, 20);
  assert.equal(restart().settle(id, record, "offline").xp, 20);
  for (const [owner, item] of [
    [other, record],
    [id, { ...record, id: "solo/new/1" }],
    [id, { ...record, multiplier: 1.6 }],
    [id, { ...record, proof: solo(2).proof }],
  ])
    assert.throws(() => a.settle(owner, item, "offline"), {
      code: "INVALID_RESULT",
    });
  assert.equal(a.settle(id, dd, "friend").xp, 40);
  assert.equal(a.settle(other, { ...dd, win: false }, "friend").xp, 10);
  assert.throws(() => a.settle(other, dd, "friend"), {
    code: "INVALID_RESULT",
  });
  assert.throws(() => a.settle(other, dd, "public"), {
    code: "INVALID_RESULT",
  });
  for (const item of [
    { ...dd, n: 6 },
    { ...dd, id: "other/2", multiplier: 10 },
    { ...dd, performance: NaN },
  ])
    assert.throws(() => a.settle(id, item, "public"), {
      code: "INVALID_RESULT",
    });
  assert.equal(a.profileFor(other).xp, 10);
});

test("cash across sources pays once after ten with real net, mean difficulty and retry-safe hand count", (t) => {
  const { accounts: a, id, restart } = setup(t);
  const hand = {
    game: "poker",
    mode: "cash",
    n: 3,
    hands: 1,
    net: -10,
    multiplier: 0.6,
  };
  for (let i = 1; i <= 5; i++) a.settle(id, { ...solo(i), ...hand }, "offline");
  for (let i = 6; i <= 9; i++)
    a.settle(id, { ...hand, id: "room/" + i, multiplier: 1.6 }, "friend");
  const prior = restart().profileFor(id);
  assert.equal(prior.xp, 0);
  assert.equal(prior.cash.hands, 9);
  assert.equal(prior.cash.net, -90);
  assert.ok(Math.abs(prior.cash.multiplier - 9.4) < 1e-9);
  const last = {
    ...hand,
    id: "room/10",
    multiplier: 1.6,
    net: 110,
    performance: 0.7,
  };
  const profile = a.settle(id, last, "public");
  assert.equal(
    profile.xp,
    reward({ ...hand, hands: 10, multiplier: 1.1, net: 20 }),
  );
  assert.deepEqual(profile.cash, { hands: 0, net: 0, multiplier: 0 });
  assert.deepEqual(profile.samples.poker, [0.7]);
  assert.deepEqual(restart().settle(id, last, "public"), profile);
});

test("samples contain only last eight public outcomes per game; storage failure never strands an award", (t) => {
  const { accounts: a, db, id, restart } = setup(t);
  db.exec(
    "CREATE TRIGGER crash BEFORE UPDATE OF xp ON guests BEGIN SELECT raise(ABORT,'test fault'); END",
  );
  assert.throws(() => a.settle(id, dd, "friend"), /test fault/);
  assert.equal(db.prepare("SELECT count(*) AS n FROM receipts").get().n, 0);
  db.exec("DROP TRIGGER crash");
  a.settle(id, dd, "friend");
  for (let i = 0; i < 10; i++)
    a.settle(
      id,
      { ...dd, id: "public" + i + "/match", performance: i / 10 },
      "public",
    );
  const profile = restart().profileFor(id);
  assert.equal(profile.xp, 220);
  assert.deepEqual(profile.samples, {
    mah: [],
    dd: [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9],
    poker: [],
  });
});

test("solo rate limits allow idempotent retries; delayed uploads resume after window", (t) => {
  const { accounts: a, db, id } = setup(t);
  for (let i = 0; i < 80; i++) a.settle(id, solo(i), "offline");
  assert.throws(() => a.settle(id, solo(80), "offline"), {
    code: "RATE_LIMIT",
  });
  assert.equal(a.settle(id, solo(0), "offline").xp, 1600);
  db.exec("UPDATE account_limits SET reset=0 WHERE bucket LIKE 'solo:%'");
  for (let i = 80; i < 150; i++) a.settle(id, solo(i), "offline");
  assert.throws(() => a.settle(id, solo(150), "offline"), {
    code: "RATE_LIMIT",
  });
  assert.equal(a.profileFor(id).xp, 3000);
  db.exec("UPDATE account_limits SET reset=0");
  assert.equal(a.settle(id, solo(150), "offline").xp, 3020);
});
