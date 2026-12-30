"use strict";
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
function sample(track, elapsed) {
  const { from: f, to: t, kind, type, flip, side } = track;
  const p = Math.max(0, Math.min(1, (elapsed - track.start) / track.duration));
  if (p === 1) return t;
  const slide = [
    "Select",
    "Sort",
    "Wall",
    "Deposit",
    "Collect",
    "Sweep",
  ].includes(kind);
  const travel = smooth(Math.min(1, p / 0.86));
  const pulse = Math.sin(Math.PI * travel);
  const roll = flip
    ? Math.PI * smooth(Math.max(0, Math.min(1, (p - 0.2) / 0.6)))
    : 0;
  const w = mix(f.w, t.w, travel),
    h = mix(f.h, t.h, travel);
  const amp =
    kind === "Rocket"
      ? 0.65
      : kind === "Bomb"
        ? 0.49
        : slide
          ? 0.045
          : flip
            ? 0.42
            : 0.25;
  const height =
    w *
    (amp * pulse +
      (slide ? 0 : 0.035 * Math.sin(Math.PI * Math.max(0, (p - 0.86) / 0.14))));
  const split =
    kind === "Shuffle" ? side * w * 1.18 * Math.sin(Math.PI * smooth(p)) : 0;
  const delta = t.a - f.a;
  return {
    key: t.key,
    type,
    w,
    h,
    x: mix(f.x, t.x, travel) + split,
    y: mix(f.y, t.y, travel) - height + split * 0.14,
    a:
      f.a + (delta - Math.round(delta / 360) * 360) * travel + (split / w) * 13,
    z: slide && kind !== "Sweep" ? t.z : 10000 + t.z,
    opacity: mix(
      f.opacity,
      t.opacity,
      track.remove ? smooth(Math.max(0, (p - 0.72) / 0.28)) : travel,
    ),
    face: p < 0.5 ? f.face : t.face,
    edge: Math.sin(roll) * (type === "tile" ? 0.31 : 0.022),
    foreshorten: Math.abs(Math.cos(roll)),
    height,
  };
}

// Host supplies only the skin. The anchor, contact shadow and moving edge belong to this layer.
function domStage(layer, paint) {
  const nodes = new Map();
  function draw(p) {
    let n = nodes.get(p.key);
    if (!n) {
      const box = document.createElement("div"),
        skin = document.createElement("div"),
        edge = document.createElement("div");
      box.className = "p3-piece";
      box.style.cssText = "position:absolute;left:0;top:0;pointer-events:none";
      skin.style.cssText = edge.style.cssText = "position:absolute;inset:0";
      box.append(edge, skin);
      layer.append(box);
      n = { box, skin, edge };
      nodes.set(p.key, n);
    }
    const { box, skin, edge } = n;
    if (n.face !== p.face || n.type !== p.type) {
      n.face = p.face;
      n.type = p.type;
      skin.replaceChildren();
      paint(skin, p.type, p.face);
    }
    const lift = p.height || 0,
      thickness = p.edge || 0,
      scale = p.foreshorten ?? 1;
    const radius =
      p.type === "chip" || p.type === "button"
        ? "50%"
        : p.type === "tile"
          ? "14%"
          : "7%";
    const shadow =
      p.type === "label"
        ? "none"
        : "0 " +
          (p.w * 0.06 + lift * 0.58) +
          "px " +
          (p.w * 0.075 + lift * 0.58) +
          "px rgba(5,9,12," +
          0.42 / (1 + lift / p.w) +
          ")";
    Object.assign(box.style, {
      width: p.w + "px",
      height: p.h + "px",
      opacity: p.opacity,
      zIndex: Math.round(p.z),
      transform:
        "translate3d(" +
        (p.x - p.w / 2) +
        "px," +
        (p.y - p.h / 2) +
        "px,0) rotate(" +
        p.a +
        "deg) scale(" +
        (1 + (lift / p.w) * 0.12) +
        ")",
    });
    box.style.setProperty("--p3-w", p.w + "px");
    Object.assign(edge.style, {
      borderRadius: radius,
      background: thickness
        ? p.type === "tile"
          ? "linear-gradient(90deg,#b56b21,#f4bb62 28%,#d5c2a6 30%,#fff9e6)"
          : "#efece2"
        : "transparent",
      boxShadow: shadow,
      transform: "scaleX(" + (scale + thickness) + ")",
    });
    skin.style.transform =
      "translateX(" +
      thickness * (p.face === null ? -50 : 50) +
      "%) scaleX(" +
      scale +
      ")";
  }
  function remove(key) {
    nodes.get(key)?.box.remove();
    nodes.delete(key);
  }
  function sync(pieces) {
    const keys = new Set(pieces.map((p) => p.key));
    for (const key of nodes.keys()) if (!keys.has(key)) remove(key);
    pieces.forEach(draw);
  }
  return { draw, remove, sync };
}
module.exports = { sample, domStage };
