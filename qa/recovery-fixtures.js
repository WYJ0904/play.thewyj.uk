"use strict";
// Isolated P4 referee and IndexedDB fixtures. Never loaded by the application.
const { table } = require("../src/p4/table");
const { openStore, slotFor } = require("../src/p4/store");
const { decide } = require("../src/p4/decision");
const chankan = require("./chankan");
function check(ok, label) {
  if (!ok) throw Error(label);
}
function equal(actual, expected, label) {
  check(JSON.stringify(actual) === JSON.stringify(expected), label);
}
async function reject(fn, reason) {
  try {
    await fn();
  } catch (e) {
    check(reason.test(e.name + " " + e.message), e.message);
    return;
  }
  throw Error("Expected rejection " + reason);
}
const fixtures = {
  east: { game: "mah", seed: 1, difficulty: "easy" },
  ron: { ...chankan.config, mode: "south" },
  pass: { ...chankan.config, mode: "south" },
  cash: { game: "poker", seed: 5, n: 2, style: "safe" },
  tournament: { game: "poker", mode: "tournament", seed: 2, n: 4 },
  shortSmall: { game: "poker", mode: "tournament", seed: 1, n: 2 },
  shortBig: { game: "poker", mode: "tournament", seed: 5, n: 2 },
  bid: { game: "dd", seed: 11 },
  rob: { game: "dd", mode: "rob", seed: 12, difficulty: "hard" },
};
// Scripted legal actions exercise specific boundaries, never strength samples.
function move(label, v, index, config) {
  if (v.done) return { type: "next" };
  if (label === "east") return decide(v, config).action;
  if (v.game === "mah")
    return index === 63
      ? { type: "respond", arg: label }
      : chankan.actions[index];
  if (v.game === "poker") {
    if (label.startsWith("short") && v.phase === "pre" && v.high === 10)
      return { type: "raise", arg: 998 };
    if (v.round > (label === "cash" ? 1 : 8) && v.legal.canRaise)
      return { type: "raise", arg: v.legal.max };
    return { type: "call" };
  }
  if (v.legal.bids)
    return {
      type: "bid",
      arg: v.rob ? 1 : v.round === 1 || v.bidTop === 2 ? 0 : v.bidTop + 1,
    };
  return v.legal.pass
    ? { type: "pass" }
    : { type: "play", arg: [v.hand[0].id] };
}
async function apply(t, choose) {
  if (t.cursor.seat <= 0) return t.submit(t.command(choose(t.view())));
  return t.decide((v) => ({ action: choose(v) }));
}
function compare(t, ref) {
  equal(t.cursor, ref.cursor, "revision or turn changed");
  equal(
    t.view(),
    ref.view(),
    "projected hand, scores, blinds or legality changed",
  );
  equal(t.events(), ref.events(), "different event stream");
  // The referee checksum includes the entire deck/wall and remaining hands.
  // Command UUIDs differ between the two independent tables.
  equal(
    t.checkpoint().state,
    ref.checkpoint().state,
    "underlying state changed",
  );
}
async function audit(db, ref) {
  const archives = ref.archives();
  const records = await db.records();
  const expected = archives.flatMap((item) => item.rows);
  const byKey = (a, b) => a.key.localeCompare(b.key);
  equal(
    records.map(({ savedAt, ...r }) => r).sort(byKey),
    expected.sort(byKey),
    "record content, duplicate or spectator result",
  );
  const catalog = await db.catalog();
  equal(
    catalog.keys.sort(),
    archives.map((item) => item.key).sort(),
    "missing archive",
  );
  const stats = await db.stats(ref.config);
  equal(
    stats.reduce((sum, g) => sum + g.count, 0),
    expected.length,
    "denominator",
  );
  for (const g of stats) {
    const group = expected.filter(
      (r) => r.unit === g.unit && (r.role ?? "") === g.role,
    );
    const wins = group.filter((r) => r.win).length;
    equal(
      [g.count, g.wins, g.winRate, g.net],
      [
        group.length,
        wins,
        wins / group.length,
        group.reduce((s, r) => s + (r.net ?? 0), 0),
      ],
      "role, win rate or net",
    );
  }
  for (const item of archives) {
    const personal = await db.replay(item.key, true);
    const shared = await db.replay(item.key);
    equal(
      [personal.length, shared.length],
      [item.frames.length, item.frames.length],
      "replay length",
    );
    for (let i = 0; i < personal.length; i++) {
      const own = personal.at(i),
        pub = shared.at(i);
      equal(own, item.frames[i], "personal frame");
      equal(pub.events, own.events, "public event stream");
      equal(pub.view.seat, null, "public seat");
      for (const k of [
        "hand",
        "drawn",
        "dealt",
        "furiten",
        "seed",
        "wall",
        "deck",
      ])
        check(!(k in pub.view), "private field " + k);
      for (const p of pub.view.players)
        check(
          !p.hand && !p.cards && (!p.shown || pub.view.done),
          "private seat",
        );
    }
  }
  equal(await db.catalog(), catalog, "replay changed records");
  return { stats, archived: archives.length, records: records.length };
}
async function matrix(label, row) {
  const opts = { ...fixtures[label], matchId: "qa-" + label };
  const name = "qa-recovery-" + label;
  const ref = table(opts);
  let t = table(opts),
    db = await openStore(name);
  const slot = slotFor(t.config);
  row.config = opts;
  row.breaks = [];
  row.commands = 0;
  const covered = new Set();
  async function reopen(reason) {
    const cp = t.checkpoint();
    db.close();
    db = await openStore(name);
    const restored = await db.load(slot);
    check(restored && !restored.recovered, "unexpected backup");
    t = restored.table;
    equal(t.checkpoint(), cp, "journal after reopen");
    compare(t, ref);
    row.breaks.push({
      reason,
      revision: cp.revision,
      handId: cp.handId,
      state: cp.state,
      phase: t.view().phase,
      events: t.events().map((e) => e.kind),
    });
    covered.add(reason);
  }
  try {
    equal(await db.stats(), [], "empty profile");
    if (opts.game === "dd")
      equal(
        t.view().players.map((p) => p.count),
        [17, 17, 17],
        "initial hands",
      );
    await db.save(t);
    await reopen("initial-deal");
    const stale = (await db.load(slot)).table;
    while (row.commands < 750) {
      let action, acting;
      await apply(ref, (v) => {
        acting = v;
        action = move(label, v, row.commands, ref.config);
        return action;
      });
      await apply(t, (v) => {
        equal(v, acting, "acting visibility or legal moves");
        return action;
      });
      compare(t, ref);
      row.commands++;
      const v = t.view(),
        events = t.events(),
        has = (k) => events.some((e) => e.kind === k);
      if (v.done && !row.atomic) {
        // Interrupt only after active and history writes have been queued.
        const before = await db.catalog();
        const cp = (await db.load(slot)).table.checkpoint();
        const original = IDBObjectStore.prototype.add;
        try {
          IDBObjectStore.prototype.add = function (...args) {
            if (this.name === "results")
              throw new DOMException("injected", "QuotaExceededError");
            return original.apply(this, args);
          };
          await reject(() => db.save(t), /QuotaExceededError/);
        } finally {
          IDBObjectStore.prototype.add = original;
        }
        equal(await db.catalog(), before, "partial result after failure");
        equal(
          (await db.load(slot)).table.checkpoint(),
          cp,
          "partial active write",
        );
        row.atomic = true;
      }
      await db.save(t);
      if (row.commands === 1) await reject(() => db.save(stale), /其他窗口/);
      const points = [];
      if (action.type === "next") points.push("next-hand");
      if (v.game === "mah") {
        if (v.upgrade && v.phase === "offer") {
          equal(v.legal.type, "ron", "rob kan offer");
          points.push("chankan-offer");
        } else if (v.phase === "offer") points.push("offer-" + v.legal.type);
        if (has("riichi")) points.push("riichi");
        if (has("meld")) points.push("meld");
        if (has("discard"))
          points.push(
            events.find((e) => e.kind === "discard").tsumogiri
              ? "tsumogiri"
              : "discard",
          );
        if (has("tsumo")) points.push("tsumo");
        if (has("ron"))
          points.push(events.some((e) => e.chankan) ? "chankan-win" : "ron");
        if (events.some((e) => e.rinshan)) points.push("rinshan");
      } else if (v.game === "poker") {
        if (has("raise") && !label.startsWith("short")) points.push("all-in");
        if (has("refund")) points.push("refund");
        if (has("eliminate")) points.unshift("elimination");
        if (v.round === 9 && has("blinds")) {
          equal([v.blinds.level, v.blinds.big], [2, 20], "raised blinds");
          points.push("blind-level-2");
        }
        if (v.round === 8 && v.done) points.push("before-blind-increase");
        if (v.round === 3 && label === "cash") {
          const previous = ref.archives().at(-1).frames.at(-1).view.players;
          const out = previous.findIndex((p) => p.stack === 0);
          check(
            out >= 0 && v.players[out].stack + v.players[out].total === 1000,
            "cash refill",
          );
          points.push("cash-refill");
        }
        if (!v.hand.length && !v.done) points.push("spectator");
        if (has("call")) points.push("call-" + v.phase);
      } else {
        if (has("redeal")) {
          equal((await db.catalog()).keys, [], "redeal must not count");
          points.push("no-bid-redeal");
        } else if (has("bottom")) {
          equal(
            v.players.map((p) => p.count),
            v.players.map((_, i) => (i === v.landlord ? 20 : 17)),
            "landlord hand",
          );
          points.push(v.rob ? "counter-rob" : "landlord");
        } else if (has("bid"))
          points.push(
            v.rob ? (events[0].rob ? "rob" : "call") : "bid-" + v.bidTop,
          );
        if (has("sweep")) points.push("second-pass");
        else if (has("pass")) points.push("first-pass");
        if (has("play")) points.push("lead");
      }
      if (t.finished) points.unshift("final");
      else if (v.done) points.push("settlement");
      if (label.startsWith("short") && v.round === 2) {
        check(t.finished && v.done, "short blind terminal");
        const { paidSmall, paidBig } = v.blinds;
        equal(
          [paidSmall, paidBig],
          label === "shortSmall" ? [2, 10] : [5, 2],
          "short blind payments",
        );
        equal(
          v.players.map((p) => p.stack).sort((x, y) => x - y),
          [0, 2000],
          "short blind chip total",
        );
        points.unshift(label);
      }
      const point = points.find((x) => !covered.has(x));
      if (point) await reopen(point);
      if (v.done && !row.repeated) {
        const prior = await db.catalog();
        for (let j = 1; j <= 10; j++) {
          await reopen("reopen-settlement");
          await db.save(t);
          equal(await db.catalog(), prior, "settlement changed on reopen");
          row.repeated = j;
        }
      }
      if (
        t.finished ||
        (label === "cash" && v.round === 3) ||
        (v.game === "dd" && action.type === "next") ||
        (["ron", "pass"].includes(label) && row.commands === 64)
      )
        break;
    }
    check(row.commands < 750, "fixture did not finish");
    const required = {
      east: ["riichi", "next-hand", "final", "meld", "settlement"],
      ron: ["chankan-offer", "chankan-win"],
      pass: ["chankan-offer", "rinshan"],
      shortSmall: ["shortSmall"],
      shortBig: ["shortBig"],
      cash: ["all-in", "cash-refill", "next-hand"],
      tournament: [
        "before-blind-increase",
        "blind-level-2",
        "elimination",
        "spectator",
        "final",
      ],
      bid: [
        "no-bid-redeal",
        "landlord",
        "first-pass",
        "second-pass",
        "next-hand",
      ],
      rob: ["call", "rob", "counter-rob", "next-hand"],
    };
    for (const point of required[label])
      check(covered.has(point), "missing " + point);
    if (label !== "pass")
      check(row.atomic && row.repeated === 10, "atomic or repeated settlement");
    row.audit = await audit(db, ref);
    if (opts.game === "dd") {
      const group = row.audit.stats[0];
      equal(
        [group.role, group.wins, group.count],
        label === "bid" ? ["农民", 0, 1] : ["地主", 1, 1],
        "DD role",
      );
    }
    if (label === "tournament") {
      equal(
        row.audit.stats.find((s) => s.unit === "hand")?.count,
        9,
        "spectator denominator",
      );
      equal(
        row.audit.stats.find((s) => s.unit === "match")?.places,
        [4],
        "placement",
      );
      equal(row.audit.archived, 10, "spectator replay counted");
    }
    if (t.finished)
      equal(
        row.audit.stats.find((s) => s.unit === "match")?.count,
        1,
        "match count",
      );
    await db.clear();
    equal(await db.catalog(), { keys: [], rows: [] }, "clear history");
    equal(await db.load(slot), null, "clear active");
    await reject(() => db.save(t), /其他窗口/);
  } finally {
    db.close();
  }
}
window.recoverFixture = async (label) => {
  const row = { label };
  try {
    await matrix(label, row);
    row.pass = true;
  } catch (e) {
    row.error = e.stack;
  }
  return row;
};
