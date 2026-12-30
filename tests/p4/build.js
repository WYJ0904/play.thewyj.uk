const fs = require("node:fs");
const esbuild = require("esbuild");
const bundle = (entry, define = {}) =>
  esbuild.buildSync({
    entryPoints: [entry],
    bundle: true,
    write: false,
    minify: true,
    define,
    platform: "browser",
  }).outputFiles[0].text;
const html = fs.readFileSync("tests/p4/demo.html", "utf8");
const worker = bundle("src/p4/worker.js");
const code = bundle("tests/p4/demo.js", { WORKER: JSON.stringify(worker) });
fs.mkdirSync("dist", { recursive: true });
fs.writeFileSync(
  "dist/p4.html",
  html.replace("/* bundle */", () => code.replace(/<\/script/gi, "<\\/script")),
);
