// Run after npm run build. Writes only a JSON receipt to stdout, outside dist.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const read = (name) => fs.readFileSync(name);
const hash = (bytes, encoding = "hex") =>
  createHash("sha256").update(bytes).digest(encoding);
const pkg = require("../package.json");
const lock = require("../package-lock.json");
assert.equal(pkg.private, true);
assert.equal(pkg.version, lock.version);
assert.deepEqual(pkg.dependencies, {
  "@kobalab/majiang-core": "1.4.1",
  "qrcode-generator": "2.0.4",
});
for (const [name, p] of Object.entries(lock.packages)) {
  if (!name) continue;
  assert.match(p.resolved, /^https:\/\/registry\.npmjs\.org\//, name);
  assert.match(p.integrity, /^sha512-/, name);
  assert.ok(["MIT", "Apache-2.0"].includes(p.license), name);
}

const files = {};
const names = [
  "LICENSE-majiang.txt",
  "_headers",
  "icon-192.png",
  "icon-512.png",
  "index.html",
  "manifest.webmanifest",
  "sw.js",
];
assert.deepEqual(fs.readdirSync("dist").sort(), names);
for (const name of names) {
  const path = "dist/" + name;
  assert.ok(fs.lstatSync(path).isFile(), name);
  const bytes = read(path);
  assert.ok(bytes.length > 0, name);
  files[name] = { size: bytes.length, sha256: hash(bytes) };
}
const html = read("dist/index.html").toString();
assert.match(html, /AI 合成语音/);
assert.match(html, /<title>Round 闲局<\/title>/);
const logo =
  "data:image/svg+xml;base64," +
  read("assets/branding/round-logo.svg").toString("base64");
assert.ok(
  html.includes('<link rel="icon" type="image/svg+xml" href="' + logo + '">'),
);
assert.ok(html.includes("url(" + logo + ")"));
assert.ok(html.includes('["apple-touch-icon","/icon-192.png"]'));
assert.ok(html.includes("Copyright (c) 2009 Kazuhiko Arase"));
assert.ok(
  !/<(?:script|iframe|audio|video|img)\b[^>]*\bsrc=["'](?:https?:)?\/\//i.test(
    html,
  ),
);
const license = read("node_modules/@kobalab/majiang-core/LICENSE");
assert.deepEqual(license, read("docs/MAJIANG-LICENSE.txt"));
assert.deepEqual(license, read("dist/LICENSE-majiang.txt"));
assert.ok(html.includes(license.toString()));
assert.match(
  read("dist/_headers").toString(),
  /\/sw\.js\s+Cache-Control:\s*no-cache/i,
);
assert.match(read("dist/_headers").toString(), /Cache-Control: .*no-transform/i);

// Keep the approved brand, effects, fallback pack and music byte-identical.
const fixed = {
  "assets/branding/round-logo.svg":
    "5582eacfcb200ec1b5d6a9bc29fd7f56c95868e12cc6cb2674ad2046ed1afd44",
  "assets/branding/icon-192.png":
    "d18383ff15058a58c513e82a26744e862dbe71491b6a48edd346d1ca69843393",
  "assets/branding/icon-512.png":
    "f4870a82e3e4ad4053a4c46db86d188f2bb4bc256766eb495ae48fb281ebe83e",
  "src/audio/fx.mp3":
    "45158953fb8fab30eb338a1c183d0984cff6099a35af86dd8f3f2e8c0e324b84",
  "src/audio/fx.json":
    "67bbe2eaafeaebf7553252440f7333eb3ddfa35383dfb59bbc800665e758296e",
  "src/audio/clips.mp3":
    "c1c9a2b3227d904bc861ce8665ddd85cbf1c32fd0ec348db37fa3fde64f0f022",
  "src/audio/clips.json":
    "4e286a4cd53d1238260255caef8b0c26018886facf732306ef471ef3fdbc7c9d",
  "src/audio/lounge.mp3":
    "f65a9800765ffbd1cd20a45a0e1289ba5967c361497ca222bf62b1e8f432a6f0",
  "src/art/deck/CC0-1.0.txt":
    "a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499",
  "src/art/tiles/LICENSE.md":
    "17996c5e7de4cbbc71d0e2db73cb63b0590632cc75be9ab2d885edfae5b9f737",
  "docs/p5-r1/LICENSE-design.txt":
    "6d4bdc9a9cf30e7beb593475fdcdbf29f981ea6bd7923f202866145409f87b44",
  "docs/MAJIANG-LICENSE.txt":
    "db3e80443e9bd0a0dc69cde61d69792c5e1dc6c552cf6e34f376bfab96fe5c75",
};
for (const [path, expected] of Object.entries(fixed)) {
  assert.equal(hash(read(path)), expected, path);
}
const audio = {};
for (const pack of ["fx", "clips", "lounge", "ja", "zh0", "zh4"]) {
  const path = "src/audio/" + pack;
  const data = read(path + ".mp3");
  assert.ok(data.length && html.includes(data.toString("base64")), pack);
  audio[pack] = { sha256: hash(data) };
  if (pack !== "lounge") {
    const json = read(path + ".json");
    audio[pack].index = hash(json);
    audio[pack].count = Object.keys(JSON.parse(json)).length;
  }
}
const manifest = JSON.parse(read("dist/manifest.webmanifest"));
assert.equal(manifest.name, "Round 闲局");
assert.equal(manifest.short_name, "Round 闲局");
assert.equal(manifest.start_url, "/");
assert.equal(manifest.scope, "/");
assert.equal(manifest.display, "standalone");
for (const n of [192, 512]) {
  const src = "/icon-" + n + ".png";
  assert.ok(
    manifest.icons.some((i) => i.src === src && i.sizes === n + "x" + n),
  );
  const icon = read("dist" + src);
  assert.deepEqual(icon, read("assets/branding" + src));
  assert.equal(icon.readUInt32BE(16), n);
  assert.equal(icon.readUInt32BE(20), n);
}
const sw = read("dist/sw.js").toString();
const assets = JSON.parse(sw.match(/const assets = (\{.+\});/)[1]);
const cached = names.filter((name) => !["_headers", "sw.js"].includes(name));
assert.deepEqual(
  Object.keys(assets).sort(),
  cached.map((name) => (name === "index.html" ? "/" : "/" + name)).sort(),
);
for (const [url, sri] of Object.entries(assets)) {
  const file = url === "/" ? "index.html" : url.slice(1);
  assert.equal(sri, "sha256-" + hash(read("dist/" + file), "base64"), file);
}
const cacheID = sw.match(/xianju-([0-9a-f]{16})/)[1];
assert.equal(cacheID, hash(sw.replace(cacheID, "BUILD_ID")).slice(0, 16));
const commit = fs.existsSync(".git")
  ? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
  : null;
if (process.env.GITHUB_ACTIONS === "true") {
  assert.equal(commit, process.env.GITHUB_SHA);
  if (process.env.GITHUB_REF_TYPE === "tag") {
    assert.equal(process.env.GITHUB_REF_NAME, "v" + pkg.version);
  }
}
console.log(
  JSON.stringify(
    {
      commit,
      version: pkg.version,
      node: process.version,
      cacheID,
      lock: hash(read("package-lock.json")),
      audio,
      files,
    },
    null,
    2,
  ),
);
