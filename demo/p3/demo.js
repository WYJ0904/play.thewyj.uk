"use strict";
const { presenter, domStage } = require("../../src/presentation");
const { mixer } = require("../../src/audio");
const { fixture } = require("./fixtures");
const $ = (s) => document.querySelector(s);
const load = (k) => {
  const data =
    k === "clips"
      ? require("../../src/audio/clips.mp3")
      : require("../../src/audio/lounge.mp3");
  return Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer;
};
const audio = mixer({ load });
function paint(el, type, face) {
  el.className = "skin " + type + (face === null ? " back" : "");
  function child(tag, text, parent = el) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  }
  if (!face) return;
  if (type === "card") {
    if (/[♥♦]|大王/.test(face)) el.classList.add("red");
    if (face.endsWith("王")) child("em", face);
    else {
      const corner = () => {
        const b = child("b", face.slice(0, -1));
        b.append(document.createElement("br"), face.at(-1));
      };
      corner();
      child("i", face.at(-1));
      corner();
    }
  } else if (type === "tile") {
    if (face === "發" || face.endsWith("索")) el.classList.add("green");
    if (face.endsWith("筒")) {
      const dots = child("div", "");
      dots.className = "dots";
      const n = "一二三四五六七八九".indexOf(face[0]) + 1;
      for (let i = 0; i < n; i++) child("i", "", dots);
    } else if (face.length === 2) child("i", face[1], child("span", face[0]));
    else child("b", face);
  } else if (type !== "stick") {
    if (type === "chip")
      el.style.setProperty(
        "--chip",
        Number(face) > 30
          ? "#326e83"
          : Number(face) === 20
            ? "#785483"
            : "#b83d32",
      );
    child("b", face);
  }
}
const stage = domStage($("#pieces"), paint);
let game,
  player,
  data,
  loading = false,
  generation = 0,
  paused = false,
  speed = matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "off"
    : "normal";
const bar = $("#seek i"),
  choose = $("#chapter select");
const pad = (i) => String(i).padStart(2, "0");
function step(i) {
  $("#chapter span").textContent = pad(i + 1) + " / " + pad(data.events.length);
  $("#chapter strong").textContent = data.names[i];
  choose.selectedIndex = i;
}
function glyph(running) {
  $("#play").setAttribute("aria-label", running ? "暂停" : "播放");
  $("#play path").setAttribute(
    "d",
    running ? "M5 4H10V20H5ZM14 4H19V20H14Z" : "M6 3L21 12L6 21Z",
  );
}
function reset() {
  generation++;
  loading = false;
  player?.destroy();
  bar.getAnimations().forEach((a) => a.cancel());
  glyph(false);
  paused = false;
  player = presenter({
    game,
    stage,
    viewer: 0,
    audio,
    speed,
    onStep: (s) => step(s.id[1] - 1),
  });
}
function showProgress(x) {
  bar.style.transform = "scaleX(" + x + ")";
}
function locate(i) {
  const view = new Map(data.initial.map((p) => [p.key, p]));
  for (const e of data.events.slice(0, i))
    for (const m of e.moves) {
      if (m.remove) view.delete(m.key);
      else view.set(m.key, { key: m.key, type: m.type, ...m.to });
    }
  player.restore([...view.values()]);
  showProgress(data.timeline.steps[i].start / data.timeline.end);
  step(i);
}
async function start(i = 0) {
  reset();
  const token = generation;
  locate(i);
  try {
    sessionStorage.setItem("p3.fixture", game);
  } catch {}
  if (speed !== "off") {
    loading = true;
    const ok = await audio.unlock();
    if (token !== generation) return;
    loading = false;
    $("#notice").textContent = ok ? "AI 合成播报" : "部分音频不可用";
  }
  glyph(true);
  const start = data.timeline.steps[i].start,
    end = data.timeline.end;
  if (speed !== "off")
    bar.animate(
      [
        { transform: "scaleX(" + start / end + ")" },
        { transform: "scaleX(1)" },
      ],
      {
        duration: (end - start) * (speed === "fast" ? 0.44 : 1),
        fill: "forwards",
      },
    );
  await player.play(data.events.slice(i), data.final);
  if (token !== generation) return;
  glyph(false);
  step(data.events.length - 1);
  showProgress(1);
  audio.stop();
}
function press(selector, value) {
  document
    .querySelectorAll(selector)
    .forEach((btn) => btn.setAttribute("aria-pressed", btn.value === value));
}
function mount(key, reload = false) {
  game = key;
  data = fixture(key);
  reset();
  $("#stage").className = game;
  const mark = $("#mark");
  mark.replaceChildren();
  function stamp(x, y, t, tag = "b") {
    const e = document.createElement(tag);
    e.style.left = x + "px";
    e.style.top = y + "px";
    e.textContent = t;
    mark.append(e);
    return e;
  }
  if (game === "mah") {
    const b = stamp(560, 280, "東一局");
    const sub = document.createElement("small");
    sub.textContent = "RIICHI";
    b.append(sub);
    stamp(111, 280, "北家");
    stamp(1009, 280, "南家");
  } else if (game === "poker") {
    for (let i = 0; i < 5; i++) stamp(380 + i * 90, 266, "", "i");
    ["主池", "边池一", "边池二", "待退"].forEach((t, i) =>
      stamp(422 + i * 105, 55, t),
    );
  } else {
    stamp(560, 274, "", "i");
    stamp(221, 45, "左席");
    stamp(899, 45, "右席");
  }
  press("nav button", game);
  press("#speed button", speed);
  choose.replaceChildren(
    ...data.names.map((name, i) => new Option(pad(i + 1) + "　" + name, i)),
  );
  let completed = false;
  try {
    completed = reload && sessionStorage.getItem("p3.fixture") === game;
    if (!completed) sessionStorage.removeItem("p3.fixture");
  } catch {}
  if (completed) {
    player.restore(data.final, data.events.at(-1));
    step(data.events.length - 1);
    showProgress(1);
  } else locate({ mah: 8, poker: 15, dd: 9 }[game]);
  if (location.hash.slice(1) !== game)
    history.replaceState(null, "", "#" + game);
}
function pause() {
  paused = true;
  player.pause();
  glyph(false);
  bar.getAnimations().forEach((a) => a.pause());
}
$("#play").onclick = () => {
  if (loading) return;
  if (!player.busy) return start();
  if (!paused) return pause();
  paused = false;
  player.resume();
  bar.getAnimations().forEach((a) => a.play());
  glyph(true);
};
$("#reset").onclick = () => start();
choose.onchange = () => start(choose.selectedIndex);
document
  .querySelectorAll("nav button")
  .forEach((btn) => (btn.onclick = () => mount(btn.value)));
document.querySelectorAll("#speed button").forEach(
  (btn) =>
    (btn.onclick = () => {
      if (speed === btn.value) return;
      speed = btn.value;
      press("#speed button", speed);
      if (loading) {
        reset();
        player.restore(data.final, data.events.at(-1));
        step(data.events.length - 1);
        showProgress(1);
      }
      if (player.busy) {
        player.setSpeed(speed);
        bar.getAnimations().forEach((a) => a.cancel());
      }
    }),
);
$("#mixer").onclick = () => {
  $("#sound").hidden = !$("#sound").hidden;
  $("#mixer").setAttribute("aria-expanded", !$("#sound").hidden);
};
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#sound").hidden) $("#mixer").click();
});
document.querySelectorAll("#sound input").forEach((input) => {
  const key = input.dataset.key;
  input.value = audio.levels[key] * 100;
  const read = () => (input.nextElementSibling.value = input.value + "%");
  read();
  input.oninput = () => {
    read();
    audio.set(key, input.value / 100);
  };
});
function resize() {
  $("#stage").style.transform =
    "scale(" + $("#frame").getBoundingClientRect().width / 1120 + ")";
}
new ResizeObserver(resize).observe($("#frame"));
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (loading) reset();
    if (player.busy) pause();
  }
});
window.addEventListener("pagehide", () => {
  generation++;
  loading = false;
  player.cancel();
  audio.stop();
  glyph(false);
});
mount(
  ["mah", "dd", "poker"].includes(location.hash.slice(1))
    ? location.hash.slice(1)
    : "mah",
  performance.getEntriesByType("navigation")[0]?.type === "reload",
);
resize();
