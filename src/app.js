"use strict";
const { table: createTable } = require("./p4/table");
const { openStore, preferences, slotFor } = require("./p4/store");
const { runner } = require("./p4/runner");
const { tutorial } = require("./p4/tutorial");
const { openLearn } = require("./learn");
const { practiceTable, mountCoach } = require("./coach");
const { errorFor } = require("./p4/view");
const { adapt } = require("./project");
const { localMixer } = require("./audio/local");
const { mount } = require("./motion");
const { history: historyPages } = require("./history");
const { content } = require("./panels");
const { state, lobby, table, tool, levels, styles } = require("./view");
const { tileName } = require("./riichi");
const { createLobby } = require("./online/ui");
const { createTableUI } = require("./online/table-ui");
const { createSync } = require("./online/sync");
const { createClient } = require("./online/client");
const { rotate } = require("./online/rotate");
const { offlineRecord } = require("./online/xp");

const main = document.querySelector("main"),
  panel = document.querySelector("dialog");
const paths = {
  mah: "/mahjong",
  poker: "/poker",
  dd: "/landlord",
  settings: "/settings",
  help: "/help",
};
const file = location.protocol === "file:";
const seats = new Map(),
  broken = new Set(),
  audio = localMixer();
const decisions = runner(() => {
  const url = URL.createObjectURL(
    new Blob([WORKER_CODE], { type: "text/javascript" }),
  );
  try {
    return new Worker(url);
  } finally {
    URL.revokeObjectURL(url);
  }
});
let db,
  archive,
  current,
  g,
  stage,
  timer,
  locked = false,
  epoch = 0,
  pending = "",
  format = "cash",
  replacement,
  page = "",
  lesson,
  course,
  coach,
  tip = "",
  warning = "",
  legacy = "",
  detail = "",
  sel = [],
  msg = "",
  log = [],
  hintText = "",
  requestPage = 0;
let tableUI;
const sync = createSync(() => networkLobby.update());
const net = createClient(sync, {
  state(p, animate, restored) {
    if (p.status === "waiting") {
      networkLobby.room(p);
      return;
    }
    networkLobby.close();
    const first = !current?.online;
    if (first) {
      leave();
      state.active = pending = p.config.game;
      current = {
        online: true,
        t: {
          config: { ...p.config, style: "balanced", difficulty: "normal" },
          cancel() {},
          view: () => current.projection,
        },
      };
    }
    const projected = rotate(p.view, animate ? p.events : []);
    const same = current.packet?.revision === p.revision;
    current.packet = p;
    current.projection = projected.view;
    current.members = p.members
      .slice(p.seat)
      .concat(p.members.slice(0, p.seat));
    current.roster = current.members.map((m, i) =>
      m.kind === "bot"
        ? "算法" + (((i + p.seat) % p.config.n) + 1)
        : m.name.replace(/[<>&"']/g, ""),
    );
    if (same) {
      tableUI?.update(p);
      // A reconnect may have lost an in-flight command before it reached
      // the referee. Never replay it, unlock only the authoritative turn.
      if (restored) epoch++;
      if (!locked || restored) {
        decorate(g, current);
        redraw();
      }
      return;
    }
    if (panel.open && ["result", "raisePanel"].includes(page)) {
      panel.close();
      page = "";
    }
    epoch++;
    for (const e of projected.events) e.matchId = p.matchId;
    display(projected.events, p.status === "finished").catch(fault);
    if (p.status === "finished") setTimeout(sync.refresh, 1800);
  },
  away() {
    tableUI?.connection(false);
    if (!tableUI) networkLobby.notice("连接中断，正在重连。");
  },
  end(text) {
    home();
    networkLobby.notice(text);
    sync.refresh();
  },
  error(text) {
    if (current?.online) {
      msg = text;
      redraw();
    } else networkLobby.notice(text);
  },
  hint(p) {
    if (current?.online && g.view.legal) {
      describeHint(p);
      redraw();
    }
  },
  bubble(i, phrase) {
    tableUI?.bubble(i, phrase);
  },
});
const networkLobby = createLobby({
  main,
  sync,
  join: (kind, body) => {
    if (state.sound) audio.unlock();
    return net.join(kind, body);
  },
  command: net.command,
  exit: home,
});
function decorate(g, entry) {
  g.online = true;
  g.noHints = !entry.packet.config.hints;
  g.complete = entry.packet.status === "finished";
  g.players.forEach((row, i) => {
    row.name = entry.roster[i];
    row.member = entry.members[i];
  });
}
function url(key, replace = false) {
  const dest = (file ? "#" : "") + (paths[key] || "/");
  if ((file ? location.hash : location.pathname) !== dest)
    history[replace ? "replaceState" : "pushState"]({}, "", dest);
}
function theme() {
  document.documentElement.dataset.theme =
    state.theme === "auto"
      ? matchMedia("(prefers-color-scheme:dark)").matches
        ? "dark"
        : "light"
      : state.theme;
  document.body.dataset.motion = state.motion;
}
function mix() {
  for (const [setting, bus] of [
    ["effects", "fx"],
    ["voice", "voice"],
    ["music", "music"],
  ])
    audio.set(bus, state.sound ? state[setting] : 0);
}
function prefs(p) {
  Object.assign(state, p, { level: p.difficulty });
  mix();
  theme();
}
function note() {
  main.querySelector(".save-note")?.remove();
  const text = warning || (!current && legacy);
  if (!text) return;
  const n = document.createElement("aside");
  n.className = "save-note";
  n.setAttribute("role", "status");
  n.textContent = text;
  main.append(n);
}
function savePrefs() {
  if (db)
    return db.writeSettings({ ...state, difficulty: state.level }).catch(() => {
      warning = "本次设置未能写入，请检查浏览器存储。";
      note();
    });
}
function activeSlot(id = pending, mode = format) {
  return slotFor({ game: id, mode });
}
function refreshCards() {
  state.games = {};
  for (const { t } of seats.values()) state.games[t.config.game] = true;
}
function paintHome() {
  refreshCards();
  main.innerHTML = lobby();
  networkLobby.paint();
  note();
}
function lock(value) {
  locked = value;
  const bar = main.querySelector(".bottom");
  if (!bar) return;
  bar.setAttribute("aria-busy", String(value));
  if (value) for (const b of bar.querySelectorAll("button")) b.disabled = true;
}
function pause() {
  clearTimeout(timer);
  current?.t.cancel();
  decisions.cancel();
  epoch++;
}
function leave() {
  pause();
  tableUI?.destroy();
  tableUI = null;
  if (current?.online) {
    net.exit();
    sync.refresh();
    if (current.packet?.status === "finished") setTimeout(sync.refresh, 2500);
  }
  course?.destroy();
  course = coach = null;
  requestPage++;
  if (stage) stage.destroy();
  else audio.stop();
  stage = null;
  current = g = null;
  state.active = "";
  sel = [];
  msg = hintText = "";
  log = [];
  locked = false;
  panel.close();
  page = "";
}
function home() {
  if (!current?.online) net.exit();
  networkLobby.close();
  leave();
  url("");
  paintHome();
}
function study(game, completedRole) {
  leave();
  url("help", true);
  if (state.sound && navigator.userActivation?.isActive) audio.unlock();
  course = openLearn({
    game,
    main,
    audio,
    motion: state.motion,
    completedRole,
    exit: home,
    practice(role) {
      const entry = practiceTable(game, role);
      if (!entry.restored) persist(entry);
      enter(entry, !entry.restored).catch(fault);
    },
  });
}
function fault(e) {
  console.error(e);
  pause();
  lock(false);
  detail = "此操作未能完成。请返回大厅重进牌桌，已写入的存档仍会保留。";
  show("notice");
}
function schedule() {
  clearTimeout(timer);
  if (
    !current ||
    current.online ||
    locked ||
    panel.open ||
    document.hidden ||
    g.done ||
    g.turn === 0
  )
    return;
  const ticket = epoch;
  timer = setTimeout(() => {
    if (ticket === epoch && !panel.open && !document.hidden && !locked)
      act(null).catch(fault);
  }, state.speed);
}
function controls() {
  const v = table(g.game, g, sel, msg);
  const bar = main.querySelector(".bottom");
  bar.querySelector(".prompt").innerHTML = v.status;
  if (hintText) {
    const extra = bar.querySelector(".prompt span");
    extra.textContent = hintText;
    extra.title = hintText;
  }
  bar.querySelector(".actions").innerHTML = v.controls;
  if (g.noHints) bar.querySelector('[data-cmd="hint"]')?.remove();
  coach?.(g, sel);
  lock(false);
  schedule();
}
function redraw() {
  if (!current) return;
  stage.present(g, sel, []).catch(fault);
  controls();
}
function persist(entry, prior) {
  if (entry.role) {
    if (!entry.save()) {
      warning = "无法保存练习进度，本局仍可继续。";
      note();
    }
    return;
  }
  if (entry.t.cursor.seat === -1) sync.enqueue(offlineRecord(entry.t));
  if (!db) return;
  const options = prior ? { replace: true, prior: prior.t } : {};
  // Start the durable write at acceptance. Leaving during an animation must
  // not resurrect a previous action. The next command waits for both paths.
  entry.saved = db.save(entry.t, options).catch(() => {
    warning =
      "未能保存最新进度，请检查存储空间或其他窗口。本页可继续，原档保留。";
    note();
  });
}
async function display(facts = [], settle = false) {
  const ticket = epoch,
    entry = current;
  if (facts.some((f) => f.kind === "deal")) log = [];
  if (facts.length)
    log = [
      ...archive.describe(facts, state.active, entry.roster).reverse(),
      ...log,
    ].slice(0, 240);
  g = adapt(entry.t.view(), entry.t.config, facts, log);
  if (entry.online) decorate(g, entry);
  if (entry.role) g.practice = entry.role;
  sel = [];
  msg = hintText = "";
  if (!stage) {
    main.innerHTML = table(g.game, g, sel, "").shell;
    if (entry.role) coach = mountCoach(main, entry);
    stage = mount(main.querySelector(".arena"), g.game, audio, state.motion);
    if (entry.online) tableUI = createTableUI(main, net.command);
    note();
  }
  if (entry.online) tableUI.update(entry.packet);
  lock(true);
  main.querySelector(".prompt").textContent = facts.some(
    (f) => f.kind === "deal",
  )
    ? "正在发牌"
    : "";
  await Promise.all([stage.present(g, sel, facts), entry.saved]);
  if (ticket !== epoch || entry !== current) return;
  controls();
  if (settle && g.done && !panel.open) show("result");
}
function enter(entry, fresh = false) {
  leave();
  current = entry;
  const { t } = entry,
    c = t.config;
  if (state.sound && navigator.userActivation?.isActive) audio.unlock();
  state.active = pending = c.game;
  if (!entry.role && c.game === "poker") {
    format = state.pokerMode = c.mode;
    savePrefs();
  }
  if (!entry.role) url(c.game);
  if (!fresh) {
    const replay = t.replay();
    for (let j = replay.length - 1; j >= 0 && log.length < 240; j--)
      log.push(...archive.describe(replay.at(j).events, c.game).reverse());
  }
  return display(fresh ? t.events() : [], true);
}
function start(config) {
  const key = slotFor(config);
  if (broken.has(key)) return show("broken");
  const prior = seats.get(key),
    entry = { t: createTable(config) };
  seats.set(key, entry);
  persist(entry, prior);
  return enter(entry, true);
}
function selectGame(id) {
  pending = id;
  format = state.pokerMode;
  let entry = seats.get(activeSlot());
  if (!entry && id === "poker")
    entry = seats.get("poker/" + (format === "cash" ? "tournament" : "cash"));
  if (entry) return enter(entry);
  url(id);
  show("setup");
}
function navigate() {
  if (!current?.online && document.querySelector(".round-lobby[open]")) {
    net.exit();
    networkLobby.close();
  }
  const route = file
    ? location.hash.slice(1)
    : location.pathname.replace(/\/$/, "");
  const key = Object.keys(paths).find((k) => paths[k] === route);
  leave();
  paintHome();
  if (key === "settings" || key === "help") return show(key);
  if (key) return selectGame(key);
}
function put({ title, body, page: which }) {
  const keep = panel.open && page === which,
    scroll = keep ? panel.scrollTop : 0;
  const previous =
    keep && panel.contains(document.activeElement)
      ? document.activeElement
      : null;
  page = panel.dataset.page = which;
  panel.innerHTML =
    "<header><strong>" +
    title +
    "</strong>" +
    tool("close", "close", "关闭") +
    "</header>" +
    body;
  if (!panel.open) panel.showModal();
  if (previous) {
    const { cmd, arg } = previous.dataset;
    const target = cmd
      ? [...panel.querySelectorAll("button")].find(
          (b) => b.dataset.cmd === cmd && b.dataset.arg === arg,
        )
      : previous.matches('input[type="range"]') &&
        panel.querySelector('input[type="range"]');
    if (target) target.focus({ preventScroll: true });
  }
  panel.scrollTop = scroll;
}
function interrupt() {
  pause();
  requestPage++;
  if (locked && stage) {
    stage.cancel();
    lock(false);
  }
}
function show(which) {
  interrupt();
  const saved = seats.get(activeSlot())?.t.config;
  const resumable = saved
    ? "已存 · " + levels[saved.difficulty] + " · " + styles[saved.style]
    : "";
  put(
    content(which, {
      g,
      pending,
      format,
      resumable,
      lesson,
      tip,
      warning,
      legacy,
      log,
      detail,
    }),
  );
}
async function records(cmd, arg) {
  interrupt();
  const token = requestPage;
  const t = current?.t;
  try {
    const data = await archive.open(
      cmd,
      arg,
      t ? (personal) => t.replay(personal) : null,
    );
    if (token === requestPage) put(data);
  } catch {
    if (token === requestPage) {
      detail = "这份记录无法读取，原数据已保留。";
      show("notice");
    }
  }
}
async function dismiss() {
  requestPage++;
  lesson?.exit();
  lesson = null;
  page = "";
  panel.close();
  if (!current?.online) url(current?.role ? "help" : state.active, true);
  if (!current) {
    audio.stop();
    return paintHome();
  }
  const ticket = epoch;
  lock(true);
  await current.saved;
  if (ticket !== epoch) return;
  redraw();
}
function describeHint({ action, reason }) {
  const { type, arg } = action;
  hintText = reason?.slice(0, 150) || "";
  if (type === "play") sel = arg;
  else if (["discard", "riichi"].includes(type)) sel = [arg];
  else sel = [];
  const names = {
    call: g.view.legal.check ? "过牌" : "跟注",
    fold: "弃牌",
    raise: "加注至 " + arg,
    play: "已选建议牌",
    pass: "Pass",
    discard: "已选建议舍牌",
    riichi: "立直",
    tsumo: "自摸",
    abort: "九种九牌",
    ankan: "暗杠",
    kakan: "加杠",
  };
  msg =
    (type === "play" || type === "discard" ? "" : "建议") +
    (names[type] || "查看可用动作");
  if (["ankan", "kakan"].includes(type)) msg += " " + tileName(arg);
  if (reason === "计算中断，采用合法保底动作") msg = "计算中断 · 已选合法动作";
}
async function act(action) {
  if (locked || !current || document.hidden) return;
  const ticket = epoch,
    entry = current,
    { t } = entry;
  const hint = action?.type === "hint";
  if (hint && (g.done || g.turn !== 0)) return;
  if (action && !hint && action.type !== "next") {
    const error = errorFor(g.view, action);
    if (error) {
      msg = error;
      return redraw();
    }
  }
  lock(true);
  clearTimeout(timer);
  if (entry.online) {
    if (!net.command(hint ? "hint" : "act", hint ? {} : { action })) {
      msg = "请等待重新连接";
      redraw();
    } else if (hint) lock(false);
    return;
  }
  const result =
    !action || hint
      ? await t.decide(decisions.request, { hint })
      : t.submit(t.command(action));
  if (ticket !== epoch || current !== entry) return;
  // Cancellation while hidden releases only the pending decision. Playback
  // and storage keep their own lock until the accepted revision has settled.
  if (!result) return redraw();
  if (hint) {
    describeHint(result);
    return redraw();
  }
  if (result.duplicate) return redraw();
  persist(entry);
  return display(result.events, true);
}
function updateSetting(cmd, arg) {
  if (cmd === "level") state.level = arg;
  else if (cmd === "assist" || cmd === "sound") state[cmd] = !state[cmd];
  else state[cmd] = arg;
  theme();
  mix();
  savePrefs();
  if (cmd === "motion") stage?.setSpeed(arg);
  if (!current) paintHome();
  if (panel.open) show(page);
}
async function click(b) {
  if (!b || b.disabled || !b.isConnected || panel.open !== panel.contains(b))
    return;
  let { cmd, arg } = b.dataset;
  if (/^\d+$/.test(arg)) arg = Number(arg);
  if (locked && !panel.open && !b.closest("header")) return;
  if (
    state.sound &&
    (current || ["start", "replaceYes", "enter", "continue"].includes(cmd))
  )
    audio.unlock();
  if (cmd === "close" || cmd === "exit") return dismiss();
  if (
    ["level", "style", "speed", "theme", "motion", "assist", "sound"].includes(
      cmd,
    )
  ) {
    updateSetting(cmd, arg);
    if (current && state.sound) audio.unlock();
    return;
  }
  if (
    current?.online &&
    [
      "next",
      "reset",
      "start",
      "history",
      "records",
      "learn",
      "continue",
      "replaceYes",
    ].includes(cmd)
  )
    return;
  if (current?.role) {
    if (cmd === "home") return study(g.game);
    if (cmd === "finishPractice" && g.done) {
      const role = current.role;
      current.finish();
      return study(g.game, role);
    }
    if (
      ["reset", "start", "continue", "replaceYes", "next", "learn"].includes(
        cmd,
      )
    )
      return;
  }
  if (cmd === "home") return home();
  if (cmd === "learn") return study(arg);
  if (cmd === "enter") return selectGame(arg);
  if (cmd === "format") {
    format = arg;
    return show("setup");
  }
  if (cmd === "reset") {
    if (current) {
      pending = g.game;
      if (g.game === "poker" && page !== "replace") format = g.mode;
    }
    return show("setup");
  }
  if (cmd === "continue") return enter(seats.get(activeSlot()));
  if (cmd === "start") {
    const mode =
      pending === "mah"
        ? arg === 4
          ? "east"
          : "south"
        : pending === "dd"
          ? arg
            ? "rob"
            : "bid"
          : format;
    replacement = {
      game: pending,
      mode,
      n: pending === "poker" ? arg : undefined,
      difficulty: state.level,
      style: state.style,
    };
    if (seats.has(activeSlot())) return show("replace");
    return start(replacement);
  }
  if (cmd === "replaceYes") return start(replacement);
  if (cmd === "backup") {
    const slot = activeSlot();
    b.disabled = true;
    await db.backupBroken(slot);
    broken.delete(slot);
    if (!broken.size && warning === "有存档无法安全恢复，原记录已保留。")
      warning = "";
    return show("setup");
  }
  if (cmd === "migrate") {
    try {
      const result = await db.migrate(sessionStorage);
      detail =
        result === "settings-only"
          ? "已导入旧版设置，旧对局保留在原处。"
          : "已有新版设置，未覆盖。旧版记录已保留。";
      prefs(await db.readSettings());
    } catch {
      detail = "旧版设置无法导入，原数据已保留。";
    }
    return show("notice");
  }
  if (cmd === "tutorial") {
    lesson = tutorial(arg);
    tip = "";
    return show("tutorial");
  }
  if (["answer", "skip", "tip", "repeat"].includes(cmd)) {
    tip = "";
    if (cmd === "tip") tip = lesson.hint();
    else lesson[cmd](arg);
    return show("tutorial");
  }
  if (cmd === "guide" || cmd === "rules") {
    pending = arg || g.game;
    return show("rules");
  }
  if (["records", "history", "frame", "perspective", "stats"].includes(cmd))
    return records(cmd, arg);
  if (
    ["rivers", "help", "settings", "result", "log", "raisePanel"].includes(cmd)
  ) {
    if (!current && ["help", "settings"].includes(cmd)) url(cmd);
    return show(cmd);
  }
  if (cmd === "max") {
    const i = panel.querySelector("input");
    i.value = i.max;
    i.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (cmd === "confirm") {
    cmd = "raise";
    arg = panel.querySelector("input").valueAsNumber;
  }
  panel.close();
  if (cmd === "next" && current.t.finished) return start(current.t.config);
  if (cmd === "clear" || cmd === "choose") {
    if (cmd === "clear") sel = [];
    else if (g.view.legal)
      sel = sel.includes(arg)
        ? sel.filter((x) => x !== arg)
        : g.game === "mah"
          ? [arg]
          : [...sel, arg];
    msg = hintText = "";
    return redraw();
  }
  if (cmd === "play") arg = sel;
  if (cmd === "discard" || cmd === "riichi") arg = sel[0];
  return act({ type: cmd, arg });
}
panel.addEventListener("input", ({ target: i }) => {
  if (i.dataset.volume) {
    state[i.dataset.volume] = i.valueAsNumber / 100;
    i.nextElementSibling.textContent = i.value + "%";
    mix();
    savePrefs();
    if (state.sound && current) audio.unlock();
  } else if (page === "raisePanel") {
    const [num, range] = panel.querySelectorAll("input");
    if (i === range) num.value = i.value;
    else range.value = i.value;
    panel.querySelector("[data-cmd=confirm]").disabled =
      !num.value || !num.validity.valid;
  }
});
panel.addEventListener("change", ({ target }) => {
  if (page === "replay" && target.type === "range")
    records("frame", target.valueAsNumber);
});
document.addEventListener("click", (e) =>
  click(e.target.closest("button")).catch(fault),
);
panel.addEventListener("cancel", (e) => {
  e.preventDefault();
  dismiss().catch(fault);
});
let resizing;
window.addEventListener("resize", () => {
  clearTimeout(resizing);
  resizing = setTimeout(() => stage?.present(g, sel, []).catch(fault), 100);
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearTimeout(timer);
    current?.t.cancel();
    decisions.cancel();
    if (stage) stage.pause();
    else audio.pause();
  } else {
    if (stage) stage.resume();
    else audio.resume();
    schedule();
  }
});
matchMedia("(prefers-color-scheme:dark)").addEventListener("change", theme);
async function boot() {
  prefs(preferences());
  try {
    if (sessionStorage.getItem("xianju.local.v1"))
      legacy = "旧版对局缺少可验证的牌序，已保留原记录，无法续入。";
  } catch {}
  try {
    db = await openStore();
    try {
      prefs(await db.readSettings());
    } catch {
      warning = "旧设置不可读取，暂用默认值。";
    }
    for (const key of ["mah", "dd", "poker/cash", "poker/tournament"]) {
      try {
        const item = await db.load(key);
        if (item) {
          seats.set(key, { t: item.table });
          if (item.recovered) warning = "最新存档异常，已恢复上一个可读版本。";
        }
      } catch {
        broken.add(key);
      }
    }
    if (broken.size) warning = "有存档无法安全恢复，原记录已保留。";
  } catch {
    warning = "浏览器存储不可用，本次仅在内存中游玩。";
  }
  audio.primeEffects();
  archive = historyPages(db);
  window.addEventListener("popstate", () =>
    Promise.resolve(navigate()).catch(fault),
  );
  if (!file && "serviceWorker" in navigator)
    navigator.serviceWorker.register("/sw.js").catch(() => {
      warning = "离线缓存未启用。";
      note();
    });
  const resume =
    !file &&
    location.pathname === "/" &&
    !new URL(location.href).searchParams.has("join");
  sync.start();
  const initial = navigate();
  if (resume) net.resume();
  return initial;
}
boot().catch(fault);
