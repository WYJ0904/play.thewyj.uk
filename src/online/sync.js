"use strict";

const { reward } = require("./xp");
const cacheKey = "round.p7.progress";
const emptyCash = () => ({ hands: 0, net: 0, multiplier: 0 });
const guest = () => ({ id: "", name: "游客", xp: 0, cash: emptyCash() });
const online = () =>
  [
    "https://play.thewyj.uk",
    "https://p7.play-thewyj-uk.pages.dev",
    "http://127.0.0.1:8787",
  ].includes(location.origin);

function profileOf(p) {
  if (
    typeof p?.id !== "string" ||
    typeof p.name !== "string" ||
    !/^[\p{L}\p{Nd}·_-]{1,12}$/u.test(p.name) ||
    !Number.isSafeInteger(p.xp) ||
    p.xp < 0 ||
    !Number.isInteger(p.cash?.hands) ||
    p.cash.hands < 0 ||
    p.cash.hands >= 10 ||
    !Number.isSafeInteger(p.cash.net) ||
    !Number.isFinite(p.cash.multiplier)
  )
    throw Error("INVALID_PROFILE");
  const { id, name, xp, cash } = p;
  return { id, name, xp, cash: { ...cash } };
}

function cached() {
  try {
    return profileOf(JSON.parse(localStorage.getItem(cacheKey)));
  } catch {
    return guest();
  }
}

// Only the small summary is needed to project XP. Full replays stay in IDB.
function preview({ base, pending }) {
  const result = profileOf(base);
  for (const item of pending) {
    if (item.owner !== result.id) continue;
    if (item.mode !== "cash") result.xp += reward(item);
    else {
      const cash = result.cash;
      cash.net += item.net;
      cash.multiplier += item.multiplier;
      if (++cash.hands === 10) {
        result.xp += reward({
          ...item,
          ...cash,
          multiplier: cash.multiplier / 10,
        });
        result.cash = emptyCash();
      }
    }
  }
  return result;
}

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("round.p7.outbox", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("data");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Summary, payload and receipt change together. A null payload is a receipt,
// which prevents replaying a completed hand from an older tab or restored save.
function outbox() {
  const opened = open().catch(() => null);
  const memory = new Map();
  const fresh = () => ({ base: guest(), pending: [] });
  return async (select, change) => {
    const db = await opened;
    if (!db) {
      const state = memory.get("state") || fresh();
      const key = select(state);
      const value = change(state, memory.get(key), (row) =>
        memory.set(key, row),
      );
      memory.set("state", state);
      return { value, profile: preview(state) };
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction("data", "readwrite");
      const store = tx.objectStore("data");
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || Error("LOCAL_STORAGE"));
      const read = store.get("state");
      read.onsuccess = () => {
        const state = read.result || fresh();
        const key = select(state);
        const apply = (data) => {
          try {
            const value = change(state, data, (row) => store.put(row, key));
            store.put(state, "state");
            result = { value, profile: preview(state) };
          } catch (error) {
            tx.abort();
            reject(error);
          }
        };
        if (!key) return apply();
        const req = store.get(key);
        req.onsuccess = () => apply(req.result);
      };
    });
  };
}

function failure(code) {
  return Object.assign(Error(code), { code });
}

function createSync(onChange = () => {}) {
  let rerun = false,
    profile = cached(),
    authenticated = false,
    active,
    timer,
    retry = 0;
  const transact = outbox();
  async function update(change, select = () => null) {
    const result = await transact(select, change);
    const text = JSON.stringify(result.profile);
    if (text !== JSON.stringify(profile)) {
      profile = result.profile;
      try {
        localStorage.setItem(cacheKey, text);
      } catch {}
      onChange(profile);
    }
    return result.value;
  }

  // Serialize cookie-changing calls and one delivery at a time across tabs.
  // Never hold this lock during a game, the offline write, or a retry delay.
  let tail = Promise.resolve();
  function exclusive(fn) {
    if (navigator.locks) return navigator.locks.request(cacheKey, fn);
    const task = tail.then(fn);
    tail = task.catch(() => {});
    return task;
  }

  async function post(method, body) {
    if (!online() || !navigator.onLine) throw failure("OFFLINE");
    const response = await fetch("/api/" + method, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ ...body, v: 1 }),
    });
    // A permanently oversized replay must not block all following hands.
    if (
      method === "settle" &&
      response.status === 413 &&
      !response.headers.has("Retry-After")
    )
      throw failure("INVALID_RESULT");
    const data = await response.json();
    if (data?.error === "INVALID_SESSION") authenticated = false;
    if (!response.ok || !data || data.error)
      throw failure(data?.error || "NETWORK");
    return data;
  }

  async function accept(p) {
    const next = profileOf(p);
    await update((state) => {
      for (const row of state.pending) if (!row.owner) row.owner = next.id;
      // A lost response may already be included in the remote XP. Keep the
      // last known base until the exact same claim has been acknowledged.
      const prior = state.pending.find((r) => r.owner === next.id)?.beforeSend;
      state.base = prior ? { ...prior, name: next.name } : next;
    });
    authenticated = true;
  }

  async function ensure() {
    if (!authenticated) await accept((await post("session")).profile);
  }

  async function request(method, body = {}) {
    if (!authenticated) await exclusive(ensure);
    return post(method, body);
  }

  async function identity(method, body) {
    return exclusive(async () => {
      await ensure();
      const data = await post(method, body);
      if (data.profile) await accept(data.profile);
      if (method === "recover") schedule();
      return method === "rename" ? profile : data.code;
    });
  }

  const nextRow = (s) => s.pending.find((r) => r.owner === s.base.id);
  async function deliver() {
    const claim = await update(
      (state, record) => {
        const item = nextRow(state);
        if (!item || !item.owner) return;
        item.beforeSend = state.base;
        return { record, owner: item.owner };
      },
      (s) => nextRow(s)?.id,
    );
    if (!claim) return false;
    let confirmed;
    try {
      confirmed = profileOf((await post("settle", claim)).profile);
      if (confirmed.id !== claim.owner) {
        authenticated = false;
        throw failure("INVALID_SESSION");
      }
    } catch (error) {
      if (error.code === "RATE_LIMIT") {
        // No award was made. Other devices may still earn XP during backoff.
        await update((state) => {
          const row = state.pending.find((r) => r.id === claim.record.id);
          if (row) delete row.beforeSend;
        });
      }
      if (error.code !== "INVALID_RESULT") throw error;
    }
    const id = claim.record.id;
    await update(
      (state, _, write) => {
        if (confirmed && state.base.id === claim.owner) state.base = confirmed;
        state.pending = state.pending.filter((r) => r.id !== id);
        write(null);
      },
      () => id,
    );
    return true;
  }

  function schedule(delay = 0) {
    clearTimeout(timer);
    if (online() && navigator.onLine)
      timer = setTimeout(() => sync(delay > 0), delay);
  }

  function sync(refresh) {
    if (!online() || !navigator.onLine) return Promise.resolve();
    if (active) {
      rerun = true;
      return active;
    }
    clearTimeout(timer);
    active = (async () => {
      await exclusive(async () => {
        if (authenticated && refresh)
          await accept((await post("profile")).profile);
        else await ensure();
      });
      while (await exclusive(deliver)) retry = 0;
      retry = 0;
    })()
      .catch(() => {
        schedule(Math.min(300000, 3000 * 2 ** retry++));
      })
      .finally(() => {
        active = null;
        if (rerun) {
          rerun = false;
          schedule(1);
        }
      });
    return active;
  }

  async function enqueue(record) {
    if (!record) return;
    const owner = profile.id;
    const { id, game, mode, n, place, net, win, hands, multiplier } = record;
    try {
      await update(
        (state, prior, write) => {
          if (prior !== undefined) return;
          state.pending.push({
            owner: owner || state.base.id,
            id,
            game,
            mode,
            n,
            place,
            net,
            win,
            hands,
            multiplier,
          });
          write(record);
        },
        () => id,
      );
      schedule();
    } catch {
      // Storage errors must never abort table actions or the original P4 save.
    }
  }

  const refresh = () => sync(true);
  async function start() {
    window.addEventListener("online", refresh);
    window.addEventListener("storage", (event) => {
      if (event.key === cacheKey) {
        profile = cached();
        onChange(profile);
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refresh();
    });
    await update(() => {}).catch(() => {});
    return refresh();
  }
  return {
    get profile() {
      return profile;
    },
    start,
    online,
    enqueue,
    refresh,
    request,
    rename: (name) => identity("rename", { name }),
    rotate: () => identity("rotate"),
    recover: (code) => identity("recover", { code }),
  };
}

module.exports = { createSync };
