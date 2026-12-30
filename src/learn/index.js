"use strict";
const { modes, card, tile } = require("../view");
const { tileName } = require("../riichi");
const { rankName } = require("../common");
const { chips } = require("../art/chips");
const courses = {
  mah: require("./mah"),
  poker: require("./poker"),
  dd: require("./dd"),
};
const phases = ["explain", "demo", "follow", "test"];
const captions = ["讲解", "演示", "跟着做", "独立练习"];
const memory = new Map();

// Only a course position, its earned checks and completed roles leave this
// module. Nothing here opens a table, touches the match archive or draws RNG.
function progress(game, roles) {
  const key = "xianju.learn.1." + game;
  const n = courses[game].length;
  let saved,
    temporary = false;
  try {
    saved = memory.get(game) || JSON.parse(localStorage.getItem(key));
  } catch {
    saved = memory.get(game);
  }
  const valid = (x) => Number.isInteger(x) && x >= 0 && x < n;
  const data = {
    index: valid(saved?.index) || saved?.index === n ? saved.index : 0,
    unlocked: valid(saved?.unlocked) ? saved.unlocked : 0,
    step: Number.isInteger(saved?.step) && phases[saved.step] ? saved.step : 0,
    passed: Array.isArray(saved?.passed)
      ? [...new Set(saved.passed.filter(valid))]
      : [],
    roles: roles.filter(
      (r) => Array.isArray(saved?.roles) && saved.roles.includes(r),
    ),
  };
  return {
    data,
    save() {
      if (valid(data.index))
        data.unlocked = Math.max(data.index, data.unlocked);
      try {
        localStorage.setItem(key, JSON.stringify(data));
        memory.delete(game);
      } catch {
        temporary = true;
        memory.set(game, data);
      }
      return temporary;
    },
  };
}

function correct(q, selected) {
  if (q.options) return selected === q.answer;
  if (q.accept) return q.accept(selected);
  return (
    q.pick.length === selected.length &&
    q.pick.every((i) => selected.includes(i))
  );
}

function face(game, item) {
  if (item == null)
    return game === "mah"
      ? ['<span class="tile hidden-tile"></span>', "牌背"]
      : [card(null), "牌背"];
  if (game === "mah") {
    const x = typeof item === "number" ? { t: item } : item;
    return [tile(x), (x.red ? "赤" : "") + tileName(x.t)];
  }
  return [
    card(item),
    (item.r < 16 ? ["黑桃", "红桃", "梅花", "方块"][item.s] : "") +
      rankName(item.r),
  ];
}

function button(cmd, text, extra = "", primary = false) {
  return `<button type="button" data-learn="${cmd}" ${extra} ${primary ? 'class="l-primary"' : ""}>${text}</button>`;
}

function row(game, q, kind, phase) {
  const items = q[kind] || [];
  const hand = kind === "hand";
  const active = hand && q.pick && (phase === "follow" || phase === "test");
  const mark = hand ? (phase === "follow" ? q.pick : []) : q.boardMark;
  return `<div class="l-row" data-row="${kind}">
    <span class="l-caption">${q[kind + "Label"] || ""}</span>
    <div class="l-faces">${items
      .map((item, i) => {
        const [html, label] = face(game, item);
        const gap =
          hand &&
          (q.breaks?.includes(i) ||
            (q.move === "draw" && i === items.length - 1));
        const attrs = `class="l-face${gap ? " l-gap" : ""}${mark?.includes(i) ? " l-guide" : ""}" data-index="${i}" aria-label="${label}"`;
        return active
          ? button("pick", html, attrs + ' aria-pressed="false"')
          : `<span ${attrs} role="img">${html}</span>`;
      })
      .join("")}</div>
  </div>`;
}

function table(game, q, phase) {
  const wagers = q.chips?.length
    ? `<div class="l-wagers">${q.chips
        .map(
          (n, i) =>
            `<div><span class="l-clay">${chips(n)}</span><span>${q.chipLabels?.[i] || ""} <b>${n}</b></span></div>`,
        )
        .join("")}</div>`
    : "";
  return `<div class="l-table">${row(game, q, "board", phase)}${wagers}${row(game, q, "hand", phase)}</div>`;
}

// The width is shared across the two rows. Preserve rank and suit corners
// when a long landlord hand is fanned in a short landscape viewport.
function measure(table) {
  const width = table.clientWidth;
  let max = 0,
    labelled = 0,
    lines = 0;
  const rows = [];
  for (const group of table.querySelectorAll(".l-row")) {
    const count = group.querySelector(".l-faces").childElementCount;
    group.hidden = !count;
    if (!count) continue;
    rows.push([group, count]);
    if (group.querySelector(".l-caption").textContent) labelled++;
    lines++;
    max = Math.max(max, count + group.querySelectorAll(".l-gap").length * 0.24);
  }
  if (table.querySelector(".l-wagers")) lines++;
  const long = rows.some(([, count]) => count > 14);
  const gap = long ? -0.36 : max > 8 ? 0.045 : 0.095;
  const w = width / (max + gap * Math.max(0, max - 1) + 0.3);
  const h =
    (table.clientHeight - 21 * labelled) /
    (Math.max(1, lines) * 2.06 + (table.querySelector(".l-added") ? 0.8 : 0));
  const size = Math.max(20, Math.min(w, h, 144));
  table.style.setProperty("--piece", size + "px");
  for (const [group, count] of rows) {
    const space = Math.min(
      count > 8 ? 0.045 : 0.095,
      (width / size - count - 0.6) / Math.max(1, count - 1),
    );
    group.style.setProperty("--space", size * Math.max(gap, space) + "px");
  }
}

function openLearn({
  game,
  main,
  exit,
  practice,
  audio,
  motion,
  completedRole,
}) {
  const course = courses[game];
  const roles = game === "dd" ? ["landlord", "farmer"] : ["default"];
  const { data, save } = progress(game, roles);
  if (roles.includes(completedRole)) {
    if (!data.roles.includes(completedRole)) data.roles.push(completedRole);
    data.index = course.length;
    data.step = 0;
  }
  const root = document.createElement("section");
  root.className = "learn";
  root.dataset.game = game;
  main.replaceChildren(root);
  const $ = (s) => root.querySelector(s);
  const all = (s) => [...root.querySelectorAll(s)];
  const factor = { fast: 0.44, off: 0, normal: 1 }[motion] ?? 1;
  const observer = new ResizeObserver(([entry]) => {
    if (entry.target.isConnected) measure(entry.target);
  });
  let chapter,
    q,
    phase,
    picked,
    result,
    revision = 0,
    contents = false,
    closed = false;

  function cancel() {
    revision++;
    observer.disconnect();
    for (const a of root.getAnimations({ subtree: true })) a.cancel();
  }
  function destroy() {
    if (closed) return;
    closed = true;
    cancel();
    root.removeEventListener("click", click);
    document.removeEventListener("keydown", keyboard);
    root.remove();
  }
  function keyboard(e) {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    if (contents) render();
    else {
      destroy();
      exit();
    }
  }

  function menu() {
    let stage, locked;
    const rows = course
      .map((c, i) => {
        let label = "";
        if (stage !== c.stage) {
          stage = c.stage;
          locked = i > data.unlocked;
          // Future chapters tuck away their jargon until reached in sequence.
          // Experienced players can explicitly skip ahead, without earning checks.
          if (locked)
            return button(
              "jump",
              stage + "<b>跳到本章</b>",
              `data-index="${i}"`,
            );
          label = `<h2>${stage}</h2>`;
        }
        if (locked) return "";
        const done = data.passed.includes(i);
        return (
          label +
          button(
            "jump",
            `<span>${i + 1}</span> ${c.title}${done ? '<b aria-label="已掌握">✓</b>' : ""}`,
            `data-index="${i}"${i === data.index ? ' aria-current="step"' : ""}`,
          )
        );
      })
      .join("");
    return `<nav class="l-list" aria-label="课程目录">${rows}<h2>上桌练习</h2>${button("jump", "引导对局", `data-index="${course.length}"`)}</nav>`;
  }

  function hub() {
    const left = course.findIndex((_, i) => !data.passed.includes(i));
    const done = roles.every((r) => data.roles.includes(r));
    const lead = {
      mah: "从摸牌到结算，打一局东风场。",
      poker: "从盲注开始，在休闲桌打完一手牌。",
      dd: "分别用地主与农民的身份打完一局。",
    }[game];
    const visual = {
      mah: [18, 19, 20, 31, 31],
      poker: [
        { s: 1, r: 14 },
        { s: 0, r: 14 },
      ],
      dd: [
        { s: 4, r: 16 },
        { s: 4, r: 17 },
      ],
    }[game];
    return `<div class="l-copy"><h1>${done ? "引导对局已完成" : "上桌练习"}</h1>
      <p>${done ? "独立练习已通过 " + data.passed.length + " / " + course.length + "。" : lead}练习不计入正式战绩。</p></div>
      ${table(game, { hand: visual }, "practice")}
      <div class="l-controls">${button("prev", "上一步")}${left >= 0 ? button("jump", "补习未通过的课", `data-index="${left}"`) : ""}
      <div>${roles
        .map((r) => {
          const name = {
            landlord: "当地主",
            farmer: "当农民",
            default: "开始对局",
          }[r];
          const complete = data.roles.includes(r);
          return button(
            "practice",
            complete ? "✓ " + (r === "default" ? "再来一局" : name) : name,
            `data-role="${r}"`,
            !complete && roles.find((x) => !data.roles.includes(x)) === r,
          );
        })
        .join(
          "",
        )}${done ? button("exit", "结束学习", "", true) : ""}</div></div>`;
  }

  function actions() {
    if (result === "wrong") return button("retry", "再试一次", "", true);
    if (result === "correct")
      return button(
        "next",
        phase === "follow"
          ? "独立练习"
          : data.index === course.length - 1
            ? "上桌练习"
            : "下一课",
        "",
        true,
      );
    if (phase === "explain") return button("next", "看演示", "", true);
    if (phase === "demo")
      return (
        button("replay", "重播") + button("next", "跟着做", "disabled", true)
      );
    if (q.options)
      return q.options
        .map((text, i) =>
          button(
            "option",
            text,
            `data-index="${i}"`,
            phase === "follow" && i === q.answer,
          ),
        )
        .join("");
    return (
      button("clear", "重选", "disabled") +
      button("submit", q.action || "确定", "disabled", true)
    );
  }

  function render(directory = false) {
    cancel();
    contents = directory;
    chapter = course[data.index];
    phase = chapter ? phases[data.step] : "practice";
    q = phase === "test" ? chapter.test : chapter?.demo;
    picked = [];
    result = "idle";
    const temporary = save();
    root.dataset.phase = directory ? "contents" : phase;
    root.dataset.lesson = data.index;
    root.dataset.result = result;
    const percent = chapter
      ? (data.index + data.step / phases.length) / course.length
      : 1;
    const heading = `<div class="l-nav">
      ${button("exit", '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 12H4m7-7-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2"/></svg>', 'aria-label="退出教程"')}
      <span>${modes[game].name}</span>${chapter ? `<span class="l-stage">${chapter.stage}</span><span class="l-count">${data.index + 1} / ${course.length}</span>` : ""}
      ${button("contents", directory ? "继续学习" : "目录")}
      <i style="width:${percent * 100}%"></i></div>${temporary ? '<div role="alert">浏览器未能保存进度，关闭本页后可能丢失。</div>' : ""}`;
    root.innerHTML =
      heading +
      (directory
        ? menu()
        : !chapter
          ? hub()
          : `<div class="l-copy"><h1><span>${captions[data.step]}</span>${chapter.title}</h1>
      <p role="status">${phase === "explain" ? chapter.text : q.prompt}</p></div>
      ${table(game, q, phase)}
      <div class="l-controls">${button("prev", "上一步", !data.index && !data.step ? "disabled" : "")}${button("skip", "跳过")}
      <div class="l-action">${actions()}</div></div>`);
    root.scrollTop = 0;
    if (directory) {
      $(".l-list [aria-current]")?.scrollIntoView({ block: "center" });
      $("[data-learn=contents]").focus({ preventScroll: true });
      return;
    }
    const mat = $(".l-table");
    measure(mat);
    observer.observe(mat);
    if (phase === "demo") demonstrate(true);
    if (root.matches(":focus-within") === false)
      (
        $("[data-learn=pick]") ||
        $(".l-controls div button:enabled") ||
        $("[data-learn=contents]")
      )?.focus({ preventScroll: true });
  }

  // Animate real course pieces to the next measured layout. No duplicate
  // face layer, and the same final arrangement when motion is switched off.
  async function demonstrate(auto) {
    const current = revision;
    const row = (name) => $("[data-row=" + name + "] .l-faces");
    const hand = row("hand"),
      board = row("board");
    const selected = (auto ? q.pick || [] : picked).map(
      (i) => hand.children[i],
    );
    const next = $("[data-learn=next]");
    next.disabled = true;
    const fx = (name) => {
      if (factor && current === revision && !document.hidden)
        audio?.cue({ channel: "fx", name, game }, motion);
    };
    const animate = (node, frames, ms, delay = 0) => {
      if (!factor) return;
      return node
        .animate(frames, {
          duration: ms * factor,
          delay: delay * factor,
          fill: "backwards",
          easing: "cubic-bezier(.2,.65,.26,1)",
        })
        .finished.catch(() => {});
    };
    const moves = [];
    if (auto) {
      if (q.move === "draw" && hand.lastElementChild) {
        await animate(
          hand.lastElementChild,
          [
            { transform: "translate(40%,-82%) rotate(9deg) scaleX(.25)" },
            { transform: "translate(15%,-25%) rotate(2deg)" },
            { transform: "none" },
          ],
          440,
        );
        if (current !== revision) return;
        fx(game === "mah" ? "draw" : "pull");
      }
      if (q.options) {
        const action = document.createElement("b");
        action.className = "l-example";
        action.textContent = q.options[q.answer];
        $(".l-action").prepend(action);
        moves.push(
          animate(
            action,
            [
              { opacity: 0, transform: "translateY(8px)" },
              { opacity: 1, transform: "none" },
            ],
            360,
          ),
        );
      }
      for (const [i, el] of selected.entries()) {
        el.classList.add("l-picked");
        moves.push(
          animate(
            el,
            [
              { transform: "none" },
              { transform: "translateY(-18%)" },
              { transform: "translateY(-12%)" },
            ],
            340,
            58 * i,
          ),
        );
      }
      if (
        !selected.length &&
        !q.chips &&
        q.move !== "draw" &&
        q.move !== "take"
      )
        for (const [i, el] of [
          ...(board.childElementCount ? board : hand).children,
        ].entries()) {
          moves.push(
            animate(
              el,
              [
                { transform: "translateY(0)" },
                { transform: "translateY(-14%)" },
                { transform: "translateY(0)" },
              ],
              390,
              i * 44,
            ),
          );
        }
      await Promise.all(moves);
      if (current !== revision) return;
      if (selected.length) fx(game === "mah" ? "sort" : "slide");
    }

    const tasks = [];
    const compare = !["bet", "refund", "collect"].includes(q.chipMove);
    if (q.chips) {
      const stacks = all(".l-clay");
      const center = $(".l-wagers").getBoundingClientRect();
      stacks.forEach((el, i) => {
        if (i && ["bet", "refund"].includes(q.chipMove)) return;
        const origin = el.getBoundingClientRect();
        const offset =
          center.x + center.width / 2 - origin.x - origin.width / 2;
        const dest = {
          transform: compare
            ? "translateY(-15%)"
            : `translate(${offset * 0.7}px,-30%)`,
        };
        const frames = [{ transform: "none" }, dest, { transform: "none" }];
        if (q.chipMove === "refund") frames.shift();
        tasks.push(
          animate(el, frames, q.chipMove === "refund" ? 420 : 820, i * 45),
        );
      });
    }
    const mode =
      q.move === "draw"
        ? { 打牌: "discard", 暗杠: "closed", 加杠: "added" }[q.action]
        : q.move;
    const transfer = [
      "discard",
      "play",
      "take",
      "meld",
      "closed",
      "added",
    ].includes(mode);
    if (transfer) {
      // Finish the preceding trick before returning the lead to this hand.
      if (mode === "play" && board.childElementCount) {
        await animate(
          board,
          [
            { transform: "none", opacity: 1 },
            { transform: "translateX(-40%)", opacity: 0 },
          ],
          240,
        );
        if (current !== revision) return;
        board.replaceChildren();
      }
      const before = all(".l-face").map((el) => [
        el,
        el.getBoundingClientRect(),
      ]);
      const taking = q.move === "take";
      const moved = taking ? [...board.children] : selected;
      const destination = taking ? hand : board;
      const first = moved[0];
      if (moved.length) {
        for (const el of moved) {
          el.classList.remove("l-gap", "l-picked", "l-guide");
          el.removeAttribute("aria-pressed");
          destination.append(el);
        }
        if (mode === "meld") {
          const called = board.firstElementChild;
          if (q.boardLabel.startsWith("对家")) moved[0].after(called);
          if (q.boardLabel.startsWith("右家")) board.append(called);
          called.classList.remove("l-guide");
          called.classList.add("l-claimed");
        } else if (mode === "closed") {
          for (const el of [first, board.lastElementChild]) {
            el.innerHTML = face(game, null)[0];
            el.setAttribute("aria-label", "牌背");
          }
        } else if (mode === "added") {
          board.firstElementChild.classList.add("l-claimed");
          for (const el of board.children) el.classList.remove("l-guide");
          board.firstElementChild.after(first);
          first.classList.add("l-added");
        } else if (q.action === "立直") {
          first.classList.add("l-claimed");
        } else if (destination.childElementCount > moved.length) {
          first.classList.add("l-gap");
        }
        destination.parentElement.querySelector(".l-caption").textContent =
          q.keepBoard
            ? q.boardLabel + "　／　你的舍牌"
            : {
                meld: "副露",
                play: "打出的牌",
                discard: "牌河",
                take: "地主手牌",
                closed: "暗杠",
                added: "加杠",
              }[mode];
        measure($(".l-table"));
        for (const [el, from] of before) {
          const to = el.getBoundingClientRect();
          const x = from.left + from.width / 2 - to.left - to.width / 2,
            y = from.top + from.height / 2 - to.top - to.height / 2;
          const turned =
            el.classList.contains("l-claimed") ||
            el.classList.contains("l-added");
          tasks.push(
            animate(
              el,
              [
                {
                  transform: `translate(${x}px,${y}px) scale(${from.width / (turned ? to.height : to.width)})`,
                },
                { transform: turned ? "rotate(90deg)" : "none" },
              ],
              440,
              moved.includes(el) ? moved.indexOf(el) * 26 : 0,
            ),
          );
        }
      }
    }
    await Promise.all(tasks);
    if (current !== revision) return;
    if (mode === "take") {
      const cards = [...hand.children].map((el, i) => ({
        el,
        index: i,
        rank: [...q.hand, ...q.board][i].r,
        x: el.getBoundingClientRect().x,
      }));
      cards.sort((a, b) => b.rank - a.rank || a.index - b.index);
      for (const { el } of cards) {
        el.classList.remove("l-gap");
        hand.append(el);
      }
      measure($(".l-table"));
      await Promise.all(
        cards.map(({ el, x }) =>
          animate(
            el,
            [
              {
                transform: `translateX(${x - el.getBoundingClientRect().x}px)`,
              },
              { transform: "none" },
            ],
            360,
          ),
        ),
      );
      if (current !== revision) return;
    }
    if (transfer) fx(game === "mah" ? "tile" : "paper");
    if (q.chips)
      fx(compare ? "stack" : q.chipMove === "refund" ? "award" : q.chipMove);
    if (auto) $(".l-copy p").textContent = q.why;
    next.disabled = false;
    if (document.activeElement === document.body)
      next.focus({ preventScroll: true });
  }

  function answer(choice) {
    result = correct(q, choice) ? "correct" : "wrong";
    root.dataset.result = result;
    const wrong = () =>
      typeof q.wrong === "function" ? q.wrong(choice) : q.wrong;
    $(".l-copy p").textContent = result === "correct" ? q.why : wrong();
    for (const el of all("[data-learn=pick]")) el.disabled = true;
    $(".l-action").innerHTML = actions();
    if (result === "wrong")
      return $("[data-learn=retry]").focus({ preventScroll: true });
    if (phase === "test" && !data.passed.includes(data.index)) {
      data.passed.push(data.index);
      save();
    }
    demonstrate(false);
  }

  function click(e) {
    e.stopPropagation();
    const b = e.target.closest("button[data-learn]");
    if (!b || b.disabled || !root.contains(b)) return;
    const index = Number(b.dataset.index);
    switch (b.dataset.learn) {
      case "exit":
        destroy();
        return exit();
      case "practice":
        destroy();
        return practice(b.dataset.role);
      case "contents":
        return render(!contents);
      case "jump":
        data.index = index;
        data.step = 0;
        break;
      case "prev":
        if (data.step > 0) data.step--;
        else if (data.index) {
          data.index--;
          data.step = phases.length - 1;
        }
        break;
      case "next":
        if (data.step < phases.length - 1) {
          data.step++;
          break;
        }
      // Next after an independent exercise goes to the next explanation.
      case "skip":
        data.index++;
        data.step = 0;
        break;
      case "pick":
      case "clear":
        if (b.dataset.learn === "clear") picked = [];
        else if (picked.includes(index))
          picked = picked.filter((n) => n !== index);
        else picked.push(index);
        for (const el of all("[data-learn=pick]"))
          el.setAttribute(
            "aria-pressed",
            String(picked.includes(+el.dataset.index)),
          );
        $("[data-learn=submit]").disabled = $("[data-learn=clear]").disabled =
          !picked.length;
        return;
      case "submit":
        return answer([...picked].sort((a, b) => a - b));
      case "option":
        return answer(index);
      case "retry":
      case "replay":
        break;
      default:
        return;
    }
    render();
  }
  root.addEventListener("click", click);
  document.addEventListener("keydown", keyboard);
  render();
  return { destroy };
}
module.exports = { openLearn, correct };
