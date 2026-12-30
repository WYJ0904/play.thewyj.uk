"use strict";

const phrases = [
  "就这？",
  "这牌你也敢出？",
  "我还没开始认真呢。",
  "给你机会，你不中用啊。",
  "要不再练练？",
  "别急，好戏还在后面。",
  "这一手，我收下了。",
  "打得不错，下次别这么打了。",
];
const muteKey = "round.phrases.muted";
const modes = {
  east: "东风战",
  south: "半庄战",
  bid: "叫分",
  rob: "抢地主",
  cash: "休闲桌",
  tournament: "淘汰赛",
};
const ranks = { easy: "简单", normal: "普通", hard: "困难" };

function svg(d) {
  return (
    '<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="' +
    d +
    '"/></svg>'
  );
}
const person = svg("M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0");
const computer = svg("M3 4h18v13H3zM12 17v4M8 21h8");
const chat = svg("M3 4h18v13H10l-5 4v-4H3zM8 10.5h.2M12 10.5h.2M16 10.5h.2");

// Render inside P2's existing score label, so placement follows the seat even
// through reflow. Protocol names are text, never markup.
function identity({ member, name }) {
  if (!member) return name;
  const human = member.kind === "human";
  const label = human ? "真人" : "算法";
  const away = human && !member.connected;
  const detail = human
    ? "Lv." + Number(member.level)
    : ranks[member.difficulty];
  const plain = name.replace(
    /[<>&"']/g,
    (c) => "＜＞＆＂＇"["<>&\"'".indexOf(c)],
  );
  return (
    '<bdi class="live-seat' +
    (away ? " away" : "") +
    '" aria-label="' +
    label +
    (away ? " · 断线" : "") +
    " " +
    plain +
    " " +
    detail +
    '">' +
    (human ? person : computer) +
    "<bdi>" +
    plain +
    "</bdi><small>" +
    detail +
    "</small></bdi>"
  );
}

function createTableUI(main, command) {
  const table = main.querySelector(".table");
  const header = table.querySelector("header");
  const subtitle = header.querySelector("span");
  const clock = document.createElement("time");
  const trigger = document.createElement("button");
  const menu = document.createElement("div");
  const message = document.createElement("div");
  let current, deadline, timer, fade, cooldown;
  let connected = true,
    muted = false;
  try {
    muted = localStorage.getItem(muteKey) === "1";
  } catch {}
  table.classList.add("round-live");
  clock.className = "round-clock";
  clock.setAttribute("role", "timer");
  trigger.className = "tool round-chat";
  trigger.setAttribute("aria-label", "快捷短语");
  trigger.title = "快捷短语";
  trigger.innerHTML = chat;
  subtitle.after(clock, trigger);
  menu.className = "round-phrases";
  menu.popover = "auto";
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "快捷短语");
  menu.innerHTML =
    phrases
      .map((text, i) => '<button data-phrase="' + i + '">' + text + "</button>")
      .join("") + '<label><input type="checkbox">显示桌上短语</label>';
  trigger.popoverTargetElement = menu;
  trigger.after(menu);
  const toggle = menu.querySelector("input");
  toggle.checked = !muted;
  message.className = "round-bubble";
  message.setAttribute("role", "status");
  message.hidden = true;
  header.querySelector("strong").after(message);

  function clearBubble() {
    clearTimeout(fade);
    message.hidden = true;
    message.replaceChildren();
  }
  trigger.onclick = (event) => event.stopPropagation();
  menu.onclick = (event) => {
    event.stopPropagation();
    const button = event.target.closest("[data-phrase]");
    if (!button || cooldown || !connected || current?.status !== "playing")
      return;
    menu.hidePopover();
    for (const b of menu.querySelectorAll("button")) b.disabled = true;
    cooldown = setTimeout(() => {
      cooldown = null;
      for (const b of menu.querySelectorAll("button")) b.disabled = false;
    }, 3000);
    command("phrase", { phrase: Number(button.dataset.phrase) });
  };
  toggle.onchange = () => {
    muted = !toggle.checked;
    if (muted) clearBubble();
    try {
      localStorage.setItem(muteKey, muted ? "1" : "0");
    } catch {}
  };
  function bubble(seat, phrase) {
    const sender = current?.members[seat];
    if (
      muted ||
      sender?.kind !== "human" ||
      !Number.isInteger(phrase) ||
      !phrases[phrase]
    )
      return;
    clearBubble();
    const name = document.createElement("bdi");
    name.textContent = sender.name;
    message.append(name, phrases[phrase]);
    message.hidden = false;
    fade = setTimeout(clearBubble, 3000);
  }

  // This is a display clock. Only the server can take a timed-out action.
  function tick() {
    clearTimeout(timer);
    const remaining = deadline - performance.now();
    const seconds = Math.max(0, Math.ceil(remaining / 1000));
    clock.hidden = connected && !deadline;
    clock.classList.toggle("urgent", !connected || seconds <= 5);
    clock.textContent = connected ? seconds + "s" : "重连中";
    if (connected && seconds)
      timer = setTimeout(tick, remaining - (seconds - 1) * 1000 + 1);
  }
  function connection(value) {
    connected = value;
    trigger.disabled = !value || current?.status !== "playing";
    if (trigger.disabled) menu.hidePopover?.();
    tick();
  }
  function update(packet) {
    current = packet;
    subtitle.textContent =
      (packet.kind === "friend" ? "好友房" : "公共匹配") +
      " · " +
      modes[packet.config.mode];
    deadline =
      packet.status === "playing" &&
      packet.deadline &&
      !packet.view.done &&
      packet.members[packet.view.turn]?.kind === "human" &&
      packet.config.timed
        ? performance.now() + Math.max(0, packet.deadline - packet.now)
        : 0;
    connection(true);
  }
  function destroy() {
    clearTimeout(timer);
    clearTimeout(cooldown);
    clearBubble();
    table.classList.remove("round-live");
    for (const el of [trigger, menu, message, clock]) el.remove();
  }
  return { update, bubble, connection, destroy };
}
module.exports = { createTableUI, identity };
