"use strict";
const { backTile } = require("./surface");
const { card } = require("./view");
const { piece: project } = require("./presentation/plan");

// A face is a reference to a visible P2 skin. Only the frame selected by
// P3 can resolve it. Neither HTML nor a hidden card value travels on a track.
function piece(part, game) {
  const { key, x, y, w, h, a, z, kind, seat } = part;
  const type = [
    "hand",
    "board",
    "wall",
    "meld",
    "river",
    "base",
    "play",
  ].includes(kind)
    ? game === "mah"
      ? "tile"
      : "card"
    : kind === "stick"
      ? "stick"
      : "label";
  const hidden = part.hidden || (kind === "wall" && part.indicator < 0);
  const own = kind === "hand" && seat === 0;
  return {
    key,
    type,
    x,
    y,
    w: w || 1,
    h: h || 1,
    a,
    z,
    ...(hidden
      ? { visibility: "back" }
      : {
          face: key,
          ...(own
            ? { visibility: "self", owner: 0 }
            : { visibility: "public" }),
        }),
  };
}

function boardStage(area) {
  const nodes = new Map();
  let before, after, legal, game, phase;
  function remove(key) {
    nodes.get(key)?.remove();
    nodes.delete(key);
  }
  function draw(p, settled = false) {
    const { key, type, face } = p;
    const physical = type === "tile" || type === "card";
    const back = physical && face === null;
    // Track keys can stay on the originating anonymous slot through a flip.
    // A back must not resolve its destination, including its accessible name.
    // A fading wager or bank still belongs to the previous revision. In
    // particular, don't reveal the winner's replenished stack before payout.
    const fadingStack =
      !settled && type === "label" && /^(stack|bet)\d+$/.test(key);
    const part = fadingStack
      ? before?.get(key)
      : back
        ? settled
          ? after.get(key)
          : before?.get(key) || after.get(key)
        : after.get(face) || before?.get(face);
    const choice = settled && !back && part?.choice != null;
    const tag = choice ? "BUTTON" : "DIV";
    let n = nodes.get(key);
    if (!n || n.tagName !== tag) {
      remove(key);
      n = document.createElement(tag);
      area.append(n);
      nodes.set(key, n);
    }
    const moving = p.foreshorten !== undefined;
    const kind =
      part?.kind ?? (physical ? "hand" : type === "chip" ? "coin" : type);
    const decoration =
      back && !part?.hidden ? (part?.dead ? "dead" : "") : part?.cl;
    const cls = ["piece", kind, decoration, !settled && "effect"]
      .filter(Boolean)
      .join(" ");
    if (n.className !== cls) n.className = cls;
    if (moving !== (n.dataset.motion === "p3")) {
      if (moving) n.dataset.motion = "p3";
      else delete n.dataset.motion;
    }
    const seat = String(part?.seat ?? -1);
    if (n.dataset.seat !== seat) n.dataset.seat = seat;
    if (back !== n.hasAttribute("data-hidden")) {
      if (back) n.dataset.hidden = "true";
      else delete n.dataset.hidden;
    }
    if (choice) {
      n.setAttribute("aria-label", part.label);
      n.dataset.cmd = "choose";
      n.dataset.arg = part.choice;
      n.setAttribute("aria-pressed", !!part.selected);
      n.disabled =
        game === "mah"
          ? !legal?.discard?.includes(part.choice)
          : !legal || phase !== "play";
      n.classList.toggle("ready", !!legal?.riichi?.includes(part.choice));
    }
    if (back || part) {
      const html = back ? (type === "tile" ? backTile : card(null)) : part.html;
      if (n._markup !== html) {
        n.innerHTML = html;
        n._markup = html;
      }
    } else if (n._markup !== face) {
      n.replaceChildren();
      if (type === "chip" && face !== null) {
        n.innerHTML = require("./art/chips").chips(Number(face));
        const [kind, pot] = key.split("-");
        const prefix =
          kind === "refund"
            ? "退回 "
            : kind === "award"
              ? pot === "0"
                ? "主池 "
                : "边池 " + pot + "　"
              : "";
        const amount = document.createElement("b");
        amount.textContent = prefix + face;
        n.append(amount);
      } else if (face !== null) n.append(document.createTextNode(face));
      n._markup = face;
    }
    // Suppress superimposed amount labels as the wagers converge. The
    // authoritative total remains visible on the pot throughout collection.
    if (type === "chip" && n.lastElementChild)
      n.lastElementChild.hidden = p.opacity < 0.99;
    const lift = p.height || 0;
    const stretch = 1 + (0.12 * lift) / p.w;
    Object.assign(n.style, {
      width: part?.w === 0 ? "" : p.w + "px",
      height: part?.h === 0 ? "" : p.h + "px",
      transform:
        "translate3d(" +
        p.x +
        "px," +
        p.y +
        "px,0) rotate(" +
        p.a +
        "deg) scale(" +
        stretch +
        ") translate(-50%,-50%)",
      zIndex: Math.round(p.z),
      opacity: p.opacity === 1 ? "" : p.opacity,
    });
    n.style.setProperty("--unit", p.w + "px");
    if (physical && n.firstElementChild) {
      const edge = p.edge || 0;
      n.firstElementChild.style.transform = edge
        ? "translateX(" +
          edge * (back ? -50 : 50) +
          "%) scaleX(" +
          p.foreshorten +
          ")"
        : "";
      n.style.setProperty("--edge", String(edge));
      n.style.setProperty("--lift", lift + "px");
    }
  }
  function sync(pieces) {
    const keys = new Set(pieces.map((p) => p.key));
    for (const key of nodes.keys()) if (!keys.has(key)) remove(key);
    for (const p of pieces) draw(p, true);
  }
  function prepare(previous, surface, actions) {
    before = previous?.parts;
    after = surface.parts;
    game = surface.id;
    phase = surface.phase;
    legal = actions;
    return Array.from(after.values(), (part) => piece(part, game));
  }
  function staticView(pieces) {
    sync(pieces.map((p) => project(p, 0)));
  }
  return { draw, remove, sync, prepare, staticView };
}
module.exports = { piece, boardStage };
