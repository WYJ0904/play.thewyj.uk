"use strict";
const { restore, checksum } = require("./table");
const { statistics, replay } = require("./records");
const { levels, styles } = require("./decision");
const stores = ["active", "history", "results", "preferences"];
function openDB(factory, name) {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, 1);
    request.onupgradeneeded = () =>
      stores.forEach((s) => request.result.createObjectStore(s));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function transaction(db, names, write, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, write ? "readwrite" : "readonly");
    let value, failed;
    function guard(work) {
      try {
        work();
      } catch (error) {
        failed = error;
        tx.abort();
      }
    }
    function read(request, then) {
      request.onsuccess = () => guard(() => then(request.result));
    }
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(failed ?? tx.error ?? Error("存档事务已回滚"));
    guard(() =>
      fn(
        (key) => tx.objectStore(key),
        read,
        (v) => (value = v),
      ),
    );
  });
}
const slotFor = (c) => (c.game === "poker" ? "poker/" + c.mode : c.game);
function preferences({
  difficulty = "normal",
  style = "balanced",
  motion = "normal",
  theme = "auto",
  speed = 480,
  pokerMode = "cash",
  sound = true,
  music = 0.24,
  voice = 1,
  effects = 1,
  assist = true,
} = {}) {
  if (
    !levels.includes(difficulty) ||
    !styles.includes(style) ||
    !["normal", "fast", "off"].includes(motion) ||
    !["auto", "dark", "light"].includes(theme) ||
    ![120, 480, 920].includes(speed) ||
    !["cash", "tournament"].includes(pokerMode) ||
    typeof sound !== "boolean" ||
    ![music, voice, effects].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 1,
    ) ||
    typeof assist !== "boolean"
  )
    throw Error("设置不合法");
  return {
    difficulty,
    style,
    motion,
    music,
    voice,
    effects,
    assist,
    theme,
    speed,
    pokerMode,
    sound,
  };
}
function pack(value) {
  return { version: 2, value, digest: checksum(value) };
}
function unpack(item) {
  if (item?.version !== 2 || item.digest !== checksum(item.value))
    throw Error("记录版本或校验不符");
  return item.value;
}
async function openStore(name = "xianju.p4", factory = globalThis.indexedDB) {
  const db = await openDB(factory, name);
  db.onversionchange = () => db.close();
  const get = (s, k) =>
    transaction(db, [s], false, (store, read, end) =>
      read(store(s).get(k), end),
    );
  // Binding the observed generation to a table prevents stale tabs overwriting later play.
  const bindings = new WeakMap();
  const unreadable = new Map(),
    observed = new Map();
  async function load(slot) {
    const pair = await get("active", slot);
    unreadable.delete(slot);
    observed.delete(slot);
    if (!pair) return null;
    let last;
    for (const which of ["current", "previous"]) {
      const cp = pair[which];
      if (!cp) continue;
      try {
        const t = restore(cp);
        if (slotFor(t.config) !== slot) throw Error("模式不符");
        observed.set(slot, pair.token);
        bindings.set(t, { token: pair.token, count: t.archiveCount, cp });
        return {
          table: t,
          recovered: which === "previous",
          revision: cp.revision,
        };
      } catch (e) {
        last = e;
      }
    }
    unreadable.set(slot, pair.token);
    throw last ?? Error("存档不可读，已保留原数据");
  }
  // Explicit recovery only. Move both generations intact in a single transaction.
  async function backupBroken(slot) {
    if (
      !unreadable.has(slot) ||
      !["mah", "dd", "poker/cash", "poker/tournament"].includes(slot)
    )
      throw Error("请先读取并确认存档损坏");
    const token = unreadable.get(slot),
      key = "backup/" + slot + "/" + crypto.randomUUID();
    await transaction(db, ["active"], true, (store, read) => {
      const active = store("active");
      read(active.get(slot), (pair) => {
        if (!pair || pair.token !== token)
          throw Error("存档已变化，请重新读取");
        active.add(pair, key);
        active.delete(slot);
      });
    });
    unreadable.delete(slot);
    return key;
  }
  async function save(t, { replace = false, prior } = {}) {
    const cp = t.checkpoint();
    if (cp.revision > 50000 || JSON.stringify(cp).length > 8000000)
      throw Error("存档超出恢复上限，保留上次可读版本");
    const slot = slotFor(cp.config),
      binding = bindings.get(t);
    const against = prior ? bindings.get(prior)?.token : observed.get(slot);
    const updates = t.archives(binding?.count ?? 0);
    const token = crypto.randomUUID();
    await transaction(
      db,
      ["active", "history", "results"],
      true,
      (store, read) => {
        const active = store("active"),
          history = store("history");
        read(active.get(slot), (pair) => {
          const conflict = replace
            ? against !== pair?.token || ((pair || prior) && !against)
            : !!pair;
          if (binding ? pair?.token !== binding.token : conflict)
            throw Error("已有存档或其他窗口已更新，请先恢复");
          // A settlement is a commit boundary. Never roll back behind published statistics.
          const previous =
            updates.length || !binding ? structuredClone(cp) : binding.cp;
          active.put({ token, current: cp, previous }, slot);
          for (const item of updates) {
            const row = pack(item);
            read(history.get(item.key), (old) => {
              if (old) {
                if (checksum(unpack(old)) !== row.digest)
                  throw Error("相同结算键的内容不一致");
              } else {
                history.add(row, item.key);
                for (const r of item.rows)
                  store("results").add(
                    pack({ ...r, savedAt: Date.now() }),
                    r.key,
                  );
              }
            });
          }
        });
      },
    );
    observed.set(slot, token);
    bindings.set(t, {
      token,
      count: (binding?.count ?? 0) + updates.length,
      cp,
    });
    return { slot, revision: cp.revision };
  }
  const writeSettings = (p) =>
    transaction(db, ["preferences"], true, (store) =>
      store("preferences").put(pack(preferences(p)), "local"),
    );
  async function readSettings() {
    const item = await get("preferences", "local");
    return item ? preferences(unpack(item)) : preferences();
  }
  // v1 has no reproducible seed or action journal. Never delete it or count it as a new result.
  async function migrate(storage) {
    const text = storage.getItem("xianju.local.v1");
    if (!text) return "empty";
    if (text.length > 8000000) throw Error("旧档过大，已保留");
    const old = JSON.parse(text);
    if (
      !old ||
      !levels.includes(old.level) ||
      typeof old.sound !== "boolean" ||
      !old.games ||
      typeof old.games !== "object"
    )
      throw Error("旧档格式错误，已保留");
    const p = preferences({
      difficulty: old.level,
      sound: old.sound,
      theme: old.theme,
      speed: old.speed,
      motion: old.motion,
      assist: old.assist,
    });
    return transaction(db, ["preferences"], true, (store, read, end) => {
      const s = store("preferences");
      read(s.get("local"), (item) => {
        if (item) return end("exists");
        s.add(pack(p), "local");
        end("settings-only");
      });
    });
  }
  async function records() {
    return transaction(db, ["results"], false, (store, read, end) =>
      read(store("results").getAll(), (all) => end(all.map(unpack))),
    );
  }
  // Keys include spectator hands that deliberately have no result row.
  // Keep potentially large (and personal) replay frames out of the index.
  function catalog() {
    return transaction(
      db,
      ["history", "results"],
      false,
      (store, read, end) => {
        read(store("history").getAllKeys(), (keys) =>
          read(store("results").getAll(), (rows) =>
            end({ keys, rows: rows.map(unpack) }),
          ),
        );
      },
    );
  }
  return {
    backupBroken,
    catalog,
    save,
    load,
    migrate,
    writeSettings,
    readSettings,
    records,
    stats: async (filter) => statistics(await records(), filter),
    replay: async (key, personal = false) =>
      replay(unpack(await get("history", key)).frames, personal),
    clear: () =>
      transaction(db, stores, true, (store) =>
        stores.forEach((s) => store(s).clear()),
      ),
    close: () => db.close(),
  };
}
module.exports = { openStore, slotFor, preferences };
