const { btn, tiles, cards, melds } = require("./view");
const { project } = require("./transport");
const items = {};
function record(id, g) {
  let item = items[id];
  if (!item) items[id] = item = { past: [], frames: [] };
  if (item.frames.at(-1)?.done && !g.done) {
    item.past.unshift(item.frames);
    item.past = item.past.slice(0, 2);
    item.frames = [];
  }
  if (!item.frames.at(-1)?.done) item.frames.push(project(id, g));
}
function replay(id, index, round) {
  const item = items[id],
    history = [item.frames, ...item.past];
  const frames = history[round] || history[0];
  const end = frames.length - 1;
  index = Math.max(0, Math.min(index ?? end, end));
  const f = frames[index];
  const head =
    id === "mah"
      ? "余 " +
        f.left +
        " 张 " +
        tiles(f.indicators) +
        (f.win ? " 和 " + tiles([f.win]) : "")
      : `<div class="mini">${cards(f.board)}${f.pot ? "底池 " + f.pot : ""}</div>`;
  return `<div class="actions">${history.map((_, j) => btn("history", j ? "前 " + j + " 局" : "本局", j, j === round ? "primary" : "")).join("")}</div>
 <h3>${index + 1} / ${end + 1} · ${f.action}</h3>${head}
 ${f.players
   .map(
     (
       p,
     ) => `<div class="entry">${p.name} · ${p.score} 分 · ${p.count} 张 ${p.action || ""}
 ${p.river ? '<div class="reveal">' + tiles(p.river) + melds(p) + "</div>" : ""}
 ${p.cards ? (id === "mah" ? '<div class="reveal">' + tiles(p.cards) + "</div>" : '<div class="mini">' + cards(p.cards) + "</div>") : ""}</div>`,
   )
   .join("")}
 ${f.trick ? '<div class="mini">' + cards(f.trick) + "</div>" : ""}
 <input aria-label="回放进度" type="range" min="0" max="${end}" value="${index}">
 <div class="actions">${btn("frame", "上一步", index - 1, "", !index)}${btn("frame", "下一步", index + 1, "primary", index === end)}</div>`;
}
module.exports = { record, replay, items };
