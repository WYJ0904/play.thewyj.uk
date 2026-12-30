"use strict";
const messages = {
  NOT_READY: "请等所有真人准备，空席可以用算法补位。",
  NOT_HOST: "只有房主可以操作。",
  CLOSED: "房间已开局或已结束。",
  FULL: "房间已满。",
  LEFT: "你已离开本场对局。",
  BUSY: "上一场匹配还未结束。",
  NOT_TURN: "请等待行动。",
  TIMEOUT: "本次操作已超时。",
  STALE: "牌局已更新。",
  ILLEGAL_ACTION: "请检查所选动作。",
  RATE_LIMIT: "操作太频繁，请稍后重试。",
  NO_HINT: "本桌已关闭提示。",
  INVALID_SESSION: "会话已失效，请重新进入。",
  INVALID_REQUEST: "请检查邀请码或房间设置。",
  OFFLINE: "网络未连接，仍可单机对局。",
};
const storageKey = "round.p7.room";
function remember(room) {
  try {
    if (room) sessionStorage.setItem(storageKey, room);
    else sessionStorage.removeItem(storageKey);
  } catch {}
}
function createClient(sync, handlers) {
  let ws,
    last,
    generation = 0,
    timer,
    attempts = 0;
  function command(type, extra = {}) {
    if (ws?.readyState !== 1 || !last) return false;
    const { room, matchId, handId, revision } = last;
    ws.send(
      JSON.stringify({
        v: 1,
        type,
        id: crypto.randomUUID(),
        room,
        matchId,
        handId,
        revision,
        ...extra,
      }),
    );
    return true;
  }
  function exit(notify = true) {
    generation++;
    clearTimeout(timer);
    if (notify && last?.status !== "finished") command("leave");
    ws?.close(1000);
    ws = null;
    last = null;
    attempts = 0;
    remember("");
  }
  function connect(room, token, resuming) {
    if (token !== generation) return;
    const next = new WebSocket(
      location.origin.replace(/^http/, "ws") + "/api/room/" + room,
    );
    ws = next;
    const current = () => token === generation && ws === next;
    let resumed = resuming;
    const timeout = setTimeout(() => {
      if (current() && next.readyState === 0) next.close();
    }, 10000);
    next.onmessage = (event) => {
      if (!current()) return;
      const p = JSON.parse(event.data);
      switch (p.type) {
        case "credit":
          return sync.refresh();
        case "hint":
          if (p.revision === last?.revision) handlers.hint(p);
          return;
        case "phrase":
          return handlers.bubble(p.seat, p.phrase);
        case "error":
          return handlers.error(messages[p.error] || "请检查牌局状态。");
        case "state": {
          if (p.v !== 1 || p.room !== room || (last && p.seq <= last.seq))
            return;
          if (
            last?.matchId &&
            (p.matchId !== last.matchId || p.revision < last.revision)
          )
            return;
          const previous = last;
          last = p;
          attempts = 0;
          remember(p.status === "finished" ? "" : room);
          const animate =
            !resumed &&
            p.view &&
            ((!previous?.view && p.revision === 0) ||
              p.revision === previous?.revision + 1);
          const restored = resumed;
          resumed = false;
          handlers.state(p, animate, restored);
        }
      }
    };
    next.onclose = (e) => {
      clearTimeout(timeout);
      if (!current() || last?.status === "finished") return;
      if (
        e.code === 4001 ||
        e.code === 4004 ||
        e.code === 1008 ||
        ++attempts > 6
      ) {
        exit(false);
        handlers.end(
          e.code === 4001
            ? "已在其他窗口或设备接管。"
            : "连接已结束，可尝试重新加入。",
        );
        return;
      }
      handlers.away();
      timer = setTimeout(
        () => connect(room, token, true),
        Math.min(6000, 500 * 2 ** (attempts - 1)) + Math.random() * 250,
      );
    };
  }
  async function join(kind, body) {
    exit();
    const token = generation;
    try {
      const { room } = await sync.request(kind, body);
      if (token === generation) {
        remember(room);
        connect(room, token, false);
      }
    } catch (e) {
      throw Error(messages[e.code] || "未能进入房间，请稍后重试。");
    }
  }
  function resume() {
    try {
      const room = sessionStorage.getItem(storageKey);
      if (
        sync.online() &&
        navigator.onLine &&
        room &&
        /^[A-Z2-9]{6}$/.test(room)
      )
        connect(room, generation, true);
    } catch {}
  }
  return { join, command, exit, resume };
}
module.exports = { createClient };
