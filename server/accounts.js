"use strict";
const {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
} = require("node:crypto");
const { reward } = require("../src/online/xp");

const minute = 60_000;
const emptyCash = () => ({ hands: 0, net: 0, multiplier: 0 });
function fail(code) {
  throw Object.assign(new Error(code), { code });
}

// Only server-side adjudication or a verified solo replay may call settle.
// Bind a receipt to the exact normalized inputs, independent of field order.
function receiptFor(owner, result, source) {
  const {
    id,
    game,
    mode,
    n,
    win,
    place,
    net,
    hands,
    multiplier,
    proof,
    performance,
  } = result ?? {};
  const offline = source === "offline";
  const validMode =
    (game === "dd" &&
      n === 3 &&
      ["bid", "rob"].includes(mode) &&
      typeof win === "boolean") ||
    (game === "mah" && n === 4 && ["east", "south"].includes(mode)) ||
    (game === "poker" &&
      Number.isInteger(n) &&
      n >= 2 &&
      n <= 6 &&
      ["cash", "tournament"].includes(mode));
  if (
    !["offline", "friend", "public"].includes(source) ||
    !validMode ||
    typeof id !== "string" ||
    !/^[\w-]{1,80}\/(?:match|[1-9]\d{0,9})$/.test(offline ? id.slice(5) : id) ||
    (offline &&
      (!id.startsWith("solo/") ||
        typeof proof !== "string" ||
        !/^[0-9a-f]{64}$/.test(proof))) ||
    ((mode === "tournament" || game === "mah") &&
      (!Number.isInteger(place) || place < 1 || place > n)) ||
    (mode === "cash" && (hands !== 1 || !Number.isSafeInteger(net))) ||
    !Number.isFinite(multiplier) ||
    multiplier < 0.6 - 1e-9 ||
    multiplier > 1.6 + 1e-9 ||
    (performance != null &&
      (source !== "public" ||
        !Number.isFinite(performance) ||
        performance < 0 ||
        performance > 1))
  )
    fail("INVALID_RESULT");
  const signature = createHash("sha256")
    .update(
      JSON.stringify([
        owner,
        source,
        id,
        game,
        mode,
        n,
        win,
        place,
        net,
        hands,
        multiplier,
        proof,
        performance,
      ]),
    )
    .digest("hex");
  return { key: offline ? id : owner + "/" + id, signature };
}

// One SQLite authority coordinates code uniqueness, sessions and redemptions.
// No async boundaries between checking a receipt and recording the award.
class Accounts {
  constructor(storage, pepper) {
    if (typeof pepper !== "string" || pepper.length < 32)
      throw Error("Missing guest secret");
    this.storage = storage;
    this.pepper = pepper;
    this.sql = storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS guests(
      id TEXT PRIMARY KEY, name TEXT NOT NULL,
      xp INTEGER NOT NULL DEFAULT 0 CHECK(xp >= 0),
      cash TEXT NOT NULL, samples TEXT NOT NULL,
      recovery TEXT UNIQUE, expires INTEGER
    );
    CREATE TABLE IF NOT EXISTS sessions(
      digest TEXT PRIMARY KEY, guest TEXT NOT NULL REFERENCES guests(id)
    );
    CREATE INDEX IF NOT EXISTS sessions_guest ON sessions(guest);
    CREATE TABLE IF NOT EXISTS receipts(
      claim TEXT PRIMARY KEY, signature TEXT NOT NULL, proof TEXT UNIQUE, award INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS account_limits(
      bucket TEXT PRIMARY KEY, reset INTEGER NOT NULL, used INTEGER NOT NULL
    )`);
  }

  digest(purpose, value) {
    return createHmac("sha256", this.pepper)
      .update(purpose + ":" + value)
      .digest("hex");
  }

  // One bounded row per account/operation, overwritten on its next window.
  limit(bucket, period, max, cost = 1) {
    const now = Date.now();
    const row = this.sql
      .exec("SELECT used, reset FROM account_limits WHERE bucket=?", bucket)
      .toArray()[0];
    const active = row && row.reset > now;
    const used = cost + (active ? row.used : 0);
    if (used > max) fail("RATE_LIMIT");
    this.sql.exec(
      "INSERT OR REPLACE INTO account_limits VALUES(?,?,?)",
      bucket,
      active ? row.reset : now + period,
      used,
    );
  }

  profileFor(id) {
    const row = this.sql
      .exec("SELECT id,name,xp,cash,samples FROM guests WHERE id=?", id)
      .toArray()[0];
    if (!row) fail("INVALID_SESSION");
    return {
      ...row,
      cash: JSON.parse(row.cash),
      samples: JSON.parse(row.samples),
    };
  }

  issue(id) {
    const token = randomBytes(32).toString("hex");
    this.sql.exec(
      "INSERT INTO sessions VALUES(?,?)",
      this.digest("session", token),
      id,
    );
    this.sql.exec(
      `DELETE FROM sessions WHERE rowid IN (
      SELECT rowid FROM sessions WHERE guest=? ORDER BY rowid DESC LIMIT -1 OFFSET 8
    )`,
      id,
    );
    return { token, profile: this.profileFor(id) };
  }

  create() {
    return this.storage.transactionSync(() => {
      const id = randomUUID();
      this.sql.exec(
        "INSERT INTO guests(id,name,cash,samples) VALUES(?,?,?,?)",
        id,
        "游客" + id.slice(0, 4),
        JSON.stringify(emptyCash()),
        JSON.stringify({ mah: [], dd: [], poker: [] }),
      );
      return this.issue(id);
    });
  }

  authenticate(token) {
    if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) return null;
    const row = this.sql
      .exec(
        "SELECT guest FROM sessions WHERE digest=?",
        this.digest("session", token),
      )
      .toArray()[0];
    return row ? this.profileFor(row.guest) : null;
  }

  rename(id, name) {
    if (typeof name !== "string" || name.length > 64) fail("INVALID_NAME");
    const normalized = name.normalize("NFKC").trim();
    if (
      !/^[\p{L}\p{Nd}·_-]{1,12}$/u.test(normalized) ||
      !/[\p{L}\p{Nd}]/u.test(normalized)
    )
      fail("INVALID_NAME");
    return this.storage.transactionSync(() => {
      this.limit("name:" + id, minute, 6);
      this.sql.exec("UPDATE guests SET name=? WHERE id=?", normalized, id);
      return this.profileFor(id);
    });
  }

  replaceCode(id) {
    for (let i = 0; i < 16; i++) {
      const code = String(randomInt(100_000_000)).padStart(8, "0");
      const digest = this.digest("recovery", code);
      // Include this user's prior digest so rotation always changes the code.
      if (
        this.sql.exec("SELECT 1 FROM guests WHERE recovery=?", digest).toArray()
          .length
      )
        continue;
      this.sql.exec(
        "UPDATE guests SET recovery=?,expires=? WHERE id=?",
        digest,
        Date.now() + 15 * minute,
        id,
      );
      return code;
    }
    fail("RATE_LIMIT");
  }

  rotate(id) {
    return this.storage.transactionSync(() => {
      this.profileFor(id);
      this.limit("rotate:" + id, minute, 5);
      return this.replaceCode(id);
    });
  }

  recover(code) {
    // Charge guesses even if the redemption transaction fails.
    this.limit("recover", minute, 30);
    if (typeof code !== "string" || !/^\d{8}$/.test(code)) fail("INVALID_CODE");
    return this.storage.transactionSync(() => {
      const row = this.sql
        .exec(
          "SELECT id FROM guests WHERE recovery=? AND expires>?",
          this.digest("recovery", code),
          Date.now(),
        )
        .toArray()[0];
      if (!row) fail("INVALID_CODE");
      this.limit("recover:" + row.id, 15 * minute, 6);
      return { ...this.issue(row.id), code: this.replaceCode(row.id) };
    });
  }

  settle(id, result, source) {
    const { key, signature } = receiptFor(id, result, source);
    const offline = source === "offline";
    const proof = offline ? result.proof : null;
    return this.storage.transactionSync(() => {
      const profile = this.profileFor(id);
      const prior = this.sql
        .exec(
          "SELECT signature FROM receipts WHERE claim=? OR proof=?",
          key,
          proof,
        )
        .toArray();
      if (prior.length) {
        if (prior.length !== 1 || prior[0].signature !== signature)
          fail("INVALID_RESULT");
        return profile;
      }
      if (offline) this.limit("solo:" + id, minute, 80);
      let award;
      if (result.mode === "cash") {
        const cash = profile.cash;
        cash.net += result.net;
        cash.multiplier += result.multiplier;
        cash.hands++;
        award =
          cash.hands === 10
            ? reward({
                ...result,
                hands: 10,
                net: cash.net,
                multiplier: cash.multiplier / 10,
              })
            : 0;
        if (cash.hands === 10) profile.cash = emptyCash();
      } else award = reward(result);
      if (
        !Number.isSafeInteger(award) ||
        award < 0 ||
        !Number.isSafeInteger(profile.xp + award)
      )
        fail("INVALID_RESULT");
      if (offline && award)
        this.limit("xp:" + id, 24 * 60 * minute, 3000, award);
      profile.xp += award;
      if (source === "public" && result.performance != null) {
        const samples = profile.samples[result.game];
        samples.push(result.performance);
        if (samples.length > 8) samples.shift();
      }
      this.sql.exec(
        "INSERT INTO receipts VALUES(?,?,?,?)",
        key,
        signature,
        proof,
        award,
      );
      this.sql.exec(
        "UPDATE guests SET xp=?,cash=?,samples=? WHERE id=?",
        profile.xp,
        JSON.stringify(profile.cash),
        JSON.stringify(profile.samples),
        id,
      );
      return profile;
    });
  }
}

module.exports = { Accounts };
