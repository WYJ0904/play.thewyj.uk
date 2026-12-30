"use strict";
// Build-time only. Each illustration is resolved once by the CSS renderer,
// keeping the live DOM small even while dealing or turning several cards.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { rankName } = require("../../common");

const ink = "#101923",
  vermilion = "#ca172e";
const marks = {
  S: "M50 1C41 18 4 37 4 62C4 85 32 91 46 73Q44 89 31 98H69Q56 89 54 73C68 91 96 85 96 62C96 37 59 18 50 1Z",
  H: "M50 98C43 82 2 54 2 28C2 -2 38 -5 50 20C62 -5 98 -2 98 28C98 54 57 82 50 98Z",
  C: "M41 47C14 31 28 2 50 2S86 31 59 47C87 29 106 55 96 74Q82 99 54 74Q57 91 70 98H30Q43 91 46 74Q18 99 4 74C-6 55 13 29 41 47Z",
  D: "M50 0Q71 30 92 50Q71 70 50 100Q29 70 8 50Q29 30 50 0Z",
};
function suit(s) {
  return `<path d="${marks[s]}" fill="${"HD".includes(s) ? vermilion : ink}"/>`;
}
function svg(body, viewBox = "-120 -168 240 336") {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" preserveAspectRatio="none">${body}</svg>`;
}
function url(data) {
  return (
    'url("data:image/svg+xml,' +
    data
      .trim()
      .replace(/[\n\r]+/g, " ")
      .replaceAll("%", "%25")
      .replaceAll("#", "%23")
      .replaceAll('"', "'")
      .replaceAll("<", "%3C")
      .replaceAll(">", "%3E") +
    '")'
  );
}
function plate(filename) {
  return readFileSync(join(__dirname, filename + ".svg"), "utf8");
}
function court(code) {
  // CC0, Adrian Kennard. Retain both halves and their suit details. Remove
  // only the outer sheet and small print indexes. New indexes are in CSS.
  const data = plate("courts/" + code);
  const sheet = data
    .split("</defs>")[1]
    .replace(/^<rect .*?<\/rect>/, "")
    .replace(/<use xlink:href="#..." height="(?:32|26\.769)" .*?<\/use>/g, "")
    .replace("</svg>", "");
  const print =
    data.slice(data.indexOf("<defs>"), data.indexOf("</defs>") + 7) +
    `<g transform="scale(.817 .995)">${sheet}</g>`;
  return svg(
    print
      .replaceAll("xlink:href", "href")
      .replaceAll("#44F", "#174580")
      .replaceAll("#FC4", "#f3bd44")
      .replaceAll('"red"', '"' + vermilion + '"')
      .replaceAll('"black"', '"' + ink + '"')
      .replace(/(\d+\.\d{2})\d+/g, "$1"),
  );
}
function pips(s, n) {
  const loc = [];
  const pair = (y) => loc.push([-38, y], [38, y]);
  if (n === 14) {
    if (s === "S") return plate("ace");
    loc.push([0, 0]);
  } else if (n <= 3) {
    loc.push([0, -104], [0, 104]);
  } else if (n <= 8) {
    pair(-108);
    pair(108);
    if (n >= 6) pair(0);
    if (n >= 7) loc.push([0, -54]);
    if (n === 8) loc.push([0, 54]);
  } else {
    for (const y of [-111, -37, 37, 111]) pair(y);
    if (n === 10) loc.push([0, -74], [0, 74]);
  }
  if ([3, 5, 9].includes(n)) loc.push([0, 0]);
  const size = n === 14 ? 114 : n <= 3 ? 65 : n <= 6 ? 54 : 49;
  return svg(
    `<defs><g id="pip">${suit(s)}</g></defs>` +
      loc
        .map(
          ([x, y]) =>
            `<use href="#pip" transform="translate(${x} ${y}) rotate(${y > 0 ? 180 : 0}) scale(${size / 100}) translate(-50 -50)"/>`,
        )
        .join(""),
  );
}
function press() {
  const css = [
    "/* Court art CC0 • Adrian Kennard • https://www.me.uk/cards/ */",
  ];
  for (const s of "SHCD") {
    const classes = [];
    for (let n = 2; n <= 14; n++) {
      const code = rankName(n) + s;
      classes.push(".xj-" + code);
      const print = n >= 11 && n <= 13 ? court(code) : pips(s, n);
      css.push(`.xj-${code}{--plate:${url(print)}}`);
    }
    css.push(
      `${classes.join(",")}{--suit:${url(svg(suit(s), "0 0 100 100"))}}`,
    );
  }
  for (const [name, file] of [
    ["xj-RJ", "sun"],
    ["xj-BJ", "moon"],
    ["card.back", "back"],
  ])
    css.push(`.${name}{--plate:${url(plate(file))}}`);
  return css.join("\n") + "\r\n";
}
module.exports = press;
