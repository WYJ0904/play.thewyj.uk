import { DurableObject } from "cloudflare:workers";
import { randomInt } from "node:crypto";
import { Accounts } from "./accounts.js";
import { verifyOffline } from "./offline.js";
import {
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
} from "./room.js";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const code = () =>
  Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join(
    "",
  );
const validCode = (s) => typeof s === "string" && /^[A-HJ-NP-Z2-9]{6}$/.test(s);
const directory = (env) => env.DIRECTORY.getByName("guests-v1");
const roomFor = (env, key) => env.ROOM.getByName("room:" + key);
const minutes = 60000;
function errorOf(e) {
  return {
    error:
      /^[A-Z_]{3,24}$/.test(e?.code) && !e.code.startsWith("ERR_")
        ? e.code
        : "UNAVAILABLE",
  };
}
function response(body, token, secure = true, status) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store, no-transform",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
  if (token)
    headers["Set-Cookie"] =
      (secure ? "__Host-round" : "round") +
      "=" +
      token +
      "; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000" +
      (secure ? "; Secure" : "");
  return new Response(JSON.stringify(body), {
    headers,
    status:
      status ??
      (body.error === "UNAVAILABLE"
        ? 503
        : body.error === "RATE_LIMIT"
          ? 429
          : body.error === "INVALID_SESSION"
            ? 401
            : body.error
              ? 400
              : 200),
  });
}

// All RPCs below are internal bindings. Only the default fetch handler is routed.
export class Directory extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.accounts = new Accounts(ctx.storage, env.GUEST_KEY);
    this.kv = ctx.storage.kv;
    this.accounts.sql.exec(
      "CREATE INDEX IF NOT EXISTS limit_expiry ON account_limits(reset)",
    );
  }
  access(op, token, ip, b) {
    try {
      const a = this.accounts;
      const tag = a.digest("ip", ip).slice(0, 32);
      const limit = (name, count, span = 10 * minutes) =>
        a.limit(tag + ":" + name, span, count);
      limit("all", 600);
      if (randomInt(64) === 0)
        a.sql.exec(
          "DELETE FROM account_limits WHERE rowid IN (SELECT rowid FROM account_limits WHERE reset<? LIMIT 256)",
          Date.now(),
        );
      const profile = a.authenticate(token);
      if (op === "session" && !profile) {
        limit("new", 45);
        return a.create();
      }
      check(profile, "INVALID_SESSION");
      if (op === "recover") {
        limit("recover", 6, 15 * minutes);
        return a.recover(b.code);
      }
      const { id } = profile;
      if (op === "rename") return { profile: a.rename(id, b.name) };
      if (op === "rotate") {
        limit("rotate", 16);
        return { code: a.rotate(id), profile };
      }
      if (op === "settle") {
        check(b.owner === id, "INVALID_SESSION");
        limit("solo", 160);
        a.limit("verify:" + id, minutes, 90);
      }
      if (op === "socket") limit("sockets", 150);
      if (["join", "create", "match"].includes(op)) {
        limit("rooms", 80);
        a.limit("rooms:" + id, minutes, 20);
        if (op === "join") limit("join", 35);
      }
      return { profile };
    } catch (e) {
      return errorOf(e);
    }
  }
  credit(id, row, source) {
    try {
      return { profile: this.accounts.settle(id, row, source) };
    } catch (e) {
      return errorOf(e);
    }
  }
  ticket(id, config, prior) {
    const key = "active:" + id,
      now = Date.now();
    const old = this.kv.get(key);
    if (old && old.until > now && old.key !== prior)
      return { ...old, existing: true };
    const pool = "pool:" + [config.game, config.mode, config.n].join("/");
    let t = this.kv.get(pool);
    if (!t || t.key === prior || t.created + 25000 <= now) {
      t = { room: code(), key: crypto.randomUUID(), created: now, pool };
      this.kv.put(pool, t);
    }
    this.kv.put(key, { ...t, until: now + 24 * 60 * minutes });
    return t;
  }
  release(ids, t) {
    for (const id of ids)
      if (this.kv.get("active:" + id)?.key === t.key)
        this.kv.delete("active:" + id);
    if (t.closed && this.kv.get(t.pool)?.key === t.key) this.kv.delete(t.pool);
  }
}

function send(ws, body) {
  if (ws.readyState === 1) ws.send(JSON.stringify(body));
}
export class Room extends DurableObject {
  get kv() {
    return this.ctx.storage.kv;
  }
  async verify(record) {
    try {
      return { result: await verifyOffline(record) };
    } catch {
      return { error: "INVALID_RESULT" };
    }
  }
  enter(profile, op, t, config, seats) {
    try {
      const now = Date.now();
      let r = this.kv.get("state");
      if (op === "create") check(!r, "COLLISION");
      if (op === "match" && r) check(r.ticket?.key === t.key, "COLLISION");
      if (!r) {
        check(
          op === "create" ||
            (op === "match" && !t.existing && t.created + 25000 > now),
          "CLOSED",
        );
        r = newRoom(
          t.room,
          op === "create" ? "friend" : "public",
          config,
          seats,
          now,
        );
        if (op === "match") {
          r.ticket = t;
          r.deadline = t.created + 25000;
        }
      }
      if (op === "join")
        check(r.kind === "friend" || findSeat(r, profile.id) >= 0, "CLOSED");
      if (op === "match" && t.existing) {
        check(r.status !== "finished" && r.expires > now, "CLOSED");
        const i = findSeat(r, profile.id);
        if (i < 0) return { error: now - t.created < 2000 ? "BUSY" : "CLOSED" };
        check(!r.members[i].left && !r.members[i].out, "BUSY");
        return { room: r.room };
      }
      check(now < r.expires, "CLOSED");
      reserve(r, profile, now);
      this.save(r);
      return { room: r.room };
    } catch (e) {
      return errorOf(e);
    }
  }
  // Bind to the authenticated guest at upgrade, never to a client seat number.
  fetch(request) {
    const id = request.headers.get("X-Guest"),
      r = this.kv.get("state");
    const i = r ? findSeat(r, id) : -1,
      now = Date.now();
    if (i < 0 || r.expires <= now || r.members[i].left || r.members[i].out)
      return response({ error: "CLOSED" });
    const [client, ws] = Object.values(new WebSocketPair());
    const lease = crypto.randomUUID();
    for (const old of this.ctx.getWebSockets(id)) old.close(4001, "Moved");
    this.ctx.acceptWebSocket(ws, [id]);
    ws.serializeAttachment({ id, lease, since: now, count: 0 });
    r.members[i].lease = lease;
    connect(r, i, now);
    this.save(r);
    return new Response(null, { status: 101, webSocket: client });
  }
  save(r, publish = true) {
    if (publish) r.seq++;
    this.kv.put("state", r);
    this.ctx.storage.setAlarm(alarmAt(r));
    if (publish) {
      for (const ws of this.ctx.getWebSockets()) {
        const { id, lease } = ws.deserializeAttachment();
        const i = findSeat(r, id),
          m = r.members[i];
        if (i < 0 || m.left || m.lease !== lease) continue;
        const frame = packet(r, i, Date.now());
        if (m.out) frame.status = "finished";
        send(ws, frame);
        if (m.out) ws.close(1000, "Eliminated");
      }
    }
  }
  webSocketMessage(ws, message) {
    const meta = ws.deserializeAttachment(),
      now = Date.now();
    const r = this.kv.get("state");
    const i = r ? findSeat(r, meta.id) : -1;
    if (i < 0 || r.members[i].lease !== meta.lease || now >= r.expires)
      return ws.close(4001, "Closed");
    if (now - meta.since >= 1000) {
      meta.since = now;
      meta.count = 0;
    }
    if (
      ++meta.count > 50 ||
      typeof message !== "string" ||
      message.length > 2048 ||
      new TextEncoder().encode(message).length > 2048
    )
      return ws.close(1008, "Limit");
    ws.serializeAttachment(meta);
    let b;
    try {
      b = JSON.parse(message);
    } catch {
      return send(ws, { type: "error", error: "INVALID_REQUEST" });
    }
    let reply;
    try {
      reply = command(r, i, b, now);
    } catch (e) {
      send(ws, { type: "error", ...errorOf(e) });
      return;
    }
    if (reply) {
      this.save(r, false);
      if (reply.type === "hint") send(ws, reply);
      else for (const peer of this.ctx.getWebSockets()) send(peer, reply);
      return;
    }
    if (b.type === "leave") {
      if (r.ticket && r.status === "waiting")
        this.release(r, [meta.id], !r.members.some((m) => m?.id));
      ws.close(1000, "Left");
    }
    this.save(r);
  }
  webSocketClose(ws, code = 1006) {
    if (ws.readyState !== 3) {
      if (
        code >= 1000 &&
        code < 5000 &&
        ![1004, 1005, 1006, 1015].includes(code)
      )
        ws.close(code);
      else ws.close();
    }
    const { id, lease } = ws.deserializeAttachment();
    const r = this.kv.get("state"),
      i = r ? findSeat(r, id) : -1;
    if (
      i < 0 ||
      r.members[i].lease !== lease ||
      r.members[i].left ||
      r.members[i].out
    )
      return;
    disconnect(r, i, Date.now());
    this.save(r);
  }
  webSocketError(ws) {
    this.webSocketClose(ws);
  }
  release(r, ids, closed) {
    if (r.ticket)
      this.ctx.waitUntil(
        directory(this.env)
          .release(ids, { ...r.ticket, closed })
          .catch(() => {}),
      );
  }
  async alarm() {
    const r = this.kv.get("state");
    if (!r) return;
    const now = Date.now();
    const before = r.members.filter((m) => m?.id).map((m) => m.id);
    if (r.outbox.length && r.retry <= now) {
      // Write-ahead outbox is part of the hand commit. A lost acknowledgement
      // retries the same receipt even after eviction, never a second hand.
      const batch = r.outbox;
      r.retry = now + 10000;
      r.expires = Math.max(r.expires, r.retry + 1000);
      this.save(r, false);
      const done = new Map();
      for (const job of batch) {
        const data = await directory(this.env)
          .credit(job.owner, job.result, r.kind)
          .catch(() => null);
        if (data?.profile)
          done.set(job.owner + "/" + job.result.id, data.profile);
      }
      const current = this.kv.get("state");
      if (!current || current.matchId !== r.matchId) return;
      current.outbox = current.outbox.filter(
        (j) => !done.has(j.owner + "/" + j.result.id),
      );
      for (const p of done.values()) {
        const seat = findSeat(current, p.id);
        if (seat >= 0) current.members[seat].level = levelForSafe(p.xp);
        for (const ws of this.ctx.getWebSockets(p.id))
          send(ws, { type: "credit" });
      }
      if (current.outbox.length) current.retry = Date.now() + 5000;
      this.save(current, false);
      return;
    }
    if (now >= r.expires && !r.outbox.length) {
      for (const ws of this.ctx.getWebSockets()) ws.close(4004, "Expired");
      this.release(r, before, true);
      await this.ctx.storage.deleteAll();
      return;
    }
    wake(r, now);
    const removed = before.filter((id) => findSeat(r, id) < 0);
    if (removed.length) this.release(r, removed, false);
    this.save(r);
  }
}

import { levelFor } from "../src/online/xp.js";
const levelForSafe = (xp) => levelFor(xp).level;
async function route(req, env) {
  const url = new URL(req.url);
  const secure = url.protocol === "https:";
  const origin = env.SITE;
  if (
    url.origin !== origin ||
    req.headers.get("Origin") !== origin ||
    url.search
  )
    return response({ error: "FORBIDDEN" }, null, true, 403);
  const path = url.pathname;
  const room = path.match(/^\/api\/room\/([A-Z2-9]{6})$/)?.[1];
  let op,
    b = {};
  if (room) {
    check(
      req.method === "GET" &&
        validCode(room) &&
        req.headers.get("Upgrade")?.toLowerCase() === "websocket",
    );
    op = "socket";
  } else {
    op = path.match(
      /^\/api\/(session|profile|settle|rotate|recover|rename|create|join|match)$/,
    )?.[1];
    check(
      op &&
        req.method === "POST" &&
        /^application\/json(?:;|$)/i.test(
          req.headers.get("Content-Type") || "",
        ),
    );
    const limit = op === "settle" ? 262144 : 4096;
    const size = Number(req.headers.get("Content-Length"));
    if (!size || size > limit || req.headers.has("Content-Encoding"))
      return response({ error: "TOO_LARGE" }, null, true, 413);
    const raw = await req.text();
    check(raw.length <= limit);
    try {
      b = JSON.parse(raw);
    } catch {
      check(false);
    }
    check(b?.v === 1, "VERSION");
  }
  const cookie = req.headers.get("Cookie") || "";
  const token = cookie.match(
    secure
      ? /(?:^|;\s*)__Host-round=([0-9a-f]{64})(?:;|$)/
      : /(?:^|;\s*)round=([0-9a-f]{64})(?:;|$)/,
  )?.[1];
  const hub = directory(env);
  const ip = req.headers.get("CF-Connecting-IP") || "local";
  const data = await hub.access(
    op,
    token,
    ip,
    op === "settle" ? { owner: b.owner } : b,
  );
  if (data.error) return response(data);
  const { profile } = data;
  if (op === "socket") {
    return roomFor(env, room).fetch(
      new Request(req.url, {
        headers: { Upgrade: "websocket", "X-Guest": profile.id },
      }),
    );
  }
  if (op === "settle") {
    const verified = await env.ROOM.getByName("verify:" + profile.id).verify(
      b.record,
    );
    return response(
      verified.error
        ? verified
        : await hub.credit(profile.id, verified.result, "offline"),
    );
  }
  if (op === "join") {
    check(validCode(b.room));
    return response(
      await roomFor(env, b.room).enter(profile, op, { room: b.room }),
    );
  }
  if (op === "create" || op === "match") {
    const config = configFor(b, op === "create" ? "friend" : "public");
    let prior;
    for (let attempt = 0; attempt < 4; attempt++) {
      const t =
        op === "create"
          ? { room: code() }
          : await hub.ticket(profile.id, config, prior);
      const result = await roomFor(env, t.room).enter(
        profile,
        op,
        t,
        config,
        op === "create" ? b.seats : null,
      );
      if (!["COLLISION", "CLOSED", "FULL"].includes(result.error))
        return response(result);
      prior = t.key;
    }
    return response({ error: "BUSY" });
  }
  return response(
    { profile, ...(data.code ? { code: data.code } : {}) },
    data.token,
    secure,
  );
}

export default {
  async fetch(req, env) {
    try {
      return await route(req, env);
    } catch (e) {
      return response(errorOf(e));
    }
  },
};
