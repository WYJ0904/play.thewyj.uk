// Run with Node 24. Only aim synthetic matchmaking traffic at local or isolated preview.
// node qa/p7-live.js [origin] [all|quick|dd|poker|mah|public|timeout|host|disconnect]
"use strict";
const { setTimeout: sleep } = require("node:timers/promises");
const { isDeepStrictEqual: same } = require("node:util");
const { decide } = require("../src/p4/decision");
const { errorFor } = require("../src/p4/view");
const { reward } = require("../src/online/xp");

const [origin = "http://127.0.0.1:8787", suite = "all"] = process.argv.slice(2);
const clients = new Set();
function check(ok, label) {
  if (!ok) throw Error(label);
}
const human = { kind: "human" };
const bot = { kind: "bot", difficulty: "normal", style: "balanced" };
const dd = { game: "dd", mode: "bid", n: 3 };
const cash = { game: "poker", mode: "cash", n: 2 };
const mah = { game: "mah", mode: "east", n: 4 };

function privacy(p) {
  // Inspect actual frames in memory. Never print a raw packet or credentials.
  const raw = JSON.stringify(p);
  check(
    !/"(seed|rng|wall|dead|deck|journal|claims|candidates|accepted|token|cookie|recovery|samples|profile|guest|snapshot|offer|log|private|pepper|userId|session)"\s*:/i.test(
      raw,
    ),
    "private field",
  );
  if (p.type !== "state") return;
  check(p.v === 1 && p.members[p.seat]?.kind === "human", "state identity");
  if (p.status === "waiting") return;
  const v = p.view;
  check(
    v.seat === p.seat && v.hand.length === v.players[p.seat].count,
    "seat projection",
  );
  check(
    Boolean(v.legal) === (!v.done && v.turn === p.seat),
    "wrong legal action recipient",
  );
  check(
    !v.dealt || v.dealt.every((id) => v.hand.some((c) => c.id === id)),
    "foreign deal",
  );
  check(
    !v.ura || (v.done && v.result.winners?.some((w) => v.players[w.i].riichi)),
    "unearned ura",
  );
  if (v.game === "dd" && v.landlord < 0)
    check(!v.bottom.length, "premature bottom");
  if (v.game === "poker")
    check(
      v.board.length === { pre: 0, flop: 3, turn: 4, river: 5 }[v.phase],
      "future board",
    );
  for (const [i, row] of v.players.entries()) {
    check(
      !("cards" in row || "hand" in row || "drawn" in row),
      "opponent hole cards",
    );
    if (row.shown || row.rank)
      check(
        v.done &&
          (v.game === "mah"
            ? v.result.winners?.some((w) => w.i === i)
            : v.game === "poker" &&
              !row.fold &&
              v.players.filter((x) => !x.fold).length > 1),
        "premature reveal",
      );
  }
  for (const e of p.events)
    check(
      e.visibility === "public" && e.revision === p.revision && !("dealt" in e),
      "private or stale event",
    );
  // Public card-bearing facts can only repeat faces that are already on the table.
  const known = new Set(
    [
      ...(v.played || []),
      ...(v.bottom || []),
      ...(v.board || []),
      ...(v.indicators || []),
      ...(v.ura || []),
      v.declaration?.t,
      v.result?.t,
      ...v.players.flatMap((row) => [
        ...(row.river || []),
        ...(row.melds || []).flatMap((m) => m.tiles),
        ...(row.shown || []),
      ]),
    ]
      .filter(Boolean)
      .map((c) => c.id),
  );
  JSON.stringify(p.events, (k, x) => {
    if (k === "id" && Number.isInteger(x))
      check(known.has(x), "nonpublic face in event");
    return x;
  });
}

class Peer {
  constructor() {
    clients.add(this);
    this.frames = 0;
    this.queue = [];
  }
  async api(method, body = {}, expected, requestOrigin = origin) {
    const res = await fetch(origin + "/api/" + method, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: {
        Origin: requestOrigin,
        "Content-Type": "application/json",
        ...(this.cookie ? { Cookie: this.cookie } : {}),
      },
      body: JSON.stringify({ v: 1, ...body }),
    });
    check(
      /no-store/i.test(res.headers.get("cache-control")),
      method + " private cache policy",
    );
    const data = await res.json().catch(() => null);
    check(
      data && res.ok === !expected && data.error === expected,
      method +
        " unexpected HTTP " +
        res.status +
        " " +
        (String(data?.error).match(/^[A-Z_]+$/)?.[0] || ""),
    );
    const cookie = res.headers.getSetCookie().find((x) => /HttpOnly/i.test(x));
    if (cookie) {
      check(
        /SameSite=(Strict|Lax)/i.test(cookie) &&
          (origin.startsWith("http:") || /;\s*Secure/i.test(cookie)),
        "cookie flags",
      );
      this.cookie = cookie.split(";")[0];
    }
    return data;
  }
  async connect(room) {
    this.room = room;
    const socket = (this.socket = new WebSocket(
      origin.replace(/^http/, "ws") + "/api/room/" + room,
      { headers: { Origin: origin, Cookie: this.cookie } },
    ));
    socket.onclose = (e) => this.receive({ type: "closed", code: e.code });
    socket.onerror = () => this.receive({ type: "transportError" });
    socket.onmessage = (e) => {
      try {
        let data;
        try {
          data = JSON.parse(e.data);
        } catch {
          throw Error("invalid socket JSON");
        }
        privacy(data);
        this.frames++;
        this.receive(data);
      } catch (error) {
        this.failure = error;
        this.receive({ type: "badFrame" });
      }
    };
    return this.state();
  }
  receive(p) {
    this.queue.push(p);
    this.notify?.();
  }
  async take(kind, predicate = () => true, ms = 15000) {
    const end = Date.now() + ms;
    while (true) {
      if (this.failure) throw this.failure;
      while (this.queue.length) {
        const p = this.queue.shift();
        if (p.type === kind && predicate(p)) return p;
        check(
          !["closed", "transportError", "error"].includes(p.type),
          "expected " +
            kind +
            ", got " +
            p.type +
            " " +
            (p.code ?? String(p.error).match(/^[A-Z_]+$/)?.[0] ?? ""),
        );
      }
      check(Date.now() < end, "timeout waiting for " + kind);
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, end - Date.now());
        this.notify = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.notify = null;
    }
  }
  async state(test, ms) {
    const p = await this.take("state", test, ms);
    check(this.room === p.room, "wrong room");
    this.last = p;
    return p;
  }
  command(type, extra = {}) {
    const { matchId, handId, revision } = this.last;
    return {
      type,
      v: 1,
      id: crypto.randomUUID(),
      room: this.room,
      matchId,
      handId,
      revision,
      ...extra,
    };
  }
  send(p) {
    this.socket.send(JSON.stringify(p));
  }
  async reject(p, expected = "INVALID_REQUEST") {
    this.send(p);
    const { error } = await this.take("error");
    check(
      error === expected,
      "expected rejection " +
        expected +
        ", got " +
        String(error).match(/^[A-Z_]+$/)?.[0],
    );
  }
  async leave() {
    this.send(this.command("leave"));
    await this.take("closed");
  }
}
async function guest() {
  const c = new Peer();
  const { profile } = await c.api("session");
  check(c.cookie && profile.id && profile.xp === 0, "fresh identity");
  return c;
}
const playing = (p) => p.status === "playing";
async function friends(config, seats, timed = false) {
  const [a, b] = await Promise.all([guest(), guest()]);
  const { room } = await a.api("create", {
    ...config,
    hints: false,
    timed,
    seats,
  });
  check(/^[A-Z0-9]{6}$/.test(room), "invite code");
  await a.connect(room);
  await b.api("join", { room });
  await b.connect(room);
  await a.state((p) => p.members[1]?.connected);
  check(
    a.last.host === 0 && a.last.seat === 0 && b.last.seat === 1,
    "friend seats",
  );
  if (config.game === "dd" && !timed) {
    await b.reject(b.command("start"), "NOT_HOST");
    await a.reject(a.command("start"), "NOT_READY");
  }
  b.send(b.command("ready", { ready: true }));
  await a.state((p) => p.members[1]?.ready);
  a.send(a.command("start"));
  await Promise.all([a.state(playing), b.state(playing)]);
  check(
    !a.last.config.hints && a.last.config.timed === timed,
    "friend settings",
  );
  return [a, b];
}

async function controls(pair) {
  const [a, b] = pair;
  const start = a.last;
  const move = { type: "bid", arg: 3 };
  await a.reject(a.command("hint"), "NO_HINT");
  await b.reject(b.command("act", { action: move }), "NOT_TURN");
  await a.reject(a.command("act", { action: move, v: 0 }));
  await a.reject(
    a.command("act", { action: { type: "bid", arg: 9 } }),
    "ILLEGAL_ACTION",
  );
  await a.reject(a.command("phrase", { phrase: 999 }));
  a.send(a.command("phrase", { phrase: 1 }));
  check((await b.take("phrase")).phrase === 1, "phrase");
  await a.reject(a.command("phrase", { phrase: 2 }), "RATE_LIMIT");
  const other = await guest();
  await other.api("join", { room: a.room }, "CLOSED");
  const owner = (await other.api("profile")).profile.id;
  await other.api("settle", { owner, record: { xp: 1000 } }, "INVALID_RESULT");
  await other.api(
    "settle",
    { owner: (await a.api("profile")).profile.id, record: {} },
    "INVALID_SESSION",
  );
  check(
    (await other.api("profile")).profile.xp === 0,
    "rejected claims affected total",
  );
  await other.api("profile", {}, "FORBIDDEN", "https://wrong-origin.invalid");
  await new Peer().api(
    "profile",
    { name: start.members[0].name, room: a.room },
    "INVALID_SESSION",
  );
  await other.api("rename", { name: "<b>test</b>" }, "INVALID_NAME");
  await other.api("profile", { v: 0 }, "VERSION");
  const { code } = await a.api("rotate");
  check(/^\d{8}$/.test(code), "recovery format");
  const restored = await other.api("recover", { code });
  check(
    restored.code !== code &&
      restored.profile.id === (await a.api("profile")).profile.id,
    "recovery mismatch",
  );
  await other.api("recover", { code }, "INVALID_CODE");
  await other.connect(a.room);
  check(
    (await a.take("closed").then((p) => p.code)) === 4001,
    "device takeover",
  );
  check(
    other.last.seat === start.seat &&
      same(other.last.view, start.view) &&
      other.last.revision === start.revision,
    "reconnect changed hand",
  );
  pair[0] = other;
  await takeoverTest(pair, a);
  return other;
}

async function takeoverTest(pair, a) {
  const [other, b] = pair;
  const start = other.last;
  const good = other.command("act", { action: { type: "bid", arg: 3 } });
  other.send(good);
  await Promise.all(
    pair.map((c) => c.state((p) => p.revision > start.revision)),
  );
  check(
    pair.every((c) => c.last.revision === start.revision + 1),
    "invalid operation advanced state",
  );
  await other.reject(good, "DUPLICATE");
  await other.reject({ ...good, id: crypto.randomUUID() }, "STALE");
  // Disconnect the *current* player, keeping the other seat present. A first
  // bid of three makes seat 0 the landlord and thus the next lead as well.
  check(
    other.last.view.legal && other.last.view.landlord === 0,
    "expected lead",
  );
  other.socket.close(1000, "Refresh");
  const offline = await b.state((p) => !p.members[0].connected);
  const takeover = await b.state((p) => p.revision > offline.revision);
  check(
    takeover.revision === offline.revision + 1 && takeover.view.turn === 1,
    "wrong takeover action",
  );
  check(
    takeover.now >= offline.deadline && offline.deadline - offline.now >= 3500,
    "early disconnected action",
  );
  const close = await other.take("closed");
  check(close.code === 1000 || close.code === 1005, "abnormal close handshake");
  await a.connect(a.room);
  check(
    a.last.seat === 0 && a.last.revision === takeover.revision,
    "reclaimed seat",
  );
  pair[0] = a;
  return { disconnectMs: takeover.now - offline.now, close: close.code };
}

async function disconnect() {
  const pair = await friends(dd, [human, human, bot]);
  const a = new Peer();
  a.cookie = pair[0].cookie;
  a.room = pair[0].room;
  const result = await takeoverTest(pair, a);
  for (const c of pair) c.socket.close(1000, "Test complete");
  return result;
}

async function hint(c) {
  c.send(c.command("hint"));
  const h = await c.take("hint");
  check(
    h.difficulty === "normal" &&
      errorFor(c.last.view, h.action) === "" &&
      same(
        h.action,
        decide(c.last.view, { difficulty: "normal", hint: true }).action,
      ),
    "public hint strategy",
  );
}

async function finish(pair, config, original) {
  let turns = 0,
    hands = 0;
  const net = [0, 0];
  while (true) {
    const [a, b] = pair;
    const x = a.last,
      y = b.last;
    const v = x.view,
      u = y.view;
    check(
      x.matchId &&
        x.matchId === y.matchId &&
        x.revision === y.revision &&
        x.handId === y.handId &&
        same(v.players, u.players) &&
        same(v.result, u.result) &&
        same(v.board, u.board) &&
        same(v.scores, u.scores) &&
        same(v.score, u.score),
      "client states diverged",
    );
    check(
      !v.hand.some((c) => u.hand.some((d) => d.id === c.id)),
      "identical private card",
    );
    check(
      x.members.filter((m) => m.kind === "human").length === 2 &&
        x.members.filter((m) => m.kind === "bot").length === config.n - 2,
      "seat makeup",
    );
    if (v.done) {
      hands++;
      if (config.game === "poker")
        for (const i of [0, 1])
          net[i] += v.result.gains[i] - v.players[i].total;
    }
    if (x.status === "finished") break;
    const actor = pair.find((c) => c.last.view.legal);
    if (actor) {
      const own = actor.last.view;
      const action =
        config.game === "poker" ? { type: "call" } : decide(own).action;
      check(!errorFor(own, action), "illegal client action");
      await sleep(35);
      actor.send(actor.command("act", { action }));
      turns++;
    }
    check(x.revision < 5000, "no match termination");
    await Promise.all(
      pair.map((c) => c.state((p) => p.revision > x.revision, 35000)),
    );
    check(
      pair.every((c) => c.last.revision === x.revision + 1),
      "missed or duplicated action",
    );
  }
  const { last: p } = pair[0];
  check(
    p.view.done &&
      hands > 0 &&
      (config.game !== "mah" || p.view.ended) &&
      (config.mode !== "cash" || hands === 10),
    "early finish",
  );
  const xp = await Promise.all(
    pair.map(async (c, i) => {
      const v = c.last.view;
      const expected = reward({
        ...config,
        win: (v.landlord === i) === (v.last === v.landlord),
        place:
          v.scores &&
          1 +
            v.scores.filter(
              (s, j) => s > v.scores[i] || (s === v.scores[i] && j < i),
            ).length,
        net: net[i],
        hands,
      });
      for (let retry = 0; retry < 6; retry++) {
        const { profile } = await c.api("profile");
        if (profile.xp === expected) return expected;
        await sleep(500);
      }
      throw Error("XP mismatch at seat " + i);
    }),
  );
  if (original) {
    await pair[0].reject(
      pair[0].command("act", { action: { type: "pass" } }),
      "CLOSED",
    );
    check(
      (await original.api("profile")).profile.xp === xp[0],
      "cross-device settlement",
    );
  }
  for (const c of pair) c.socket.close(1000, "Test complete");
  return {
    hands,
    turns,
    revision: p.revision,
    xp,
    ...(original
      ? {
          recovery: true,
          disconnectTakeover: true,
          duplicateRejected: true,
          phrases: true,
        }
      : {}),
    frames: pair.reduce((n, c) => n + c.frames, original?.frames || 0),
  };
}
async function game(config) {
  const pair = await friends(config, [
    human,
    human,
    ...Array(config.n - 2).fill(bot),
  ]);
  const original = config.game === "dd" ? await controls(pair) : null;
  return finish(pair, config, original);
}
async function full() {
  const pair = await Promise.all([guest(), guest()]);
  const [a, b] = pair;
  const { room } = await a.api("match", cash);
  await a.connect(room);
  check(a.last.status === "waiting", "not an isolated queue");
  const t = Date.now();
  check((await b.api("match", cash)).room === room, "match bucket");
  await b.connect(room);
  await a.state(playing);
  if (!playing(b.last)) await b.state(playing);
  const wait = Date.now() - t;
  check(
    wait < 20000 && a.last.config.timed && a.last.config.hints,
    "instant match",
  );
  await hint(pair.find((c) => c.last.view.legal));
  return { wait, ...(await finish(pair, cash)) };
}
async function fill() {
  const a = await guest();
  const { room } = await a.api("match", dd);
  await a.connect(room);
  check(a.last.status === "waiting", "not an isolated queue");
  await a.leave();
  const b = await guest();
  const target = (await b.api("match", dd)).room;
  await b.connect(target);
  const waitStart = b.last.now;
  check(
    b.last.status === "waiting" && b.last.members.filter(Boolean).length === 1,
    "cancel did not free seat",
  );
  await b.state(playing, 35000);
  const p = b.last;
  const wait = p.now - waitStart;
  check(
    wait >= 20000 &&
      wait <= 30000 &&
      p.members.filter((m) => m.kind === "bot" && m.difficulty === "normal")
        .length === 2,
    "public fill",
  );
  await hint(b);
  await a.api("join", { room: target }, "CLOSED");
  await b.leave();
  return { wait, cancel: true, normalBots: 2 };
}
async function timeout() {
  const [a, b] = await friends(dd, [human, human, bot], true);
  const start = a.last;
  check(
    start.view.legal &&
      start.deadline - start.now >= 19000 &&
      start.deadline - start.now <= 21000,
    "server deadline",
  );
  await a.state((p) => p.revision > start.revision, 30000);
  const elapsed = a.last.now - start.now;
  check(
    elapsed >= 19000 && a.last.revision === start.revision + 1,
    "timeout takeover",
  );
  await a.reject(
    a.command("act", {
      revision: start.revision,
      action: { type: "bid", arg: 3 },
    }),
    "STALE",
  );
  a.socket.close(1000, "Test complete");
  b.socket.close(1000, "Test complete");
  return { elapsed, timeoutActions: 1 };
}
async function host() {
  const [a, b] = await Promise.all([guest(), guest()]);
  const { room } = await a.api("create", {
    ...dd,
    seats: [human, human, human],
    timed: false,
    hints: true,
  });
  await a.connect(room);
  await b.api("join", { room });
  await b.api("join", { room });
  await b.connect(room);
  check(b.last.members.filter(Boolean).length === 2, "duplicate seat");
  await a.leave();
  await b.state((p) => p.host === 1);
  check(!b.last.members[0] && b.last.members[1].ready, "owner handoff");
  b.send(b.command("fill"));
  await b.state((p) => p.members.filter((m) => m?.kind === "bot").length === 2);
  b.send(b.command("start"));
  await b.state(playing);
  await b.leave();
  return { transferred: true, filled: 2 };
}
// Only isolated test accounts: four full matches of minimum raises against
// folds. Never set the difficulty, XP, ratings or card stream from the test.
async function dynamic() {
  const pair = await Promise.all([guest(), guest()]);
  const [a, b] = pair;
  const sampleCounts = [];
  for (let k = 1; k <= 4; k++) {
    const { room } = await a.api("match", cash);
    await a.connect(room);
    check((await b.api("match", cash)).room === room, "dynamic queue");
    await b.connect(room);
    await a.state(playing);
    if (!playing(b.last)) await b.state(playing);
    while (a.last.status !== "finished") {
      const rev = a.last.revision;
      const c = pair.find((p) => p.last.view.legal);
      if (c) {
        const l = c.last.view.legal;
        const action =
          c === a ? { type: "raise", arg: l.min } : { type: "fold" };
        check(!errorFor(c.last.view, action), "dynamic action");
        c.send(c.command("act", { action }));
      }
      await Promise.all(pair.map((p) => p.state((x) => x.revision > rev)));
    }
    await Promise.all(
      pair.map(async (p) => {
        await p.take("credit");
        await p.leave();
        const profile = (await p.api("profile")).profile;
        check(
          profile.samples.poker.length === k &&
            profile.samples.poker.at(-1) === Number(p === a),
          "sample history",
        );
      }),
    );
    sampleCounts.push(k);
  }
  const tiers = await Promise.all(
    pair.map(async (p, i) => {
      const { room } = await p.api("match", { ...cash, n: 3 + i });
      await p.connect(room);
      await p.state(playing, 35000);
      const tier = i ? "easy" : "hard";
      check(
        p.last.members
          .slice(1)
          .every((m) => m.kind === "bot" && m.difficulty === tier),
        "dynamic tier",
      );
      if (p.last.view.legal) await hint(p);
      await p.leave();
      return tier;
    }),
  );
  return { sampleCounts, tiers, completedHands: 40 };
}
const cases = {
  dynamic,
  disconnect,
  host,
  dd: () => game(dd),
  poker: () => game({ ...cash, n: 3 }),
  mah: () => game(mah),
  full,
  fill,
  timeout,
};
const groups = {
  all: Object.keys(cases).filter((k) => k !== "disconnect" && k !== "dynamic"),
  quick: ["dd", "full"],
  public: ["full", "fill"],
};
async function main() {
  check(
    /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) ||
      origin === "https://p7.play-thewyj-uk.pages.dev",
    "local or isolated preview only",
  );
  const names = Object.hasOwn(groups, suite) ? groups[suite] : [suite];
  check(
    names.every((name) => Object.hasOwn(cases, name)),
    "unknown suite",
  );
  const results = await Promise.allSettled(
    names.map(async (name) => {
      const start = Date.now();
      try {
        const result = await cases[name]();
        console.log(
          JSON.stringify({
            origin,
            startedAt: new Date(start).toISOString(),
            name,
            ok: true,
            durationMs: Date.now() - start,
            ...result,
          }),
        );
      } catch (error) {
        console.error(
          JSON.stringify({
            origin,
            startedAt: new Date(start).toISOString(),
            name,
            ok: false,
            durationMs: Date.now() - start,
            error: error.message,
            at: error.stack
              .split("\n")
              .slice(1, 4)
              .map((s) => s.match(/p7-live\.js:(\d+)/)?.[1]),
          }),
        );
        throw error;
      }
    }),
  );
  if (results.some((r) => r.status === "rejected")) process.exitCode = 1;
}
main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const c of clients) c.socket?.close(1000, "Test complete");
  });
