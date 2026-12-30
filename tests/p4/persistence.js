const { openStore } = require("../../src/p4/store");
const { table } = require("../../src/p4/table");
const { decide } = require("../../src/p4/decision");
const check = (x, msg) => {
  if (!x) throw Error(msg);
};
async function reject(fn, msg) {
  let caught = false;
  try {
    await fn();
  } catch {
    caught = true;
  }
  check(caught, msg);
}
async function move(t) {
  if (t.view().turn === 0) t.submit(t.command(decide(t.view()).action));
  else await t.decide(decide);
}
async function mutate(name, slot, change) {
  const db = await new Promise((resolve) => {
    const q = indexedDB.open(name);
    q.onsuccess = () => resolve(q.result);
  });
  await new Promise((resolve, reject) => {
    const tx = db.transaction(["active"], "readwrite");
    const s = tx.objectStore("active"),
      q = s.get(slot);
    q.onsuccess = () => {
      let value = q.result;
      change(value);
      s.put(value, slot);
    };
    tx.oncomplete = resolve;
    tx.onabort = reject;
  });
  db.close();
}
window.persistence = async () => {
  const name = "p4-test",
    slot = "poker/tournament";
  const db = await openStore(name);
  await db.clear();
  sessionStorage.setItem("xianju.local.v1", "{invalid");
  await reject(() => db.migrate(sessionStorage), "旧档应失败");
  check(sessionStorage.getItem("xianju.local.v1") === "{invalid", "保留旧档");
  const old = JSON.stringify({
    level: "hard",
    sound: false,
    games: { mah: {} },
  });
  sessionStorage.setItem("xianju.local.v1", old);
  check(
    (await db.migrate(sessionStorage)) === "settings-only" &&
      (await db.readSettings()).difficulty === "hard",
    "旧设置",
  );
  check(sessionStorage.getItem("xianju.local.v1") === old, "迁移非破坏性");
  await reject(() => db.writeSettings({ music: 2 }), "音量");
  const t = table({ game: "poker", n: 6, mode: "tournament", seed: 325 });
  await db.save(t);
  const stale = (await db.load(slot)).table;
  await move(t);
  await db.save(t);
  await reject(() => db.save(stale), "跨标签冲突");
  await mutate(name, slot, (x) => x.current.checksum++);
  const backup = await db.load(slot);
  check(backup.recovered && backup.revision === 0, "回退");
  const next = backup.table;
  await move(next);
  await db.save(next);
  check((await db.load(slot)).revision === 1, "回退后续写");
  const orig = IDBObjectStore.prototype.put;
  await move(next);
  try {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("test", "QuotaExceededError");
    };
    await reject(() => db.save(next), "容量故障");
  } finally {
    IDBObjectStore.prototype.put = orig;
  }
  check((await db.load(slot)).revision === 1, "失败写入完整回滚");
  await db.save(next);
  let playing = next,
    events = [],
    checkpoint = 0;
  while (!playing.finished) {
    if (playing.view().done) playing.submit(playing.command({ type: "next" }));
    else await move(playing);
    await db.save(playing);
    if (playing.view().done) {
      const v = playing.view();
      events.push({
        hand: v.round,
        blinds: v.blinds,
        stacks: v.players.map((x) => x.stack),
        out: v.result.out,
        champion: v.champion,
      });
    }
    if (playing.cursor.expectedRevision === 77) {
      playing = (await db.load(slot)).table;
      checkpoint = playing.cursor.expectedRevision;
    }
    check(playing.cursor.expectedRevision < 2000, "赛事未终止");
  }
  await db.save(playing);
  const again = await db.load(slot);
  await db.save(again.table);
  const records = await db.records();
  check((await db.stats({ unit: "match" }))[0].count === 1, "统计键去重");
  await mutate(name, slot, (x) => x.current.checksum++);
  const settled = await db.load(slot);
  check(
    settled.recovered && settled.table.finished,
    "已结算备份不能退回未结算状态",
  );
  await db.save(settled.table);
  check(
    records.filter((r) => r.unit === "match").length === 1 && checkpoint === 77,
    "完赛幂等",
  );
  check(new Set(records.map((r) => r.key)).size === records.length, "重复结算");
  const publicFrames = await db.replay(records[0].key);
  check(!publicFrames.at(0).view.hand, "公开回放");
  check(
    (await db.replay(records[0].key, true)).at(0).view.hand.length === 2,
    "本人回放",
  );
  for (const game of ["dd", "mah", "poker"]) {
    const x = table({ game, seed: 931 });
    await move(x);
    await db.save(x);
    const y = (await db.load(game === "poker" ? "poker/cash" : game)).table;
    check(y.checkpoint().checksum === x.checkpoint().checksum, game + " 恢复");
  }
  check((await db.load(slot)).table.finished, "休闲不能覆盖赛事");
  await mutate(name, slot, (x) => {
    x.current.checksum++;
    x.previous.checksum++;
  });
  await reject(() => db.load(slot), "双份损坏应报错");
  await db.clear();
  check(
    !(await db.load(slot)) &&
      !(await db.records()).length &&
      (await db.readSettings()).difficulty === "normal",
    "清空",
  );
  await reject(() => db.save(playing), "清除后旧标签不能复活");
  await reject(
    () =>
      openStore("fail", {
        open() {
          throw Error("unavailable");
        },
      }),
    "不可用",
  );
  db.close();
  return { seed: 325, checkpoint, events, records: records.length };
};
