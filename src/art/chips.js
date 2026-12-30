"use strict";
// Values, clay colours, edge inserts, and a darkened shade for the cut edge.
// A stack is a compact illustration. Its accompanying number is authoritative.
const clay = [
  [5000, "#ea9c2b", "#52211c", "#935326"],
  [1000, "#127497", "#f5ede1", "#0b4358"],
  [500, "#794b9d", "#f3edf8", "#412a59"],
  [100, "#212931", "#faf5e7", "#121418"],
  [50, "#df642d", "#fff6ea", "#8c3824"],
  [25, "#14704c", "#edf2d8", "#103f30"],
  [10, "#245eba", "#eef1ff", "#173878"],
  [5, "#bb243b", "#fff5e9", "#791930"],
  [1, "#f3eee3", "#24507d", "#aba99d"],
];
const values = clay.map(([n]) => n);
function breakdown(amount, highest = values[0]) {
  if (!Number.isSafeInteger(amount) || amount < 0)
    throw new RangeError("Invalid chip amount");
  const stack = [];
  for (const value of values) {
    if (value > highest) continue;
    const count = Math.floor(amount / value);
    if (count) stack.push({ value, count });
    amount %= value;
  }
  return stack;
}
// The edge is a separate extrusion so the clay inserts run down the side.
const skins = new Map(
  clay.map(([value, body, insert, side], ix) => {
    const inlay = value === 1 || value === 5000 ? "#162130" : "#fff";
    const markings = Array.from({ length: 8 }, (_, i) =>
      `<path transform="rotate(${i * 45} 50 50)" d="M42 2.7Q50 1.2 58 2.7L55 18H45Z"/>`
    ).join("");
    const edge = `<path fill="${side}" d="M1 50v10a49 49 0 0 0 98 0V50Z"/>
      <path fill="${insert}" opacity=".75" d="M1 50v10l1 9v-9zm9 29v10l12 11V90zm32 19v10l16 0V98zm36-8v10l12-11V79zm20-30v9l1-9V50z"/>
      <circle cx="50" cy="50" r="48.5" fill="${body}" stroke="${side}"/>`;
    const face = `<g fill="${insert}">${markings}</g>
      <g fill="none" stroke="${inlay}">
        <circle cx="50" cy="50" r="44" stroke-width="2" opacity=".24"/>
        <circle cx="50" cy="50" r="34" stroke-width="2.1"/>
        <circle cx="50" cy="50" r="29.8" stroke-dasharray="2 3" opacity=".62"/>
      </g>
      <path fill="${inlay}" d="M50 25l4 4-4 4-4-4zm0 42l4 4-4 4-4-4z"/>
      <text x="50" y="51" fill="${inlay}" dominant-baseline="central" text-anchor="middle"
        textLength="${[23, 42, 54, 58][String(value).length - 1]}" lengthAdjust="spacingAndGlyphs"
        font-family="Arial,sans-serif" font-weight="800" font-size="${value >= 1000 ? 25 : 32}">${value}</text>`;
    return [value, { edge, face, tilt: (ix % 3 - 1) * 1.4 }];
  }),
);
function chips(amount, highest = values[0]) {
  const groups = breakdown(amount, highest);
  if (!groups.length) return "";
  // Keep the highest denomination legible even for a mixed stack.
  const layers = [];
  for (const { value, count } of groups)
    for (let i = 0; i < count && layers.length < 20; i++) layers.push(value);
  const pitch = Math.min(8, 32 / Math.max(1, layers.length - 1));
  const top = layers[0];
  const svg = layers.reverse().map((v, j) => {
    const { edge, face, tilt } = skins.get(v);
    const last = j === layers.length - 1;
    return `<g transform="translate(${j ? tilt : 0} ${(37 - j * pitch).toFixed(1)}) scale(1 .81)">${edge}${last ? face : ""}</g>`;
  }).join("");
  return `<span class="chips clay" aria-hidden="true" data-value="${top}" data-amount="${amount}"><svg viewBox="-2 0 104 128">${svg}</svg></span>`;
}
module.exports = { chips, values, breakdown };
