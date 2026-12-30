"use strict";
const qr = require("qrcode-generator");
const { levels, styles, modes, tool } = require("../view");
const { levelFor } = require("./xp");
const { assistInfo } = require("../tooltip");

const games = Object.fromEntries(
  Object.entries(modes).map(([key, g]) => [key, g.name]),
);
const formats = {
  mah: { east: "东风战", south: "半庄战" },
  poker: { cash: "休闲桌 · 10 手", tournament: "淘汰锦标赛" },
  dd: { bid: "经典叫分", rob: "抢地主" },
};
const sizes = { mah: [4], poker: [2, 3, 4, 5, 6], dd: [3] };
const role = (bot = false) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${
    bot
      ? "M3 4h18v13H3zM12 17v4M8 21h8"
      : "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0"
  }"/></svg>`;
const button = (key, label, primary = false, disabled = false) =>
  `<button type="button" data-online="${key}" ${primary ? 'class="primary"' : ""} ${disabled ? "disabled" : ""}>${label}</button>`;
const options = (items, value) =>
  Object.entries(items)
    .map(
      ([key, text]) =>
        `<option value="${key}" ${key === value ? "selected" : ""}>${text}</option>`,
    )
    .join("");
const select = (name, label, items, value) =>
  `<select name="${name}" aria-label="${label}">${options(items, value)}</select>`;
// Reuse the keyboard, pointer and touch listeners in tooltip.js. Each dialog
// keeps its first .segment on the right, the tooltip's placement boundary.
function info(label, text) {
  return assistInfo("round-info", label, text);
}

function createLobby({ main, sync, join, command, exit }) {
  const panel = document.createElement("dialog");
  panel.className = "round-lobby";
  panel.setAttribute("aria-labelledby", "round-title");
  const find = (q) => panel.querySelector(q);
  const field = (name) => find(`[name="${name}"]`);
  let packet,
    countdown,
    hideCode,
    toast,
    joining = false,
    inviteChecked = false;
  const narrow = matchMedia("(max-width: 600px)");
  function positionProfile() {
    const profile = main.querySelector("[data-online=profile]");
    if (!profile) return;
    if (narrow.matches) main.querySelector(".lobby .level").before(profile);
    else main.querySelector(".lobby .brand").after(profile);
  }
  narrow.addEventListener("change", positionProfile);
  function update() {
    const { name, xp } = sync.profile;
    const { level, progress, required } = levelFor(xp);
    const profile = main.querySelector("[data-online=profile]");
    if (profile) {
      profile.querySelector(".round-name").textContent = name || "游客";
      profile.querySelector("b").textContent = `${level} 级`;
      profile.querySelector(".round-xp").textContent =
        `${progress}/${required} XP`;
      profile.setAttribute(
        "aria-label",
        `游客资料，${name || "游客"}，${level} 级，经验 ${progress}/${required}`,
      );
    }
    if (find("progress")) {
      find("progress").max = required;
      find("progress").value = progress;
      find(".round-progress").textContent =
        `${level} 级　${progress} / ${required} XP`;
      const input = field("name");
      if (input && input.value === input.defaultValue) {
        input.defaultValue = input.value = name || "";
      }
    }
  }
  function paint() {
    const lead = main.querySelector(".lobby .lead");
    if (!lead || lead.querySelector(".round-tabs")) return;
    lead.insertAdjacentHTML(
      "afterbegin",
      `<nav aria-label="对局方式" class="segment round-tabs">
        <button data-online="solo" class="on" aria-current="true">单机对局</button>
        ${button("friend", "好友房")}${button("public", "公共匹配")}
      </nav>
      <button class="round-user" data-online="profile">${role()}<span class="round-name"></span><b></b><span class="round-xp"></span></button>`,
    );
    positionProfile();
    update();
    if (!inviteChecked) {
      inviteChecked = true;
      const url = new URL(location.href);
      const code = url.searchParams.get("join");
      if (code === null || url.pathname !== "/") return;
      url.searchParams.delete("join");
      history.replaceState(history.state, "", url);
      setup("friend", code);
    }
  }
  function close() {
    clearInterval(countdown);
    clearTimeout(hideCode);
    packet = null;
    joining = false;
    panel.close();
    panel.replaceChildren();
    panel.remove();
  }
  function notice(text) {
    if (panel.open) {
      const output = find("[role=alert]");
      output.textContent = text;
      if (text) output.scrollIntoView({ block: "nearest" });
      return;
    }
    toast?.remove();
    if (!text) return;
    const el = (toast = document.createElement("aside"));
    el.setAttribute("role", "status");
    el.className = "save-note";
    el.textContent = text;
    document.body.append(el);
    setTimeout(() => el.remove(), 4300);
  }
  function show(title, body) {
    const focus =
      panel.contains(document.activeElement) &&
      document.activeElement.dataset.online;
    const scroll = panel.open ? panel.scrollTop : 0;
    panel.innerHTML = `<header><strong id="round-title"></strong>${packet ? "" : tool("close", "close", "关闭")}</header>${body}<p role="alert"></p>`;
    find("strong").textContent = title;
    if (!panel.open) {
      document.body.append(panel);
      panel.showModal();
    }
    if (focus) find(`[data-online="${focus}"]`)?.focus({ preventScroll: true });
    panel.scrollTop = scroll;
  }
  function profile() {
    const connected = sync.online();
    show(
      "游客资料",
      `
      <div class="round-progress"></div>
      <progress aria-label="当前升级进度"></progress>
      ${
        connected
          ? `
      <div class="round-input">
        <input name="name" aria-label="昵称" placeholder="昵称" autocomplete="off" maxlength="12">
        ${button("rename", "保存昵称", true)}
      </div>
      <div class="line">
        <span>跨设备恢复${info("如何恢复游客身份？", "在另一台设备输入恢复码，沿用此昵称、等级和经验。单机存档仍留在原设备。每次生成或使用后，旧码失效。")}</span>
        <div class="segment">${button("rotate", "生成恢复码")}</div>
      </div>
      <div class="round-secret" role="status" hidden><div><span></span> <strong></strong></div><span>15 分钟内有效，请勿分享</span></div>
      <details><summary>恢复其他游客身份</summary>
        <p>切换后经验不会合并。若要保留当前身份，请先用恢复码在另一台设备登录。</p>
        <div class="round-input">
          <input name="recovery" type="password" aria-label="8 位恢复码" inputmode="numeric" autocomplete="off" placeholder="8 位恢复码" maxlength="8">
          ${button("recover", "恢复身份")}
        </div>
      </details>`
          : "<p>在正式网站打开游戏，即可设置昵称和跨设备恢复身份。</p>"
      }`,
    );
    update();
  }
  function seatControls(n) {
    const rows = find(".round-slots");
    while (rows.childElementCount > n - 1) rows.lastElementChild.remove();
    while (rows.childElementCount < n - 1) {
      const i = rows.childElementCount + 1,
        label = `${i + 1} 号位`;
      rows.insertAdjacentHTML(
        "beforeend",
        `<div class="round-slot">
        <span>${label}</span>
        ${select("kind-" + i, label + "身份", { human: "真人", bot: "算法" }, "human")}
        ${select("difficulty-" + i, label + "难度", levels, "normal")}
        ${select("style-" + i, label + "打法", styles, "balanced")}
      </div>`,
      );
      botOptions(rows.lastElementChild);
    }
  }
  function botOptions(row) {
    const [kind, level, style] = row.querySelectorAll("select");
    level.disabled = style.disabled = kind.value !== "bot";
  }
  function gameOptions() {
    const id = field("game").value;
    field("mode").innerHTML = options(formats[id]);
    field("n").innerHTML = options(
      Object.fromEntries(sizes[id].map((n) => [n, n + " 人"])),
    );
    field("n").disabled = id !== "poker";
    if (find(".round-slots")) {
      seatControls(Number(field("n").value));
      find(".round-time").textContent =
        `行动限时 ${id === "poker" ? 30 : 20} 秒`;
    }
  }
  function setup(kind, code = null) {
    const friend = kind === "friend";
    if (!sync.online())
      return show(
        friend ? "好友房" : "公共匹配",
        '<p>请前往 <a href="https://play.thewyj.uk/" rel="noreferrer" target="_blank">Round 闲局正式站</a> 联机。单机对局可继续离线游玩。</p>',
      );
    show(
      friend ? "好友房" : "公共匹配",
      `
      ${
        friend
          ? `<div class="round-setup"><div><div class="round-input">
        <input name="room" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="邀请码" placeholder="输入 6 位邀请码" maxlength="6">
        ${button("join", "加入房间")}
      </div><h3>创建房间</h3>`
          : ""
      }
      <div class="round-config">
        ${select("game", "游戏", games)}
        ${select("mode", "玩法", {})}
        <div class="segment">${select("n", "人数", {})}</div>
      </div>
      ${
        friend
          ? `
        <div class="round-rules">
          <label><input type="checkbox" name="hints" checked>允许提示</label>
          <label><input type="checkbox" name="timed" checked><span class="round-time"></span></label>
        </div>
        </div><div><div class="round-host">1 号位 · 房主${info("如何设置席位？", "真人席留给好友，也可在开局前补为普通、均衡的算法对手。选择算法席可单独设置难度和打法。")}</div>
        <div class="round-slots"></div></div></div>
        <div class="actions">${button("create", "创建好友房", true)}</div>
      `
          : `<p>等待 25 秒后由算法补位。${info("匹配规则", "按游戏、玩法和人数匹配。启用行动限时，提示固定为普通档。算法难度依据近期多场表现调整。")}</p>
        <div class="actions">${button("match", "开始匹配", true)}</div>`
      }`,
    );
    gameOptions();
    if (code !== null) {
      if (/^[A-Za-z0-9]{6}$/.test(code)) {
        field("room").value = code.toUpperCase();
        find("[data-online=join]").focus();
      } else notice("邀请链接无效，请重新输入邀请码。");
    }
  }
  function config(friend) {
    const game = field("game").value,
      mode = field("mode").value,
      n = Number(field("n").value);
    if (!friend) return { game, mode, n };
    const seats = Array.from({ length: n }, (_, i) =>
      i && field("kind-" + i).value === "bot"
        ? {
            kind: "bot",
            difficulty: field("difficulty-" + i).value,
            style: field("style-" + i).value,
          }
        : { kind: "human" },
    );
    return {
      game,
      mode,
      n,
      seats,
      hints: field("hints").checked,
      timed: field("timed").checked,
    };
  }
  const link = () =>
    location.origin + "/?join=" + encodeURIComponent(packet.room);
  function room(data) {
    joining = false;
    packet = data;
    const {
      members,
      host,
      seat,
      config: { game, mode, n, hints, timed },
    } = data;
    const friend = data.kind === "friend",
      owner = host === seat,
      ready = members[seat]?.ready;
    const vacant = members.includes(null);
    const canStart =
      !vacant &&
      members.every(
        (m, i) => i === host || m.kind === "bot" || (m.ready && m.connected),
      );
    const title = `${games[game]} · ${formats[game][mode]} · ${n} 人`;
    show(
      friend ? "好友房" : "公共匹配",
      `
      <div class="round-wait">
        <div>
          <h3></h3>
          ${
            friend
              ? `<p>${hints ? "允许提示" : "禁用提示"} · ${timed ? (game === "poker" ? 30 : 20) + " 秒限时" : "不限时"}</p>`
              : '<p class="round-remaining"></p>'
          }
          <ol class="round-members"></ol>
        </div>
        ${
          friend
            ? `<div class="round-invite">
          <div role="img" aria-label="好友房邀请二维码"></div>
          <strong aria-label="邀请码"></strong>
          ${button("copy", "复制邀请链接")}
        </div>`
            : ""
        }
      </div>
      <div class="actions">
        ${button("exit", friend ? "退出房间" : "取消匹配")}
        ${
          !friend
            ? ""
            : owner
              ? (vacant ? button("fill", "算法补位") : "") +
                button("start", "开始游戏", true, !canStart)
              : button("ready", ready ? "取消准备" : "准备", !ready)
        }
      </div>`,
    );
    find(".round-wait h3").textContent = title;
    members.forEach((m, i) => {
      const bot = m?.kind === "bot",
        li = document.createElement("li");
      li.innerHTML = `${m ? role(bot) : "<span></span>"}<span></span><span></span>`;
      li.children[1].textContent = !m
        ? "等待加入"
        : bot
          ? "算法"
          : `${m.name} · ${m.level} 级${i === seat ? "（你）" : ""}`;
      li.children[2].textContent = !m
        ? ""
        : bot
          ? `${levels[m.difficulty]} · ${styles[m.style]}`
          : !m.connected
            ? "离线"
            : !friend
              ? "真人"
              : i === host
                ? "房主"
                : m.ready
                  ? "已准备"
                  : "未准备";
      find(".round-members").append(li);
    });
    clearInterval(countdown);
    if (friend) {
      const code = qr(0, "M");
      code.addData(link());
      code.make();
      find(".round-invite [role=img]").innerHTML = code.createSvgTag(4, 16);
      find(".round-invite strong").textContent = data.room;
    } else {
      const end = performance.now() + (data.deadline - data.now);
      function tick() {
        const left = Math.ceil((end - performance.now()) / 1000);
        find(".round-remaining").textContent =
          left > 0 ? `${left} 秒后由算法补位` : "等待开局";
        if (!(left > 0)) clearInterval(countdown);
      }
      countdown = setInterval(tick, 1000);
      tick();
    }
  }
  async function run(key) {
    switch (key) {
      case "rename":
        await sync.rename(field("name").value.trim());
        if (field("name")) {
          field("name").defaultValue = field("name").value = sync.profile.name;
          update();
          find("[data-online=rename]").textContent = "已保存";
        }
        break;
      case "rotate":
      case "recover": {
        const recover = key === "recover";
        const input = field("recovery");
        if (recover && !/^\d{8}$/.test(input.value))
          return notice("请输入 8 位数字恢复码。");
        const code = await (recover
          ? sync.recover(input.value)
          : sync.rotate());
        if (!input.isConnected) return;
        if (recover) {
          input.value = "";
          find("details").open = false;
          field("name").defaultValue = field("name").value = sync.profile.name;
          update();
        }
        const box = find(".round-secret");
        box.hidden = false;
        box.querySelector("div span").textContent = recover
          ? "已恢复，新码"
          : "恢复码";
        box.querySelector("strong").textContent = code;
        clearTimeout(hideCode);
        hideCode = setTimeout(() => {
          box.hidden = true;
          box.querySelector("strong").textContent = "";
        }, 15 * 60000);
        box.scrollIntoView({ block: "nearest" });
        break;
      }
      case "join": {
        const room = field("room").value.trim().toUpperCase();
        if (!/^[A-Z0-9]{6}$/.test(room)) return notice("请输入 6 位邀请码。");
        joining = true;
        return join(key, { room });
      }
      case "match":
      case "create":
        joining = true;
        return join(key, config(key === "create"));
      case "copy": {
        const address = link();
        try {
          await navigator.clipboard.writeText(address);
          if (packet) find("[data-online=copy]").textContent = "已复制";
        } catch {
          const target = find(".round-invite");
          if (!target) return;
          const input =
            target.querySelector("input") || document.createElement("input");
          input.readOnly = true;
          input.setAttribute("aria-label", "邀请链接");
          input.value = address;
          target.append(input);
          input.select();
        }
        break;
      }
      case "exit":
        return exit();
      case "ready":
        return command(key, { ready: !packet.members[packet.seat].ready });
      case "start":
      case "fill":
        return command(key);
    }
  }
  const errors = {
    OFFLINE: "网络已断开，请联网后重试。",
    INVALID_NAME:
      "昵称可用 1–12 个文字、数字或 _ - ·，至少包含一个文字或数字。",
    INVALID_CODE: "恢复码不正确或已过期。",
    RATE_LIMIT: "操作太频繁，请稍后重试。",
    INVALID_SESSION: "此设备的会话已过期，请重新打开网站。",
  };
  main.addEventListener("click", (e) => {
    const key = e.target.closest("[data-online]")?.dataset.online;
    if (!["solo", "profile", "friend", "public"].includes(key)) return;
    e.stopPropagation();
    if (key === "solo") main.querySelector(".poster")?.focus();
    else if (key === "profile") profile();
    else setup(key);
  });
  panel.addEventListener("cancel", (e) => {
    e.preventDefault();
    find(packet ? "[data-online=exit]" : "[data-cmd=close]")?.click();
  });
  panel.addEventListener("input", ({ target }) => {
    if (target.name === "name")
      find("[data-online=rename]").textContent = "保存昵称";
  });
  panel.addEventListener("change", ({ target }) => {
    if (target.name === "game") gameOptions();
    if (target.name === "n" && find(".round-slots"))
      seatControls(Number(target.value));
    if (target.name.startsWith("kind-")) botOptions(target.parentElement);
  });
  panel.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    const cmd = { room: "join", name: "rename", recovery: "recover" }[
      e.target.name
    ];
    if (cmd) find(`[data-online="${cmd}"]`)?.click();
  });
  panel.addEventListener("click", async (e) => {
    e.stopPropagation();
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    const dismiss = b.dataset.cmd === "close";
    if (dismiss && !joining) return close();
    const key = dismiss ? "exit" : b.dataset.online;
    const siblings = [
      ...panel.querySelectorAll("[data-online]:enabled"),
    ].filter((x) =>
      ["create", "join"].includes(key)
        ? ["create", "join"].includes(x.dataset.online)
        : ["rotate", "recover", "rename"].includes(key)
          ? ["rotate", "recover", "rename"].includes(x.dataset.online)
          : x === b,
    );
    siblings.forEach((x) => (x.disabled = true));
    notice("");
    try {
      await run(key);
      if (key === "exit" && b.isConnected) close();
    } catch (e) {
      if (!b.isConnected) return;
      joining = false;
      notice(
        errors[e.code] ||
          (/[\u4e00-\u9fff]/.test(e.message)
            ? e.message
            : "连接失败，请稍后重试。"),
      );
    } finally {
      // The socket may connect after the HTTP reservation was accepted.
      if (!joining) siblings.forEach((x) => (x.disabled = false));
    }
  });
  return { paint, update, room, close, notice };
}
module.exports = { createLobby };
