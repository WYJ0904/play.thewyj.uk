"use strict";
const { levels, styles } = require("./decision");
const { project, errorFor } = require("./view");
const { create, apply, invariant } = require("./game");
const { resultRows, replay } = require("./records");
const { recorder } = require("./events");
const modes = {
  mah: ["east", "south"],
  poker: ["cash", "tournament"],
  dd: ["bid", "rob"],
};
const version = {
  schemaVersion: 2,
  rulesVersion: 1,
  engineVersion: "592c6ae-p4",
  strategyVersion: 1,
};
function check(ok) {
  if (!ok) throw Error("无效或过期的对局数据");
}
function settings({
  game,
  mode,
  n,
  difficulty = "normal",
  style = "balanced",
}) {
  check(Object.hasOwn(modes, game));
  mode ??= modes[game][0];
  n ??= game === "mah" ? 4 : game === "dd" ? 3 : 6;
  check(
    modes[game].includes(mode) &&
      levels.includes(difficulty) &&
      styles.includes(style),
  );
  check(
    Number.isInteger(n) &&
      (game === "poker" ? n >= 2 && n <= 6 : n === (game === "dd" ? 3 : 4)),
  );
  return { game, mode, n, difficulty, style };
}
// A small non-security checksum for accidental damage, never an authenticity claim.
function checksum(o) {
  const s = JSON.stringify(o, (_, v) => (v instanceof Set ? [...v] : v));
  let h = 0;
  for (let i = 0; i < s.length; i++)
    h = (Math.imul(31, h) + s.charCodeAt(i)) >>> 0;
  return h;
}
function clean(a) {
  const { type, arg } = a;
  if (["call", "fold", "tsumo", "pass", "abort", "next"].includes(type))
    return { type };
  return { type, arg: structuredClone(arg) };
}
function table(opts) {
  const config = settings(opts),
    { game } = config;
  const seed = opts.seed ?? crypto.getRandomValues(new Uint32Array(1))[0];
  const matchId = opts.matchId ?? crypto.randomUUID();
  check(
    Number.isInteger(seed) &&
      seed >= 0 &&
      seed <= 0xffffffff &&
      typeof matchId === "string" &&
      /^[\w-]{1,80}$/.test(matchId),
  );
  const factsForTurn = recorder(),
    g = create(config, seed, factsForTurn.trace),
    journal = [],
    played = [],
    archive = [],
    ids = new Map();
  let handId = 1,
    frames = [],
    requestId = 0;
  const bound = () => ({
    matchId,
    handId,
    expectedRevision: journal.length,
    seat: g.turn,
  });
  const view = () => {
    const v = project(game, g, 0, played);
    if (frames.at(-1)?.view.dealt) v.dealt = [...frames.at(-1).view.dealt];
    return v;
  };
  const events = () => structuredClone(frames.at(-1).events);
  function record() {
    invariant(game, g, played);
    const v = project(game, g, 0, played);
    delete v.legal;
    const revision = journal.length;
    const facts = factsForTurn.take(v).map((e, index) => ({
      ...e,
      matchId,
      handId,
      revision,
      index,
      visibility: "public",
    }));
    frames.push({ view: v, events: facts, handId, revision });
    if (g.done)
      archive.push({
        key: matchId + "/" + handId,
        frames,
        rows: resultRows(config, matchId, handId, g, frames),
      });
  }
  record();
  function commit(command, controller) {
    const { commandId, action } = command;
    check(typeof commandId === "string" && /^[\w-]{1,80}$/.test(commandId));
    const prior = ids.get(commandId);
    if (prior) {
      check(prior.signature === JSON.stringify(command));
      return { duplicate: true, revision: prior.revision };
    }
    check(Object.entries(bound()).every(([k, v]) => command[k] === v));
    check(controller === (g.turn > 0 ? "algorithm" : "human"));
    const a = clean(action);
    if (g.done) {
      check(a.type === "next" && !g.ended && g.champion == null);
      g.start();
      played.length = 0;
      handId++;
      frames = [];
    } else {
      const v = project(game, g, g.turn, played);
      const error = errorFor(v, a);
      if (error) throw Error(error);
      const round = g.round;
      check(apply(game, g, a, played));
      if (game === "dd" && round !== g.round) {
        handId++;
        played.length = 0;
        frames = [];
      }
    }
    requestId++;
    journal.push([commandId, a]);
    ids.set(commandId, {
      signature: JSON.stringify(command),
      revision: journal.length,
    });
    record();
    return {
      revision: journal.length,
      events: events(),
    };
  }
  const command = (action, commandId = crypto.randomUUID()) => ({
    ...bound(),
    commandId,
    action,
  });
  function checkpoint() {
    const data = {
      ...version,
      config,
      matchId,
      handId,
      seed,
      revision: journal.length,
      journal,
      state: checksum(g),
    };
    return structuredClone({ ...data, checksum: checksum(data) });
  }
  const api = {
    view,
    events,
    command,
    submit: (cmd) => commit(cmd, "human"),
    get config() {
      return { ...config };
    },
    get cursor() {
      return bound();
    },
    get finished() {
      return !!g.ended || g.champion != null;
    },
    async decide(run, limits = {}) {
      check(!g.done);
      const token = ++requestId,
        stamp = bound();
      const v = project(game, g, g.turn, played);
      const d = await run(v, {
        ...limits,
        difficulty: config.difficulty,
        style: config.style,
      });
      if (token !== requestId || !d) return null;
      check(!errorFor(v, d.action));
      // A hint is read-only. The caller must still submit the selected legal action.
      if (stamp.seat === 0) return { ...d, ...stamp, requestId: token };
      return commit(
        { ...stamp, action: d.action, commandId: crypto.randomUUID() },
        "algorithm",
      );
    },
    cancel() {
      requestId++;
    },
    checkpoint,
    replay: (personal = false) => replay(frames, personal),
    get archiveCount() {
      return archive.length;
    },
    archives: (from = 0) => structuredClone(archive.slice(from)),
  };
  if (opts.restore) {
    const cp = opts.restore;
    for (const row of cp.journal) {
      check(Array.isArray(row) && row.length === 2);
      const [id, a] = row;
      commit(command(a, id), g.turn > 0 ? "algorithm" : "human");
    }
    check(
      cp.state === checksum(g) &&
        cp.handId === handId &&
        cp.revision === journal.length,
    );
  }
  return api;
}
function restore(cp) {
  const { checksum: hash, ...data } = cp;
  check(typeof data.matchId === "string" && Number.isInteger(data.seed));
  check(Object.entries(version).every(([k, v]) => data[k] === v));
  check(
    Array.isArray(data.journal) &&
      data.journal.length <= 50000 &&
      JSON.stringify(data).length <= 8000000 &&
      checksum(data) === hash,
  );
  return table({
    ...data.config,
    seed: data.seed,
    matchId: data.matchId,
    restore: cp,
  });
}
module.exports = { table, restore, settings, checksum, version, modes };
