"use strict";

const { createReferee, restoreReferee } = require("./referee");
const { settings } = require("../src/p4/table");
const { decide, levels, styles } = require("../src/p4/decision");
const { levelFor, multiplier } = require("../src/online/xp");
const { publicDifficulty } = require("../src/online/difficulty");

const minute = 60000;
function check(ok, code = "INVALID_REQUEST") {
  if (!ok) throw Object.assign(Error(code), { code });
}
function configFor(b, kind) {
  check(typeof b?.game === "string");
  let config;
  try {
    config = settings({ game: b.game, mode: b.mode, n: b.n });
  } catch {
    check(false);
  }
  const { game, mode, n } = config;
  check(mode === b.mode && n === b.n);
  if (kind === "public") return { game, mode, n, hints: true, timed: true };
  check(typeof b.hints === "boolean" && typeof b.timed === "boolean");
  check(
    Array.isArray(b.seats) &&
      b.seats.length === n &&
      b.seats[0]?.kind === "human",
  );
  for (const seat of b.seats)
    check(
      seat?.kind === "human" ||
        (seat?.kind === "bot" &&
          levels.includes(seat.difficulty) &&
          styles.includes(seat.style)),
    );
  return { game, mode, n, hints: b.hints, timed: b.timed };
}
const bot = (difficulty = "normal", style = "balanced") => ({
  kind: "bot",
  difficulty,
  style,
});
function newRoom(room, kind, config, seats, now) {
  return {
    room,
    kind,
    config,
    status: "waiting",
    host: 0,
    seq: 0,
    members: Array.from({ length: config.n }, (_, i) =>
      kind === "friend" && seats[i].kind === "bot"
        ? bot(seats[i].difficulty, seats[i].style)
        : null,
    ),
    expires: now + 15 * minute,
    deadline: kind === "public" ? now + 25000 : null,
    outbox: [],
    commandIds: [],
    difficulty: "normal",
    weights: [],
    samples: [],
  };
}
const findSeat = (r, id) => r.members.findIndex((m) => m?.id === id);
const humans = (r) => r.members.filter((m) => m?.kind === "human");
const live = (r) => humans(r).some((m) => m.connected && !m.left && !m.out);
function reserve(r, profile, now) {
  const prev = findSeat(r, profile.id);
  if (prev !== -1) {
    check(!r.members[prev].left, "LEFT");
    return;
  }
  check(r.status === "waiting" && (!r.deadline || now < r.deadline), "CLOSED");
  const seat = r.members.indexOf(null);
  check(seat >= 0, "FULL");
  r.members[seat] = {
    kind: "human",
    id: profile.id,
    name: profile.name,
    level: levelFor(profile.xp).level,
    samples: profile.samples[r.config.game],
    ready: r.kind === "public" || r.host === seat,
    connected: false,
    release: now + 25000,
    moves: 0,
    auto: 0,
    net: 0,
  };
}
function fill(r) {
  r.members = r.members.map((m) => m ?? bot());
}
function drop(r, i, now) {
  if (r.status === "waiting") {
    r.members[i] = null;
    if (r.host === i) {
      const host = humans(r).find((m) => m.connected) ?? humans(r)[0];
      if (host) {
        r.host = r.members.indexOf(host);
        host.ready = true;
      }
    }
    if (!humans(r).length) r.expires = now;
  } else {
    const m = r.members[i];
    m.connected = false;
    m.left = true;
    if (!live(r)) r.expires = Math.min(r.expires, now + 2 * minute);
    else if (r.snapshot?.state.turn === i) r.deadline = now + 500;
  }
}
function connect(r, i, now) {
  const m = r.members[i];
  check(!m.left && !m.out, "CLOSED");
  m.connected = true;
  m.release = null;
  if (
    r.status === "waiting" &&
    r.kind === "public" &&
    r.members.every((x) => x?.connected)
  )
    start(r, now);
  else if (r.status === "playing") {
    r.expires = now + 30 * minute;
    if (r.snapshot.state.turn === i && m.disconnectedTurn) {
      if (!r.config.timed) r.deadline = null;
      else r.deadline = m.originalDeadline ?? now + turnTime(r);
      m.disconnectedTurn = false;
    }
  }
}
function disconnect(r, i, now) {
  const m = r.members[i];
  m.connected = false;
  if (r.status === "waiting")
    m.release = now + (r.kind === "public" ? 5000 : 45000);
  else if (r.status === "playing" && !m.out) {
    if (r.snapshot.state.turn === i) {
      m.disconnectedTurn = true;
      m.originalDeadline = r.deadline;
      r.deadline = Math.min(now + 4000, r.deadline ?? Infinity);
    }
    if (!live(r)) r.expires = Math.min(r.expires, now + 5 * minute);
  }
}

function average(values) {
  return values.reduce((a, b) => a + b, 0) / values.length;
}
function adjust(r) {
  if (r.kind === "public") {
    r.difficulty = publicDifficulty(r.samples, r.difficulty);
    for (const m of r.members)
      if (m.kind === "bot") m.difficulty = r.difficulty;
  }
  const weights = r.members
    .filter((m, i) => m.kind === "bot" && !r.snapshot?.state.places?.[i])
    .map((m) => multiplier(m.difficulty));
  r.weights.push(weights.length ? average(weights) : 1);
}
function start(r, now) {
  check(
    r.status === "waiting" &&
      live(r) &&
      r.members.every((m) => m?.kind === "bot" || (m?.connected && m.ready)),
    "NOT_READY",
  );
  r.matchId = crypto.randomUUID();
  r.status = "playing";
  // At most one sample per completed game index; a single multi-player result
  // cannot populate a whole window by counting each player separately.
  const series = humans(r).map((m) => m.samples);
  for (let k = 8; k >= 1; k--) {
    const row = series.map((s) => s.at(-k)).filter((x) => x != null);
    if (row.length) {
      r.difficulty = publicDifficulty(r.samples, r.difficulty);
      r.samples.push(average(row));
    }
  }
  adjust(r);
  advance(r, createReferee(r.config), now);
}
const turnTime = (r) => (r.config.game === "poker" ? 30000 : 20000);
function advance(r, t, now) {
  r.snapshot = t.snapshot();
  r.expires = now + 30 * minute;
  if (t.done) {
    score(r, t, now);
    if (t.finished || humans(r).every((m) => m.left || m.out)) {
      r.status = "finished";
      r.deadline = null;
      r.expires = now + 2 * minute;
    } else r.deadline = now + 3500;
    return;
  }
  const m = r.members[t.turn];
  if (m.kind === "bot" || m.left)
    r.deadline = now + (t.revision === 0 ? 1350 : 480);
  else if (!m.connected) {
    m.originalDeadline = r.config.timed ? now + turnTime(r) : null;
    m.disconnectedTurn = true;
    r.deadline = now + 2500;
  } else r.deadline = r.config.timed ? now + turnTime(r) : null;
}
function score(r, t, now) {
  const { game, mode, n } = r.config;
  const performance = [];
  for (const m of humans(r)) {
    const i = r.members.indexOf(m);
    if (m.out || m.left) continue;
    const v = t.view(i);
    const row = {
      id: r.matchId + "/match",
      game,
      mode,
      n,
      multiplier: average(r.weights),
    };
    let value,
      claim = t.finished;
    if (game === "dd") {
      row.win = (v.last === v.landlord) === (i === v.landlord);
      value = Number(row.win);
    } else if (game === "mah") {
      row.place =
        1 +
        v.scores.filter(
          (s, j) => s > v.scores[i] || (s === v.scores[i] && j < i),
        ).length;
      value = t.finished
        ? (4 - row.place) / 3
        : 0.5 + 0.5 * Math.sign(v.result.net[i]);
    } else if (mode === "cash") {
      row.id = r.matchId + "/" + t.handId;
      row.multiplier = r.weights.at(-1);
      row.hands = 1;
      row.net = v.result.gains[i] - v.players[i].total;
      m.net += row.net;
      value = 0.5 + 0.5 * Math.sign(row.net);
      claim = v.players[i].count === 2;
    } else {
      row.place = v.places[i];
      claim = !!row.place;
      value = claim
        ? (n - row.place) / (n - 1)
        : 0.5 + 0.5 * Math.sign(v.result.gains[i] - v.players[i].total);
      if (claim && !t.finished) m.out = true;
    }
    const eligible =
      (m.moves > 0 || (mode === "cash" && m.connected && !m.auto)) &&
      m.auto <= m.moves &&
      m.auto < 6;
    if (eligible) performance.push(value);
    if (claim && eligible) {
      if (r.kind === "public" && (mode !== "cash" || t.finished))
        row.performance =
          mode === "cash" ? 0.5 + 0.5 * Math.sign(m.net) : value;
      r.outbox.push({ owner: m.id, result: row });
      r.retry = now + 10;
    }
    if (mode === "cash") m.auto = m.moves = 0;
  }
  if (performance.length)
    r.samples = [...r.samples.slice(-7), average(performance)];
}
function wake(r, now) {
  if (r.status === "waiting") {
    for (const m of humans(r))
      if (
        !m.connected &&
        (m.release <= now || (r.deadline && r.deadline <= now))
      )
        drop(r, r.members.indexOf(m), now);
    if (r.kind === "public" && r.deadline <= now && live(r)) {
      fill(r);
      start(r, now);
    }
  } else if (
    r.status === "playing" &&
    live(r) &&
    r.deadline != null &&
    now >= r.deadline
  ) {
    const t = restoreReferee(r.snapshot);
    if (t.done) {
      adjust(r);
      t.next();
    } else {
      const m = r.members[t.turn];
      if (m.kind === "human") {
        m.auto++;
        m.disconnectedTurn = false;
      }
      const { action } = decide(
        t.view(t.turn),
        m.kind === "bot" ? m : { difficulty: "normal", allowPreflopFold: true },
      );
      t.apply(t.turn, action);
    }
    advance(r, t, now);
  }
}
function alarmAt(r) {
  const times = [r.expires];
  if (r.outbox.length) times.push(r.retry);
  if (r.status === "waiting") {
    for (const m of humans(r)) if (m.release) times.push(m.release);
    if (r.deadline) times.push(r.deadline);
  } else if (live(r) && r.deadline) times.push(r.deadline);
  return Math.min(...times);
}
function command(r, i, b, now) {
  check(
    b?.v === 1 &&
      b.room === r.room &&
      typeof b.id === "string" &&
      /^[\w-]{1,64}$/.test(b.id),
  );
  const m = r.members[i];
  check(m?.connected && !m.left && !m.out, "CLOSED");
  check(!r.commandIds.includes(b.id), "DUPLICATE");
  if (b.type === "leave") {
    drop(r, i, now);
    return;
  }
  if (r.status === "waiting") {
    check(r.kind === "friend");
    if (b.type === "ready") {
      check(typeof b.ready === "boolean" && r.host !== i);
      m.ready = b.ready;
    } else {
      check(r.host === i, "NOT_HOST");
      if (b.type === "fill") fill(r);
      else {
        check(b.type === "start");
        start(r, now);
      }
    }
  } else {
    check(r.status === "playing", "CLOSED");
    if (b.type === "phrase") {
      check(Number.isInteger(b.phrase) && b.phrase >= 0 && b.phrase < 8);
      check(!m.spoke || now - m.spoke >= 3000, "RATE_LIMIT");
      m.spoke = now;
      return { type: "phrase", seat: i, phrase: b.phrase };
    }
    const t = restoreReferee(r.snapshot);
    check(
      b.matchId === r.matchId &&
        t.handId === b.handId &&
        t.revision === b.revision,
      "STALE",
    );
    check(!t.done && t.turn === i, "NOT_TURN");
    check(!r.deadline || now < r.deadline, "TIMEOUT");
    if (b.type === "hint") {
      check(r.config.hints, "NO_HINT");
      check(m.hinted !== t.revision, "RATE_LIMIT");
      m.hinted = t.revision;
      const difficulty = "normal";
      const { action, reason } = decide(t.view(i), { hint: true, difficulty });
      return { type: "hint", action, reason, difficulty, revision: t.revision };
    }
    check(b.type === "act" && typeof b.action?.type === "string");
    try {
      t.apply(i, { type: b.action.type, arg: b.action.arg });
    } catch {
      check(false, "ILLEGAL_ACTION");
    }
    m.moves++;
    advance(r, t, now);
  }
  r.commandIds.push(b.id);
  if (r.commandIds.length > 128) r.commandIds.shift();
}
// A whitelist at the only egress boundary. Never spread a private member or
// the referee snapshot. The client has no access to other seats' legal moves.
function packet(r, i, now) {
  const { room, kind, config, status, host, seq, matchId, deadline } = r;
  const result = {
    v: 1,
    type: "state",
    room,
    kind,
    config,
    status,
    host,
    seq,
    matchId,
    deadline,
    now,
    seat: i,
    members: r.members.map((m) =>
      !m
        ? null
        : m.kind === "bot"
          ? bot(m.difficulty, m.style)
          : {
              kind: "human",
              name: m.name,
              level: m.level,
              ready: m.ready,
              connected: m.connected,
              left: !!m.left,
            },
    ),
  };
  if (r.snapshot) {
    const t = restoreReferee(r.snapshot);
    Object.assign(result, {
      handId: t.handId,
      revision: t.revision,
      view: t.view(i),
      events: t.events(),
    });
    if (result.view.phase === "offer" && !result.view.legal)
      result.deadline = null;
  }
  return result;
}
module.exports = {
  check,
  configFor,
  newRoom,
  findSeat,
  reserve,
  connect,
  disconnect,
  wake,
  alarmAt,
  command,
  packet,
};
