"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const { buildSync } = require("esbuild");
const dir = path.resolve(__dirname, "../../dist/p3");
fs.mkdirSync(dir, { recursive: true });
const js = buildSync({
  entryPoints: [path.join(__dirname, "demo.js")],
  bundle: true,
  write: false,
  loader: { ".mp3": "base64" },
}).outputFiles[0].text;
const html = fs
  .readFileSync(path.join(__dirname, "index.html"), "utf8")
  .replace("/*CSS*/", () =>
    fs.readFileSync(path.join(__dirname, "demo.css"), "utf8"),
  )
  .replace("/*JS*/", () => js);
fs.writeFileSync(path.join(dir, "index.html"), html);
console.log(path.join(dir, "index.html"), Buffer.byteLength(html));
