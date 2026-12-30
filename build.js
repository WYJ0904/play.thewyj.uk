const fs = require("node:fs"),
  crypto = require("node:crypto"),
  zlib = require("node:zlib");
const read = (f) => fs.readFileSync(f, "utf8");
const write = (name, data) => fs.writeFileSync("dist/" + name, data);
fs.mkdirSync("dist", { recursive: true });
const worker = require("esbuild").buildSync({
  entryPoints: ["src/p4/worker.js"],
  bundle: true,
  write: false,
  minify: true,
  target: "es2022",
}).outputFiles[0].text;
const script = require("esbuild").buildSync({
  entryPoints: ["src/app.js"],
  define: { WORKER_CODE: JSON.stringify(worker) },
  loader: { ".mp3": "base64" },
  bundle: true,
  write: false,
  charset: "utf8",
  target: "es2022",
  legalComments: "inline",
}).outputFiles[0].text;
const css = [
  "style",
  "table",
  "history",
  "integration",
  "mah-table",
  "card-tables",
  "learn/style",
  "coach",
  "art/deck",
  "art/tiles",
]
  .map((name) => read("src/" + name + ".css"))
  .join("\n")
  .replace("DECK_PLATES", () => require("./src/art/deck/press")())
  .replaceAll("FELT_TEXTURE", texture(false))
  .replace("WOOD_TEXTURE", texture(true));
const license = read("node_modules/@kobalab/majiang-core/LICENSE");
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; worker-src 'self' blob:; manifest-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="theme-color" content="#0070d1">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 32 32%22%3E%3Ctext y=%2227%22 font-size=%2230%22 fill=%22%230070d1%22%3E♣%3C/text%3E%3C/svg%3E"><title>闲局 · 本地棋牌</title><style>${css}</style></head>
<body><main></main><dialog></dialog><!-- @kobalab/majiang-core 1.4.1
${license} --><script>
if(location.protocol!=='file:'){const l=document.createElement("link");l.rel="manifest";l.href="/manifest.webmanifest";document.head.append(l)}
${script.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
write("index.html", html);
write("LICENSE-majiang.txt", license);
function int(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function chunk(type, data) {
  const payload = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([int(data.length), payload, int(zlib.crc32(payload))]);
}
// Bake small, seamless material samples once for the offline build.
function texture(wood) {
  const n = 192,
    raw = Buffer.alloc(n * (n + 1));
  let seed = 97;
  const grain = () => (seed = Math.imul(48271, seed) >>> 0) / 4294967296 - 0.5;
  for (let y = 0; y < n; y++) {
    const band = grain() * 46;
    for (let x = 0; x < n; x++) {
      const phase = (x * 2 * Math.PI) / n;
      const streak = Math.sin(
        (2 * Math.PI * y) / 12 +
          Math.sin(phase) * 2 +
          0.45 * Math.sin(phase * 3 + y * 0.13),
      );
      raw[y * (n + 1) + 1 + x] =
        128 +
        (wood
          ? band + streak * 19 + grain() * 25
          : grain() * 163 + (x % 2 === y % 2 ? 13 : -13));
    }
  }
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk(
      "IHDR",
      Buffer.concat([int(n), int(n), Buffer.from([8, 0, 0, 0, 0])]),
    ),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return "data:image/png;base64," + png.toString("base64");
}
const icons = [192, 512].map((n) => {
  const raw = Buffer.alloc((n * 3 + 1) * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const a = Math.abs(x / n - 0.5),
        b = Math.abs(y / n - 0.5);
      const mark = Math.hypot(Math.min(a, b), Math.max(a, b) - 0.194) < 0.139;
      raw.set(
        mark ? [255, 255, 255] : [0, 112, 209],
        y * (n * 3 + 1) + 1 + x * 3,
      );
    }
  const src = "/icon-" + n + ".png";
  write(
    src.slice(1),
    Buffer.concat([
      Buffer.from("89504e470d0a1a0a", "hex"),
      chunk(
        "IHDR",
        Buffer.concat([int(n), int(n), Buffer.from([8, 2, 0, 0, 0])]),
      ),
      chunk("IDAT", zlib.deflateSync(raw)),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
  return { src, type: "image/png", sizes: n + "x" + n };
});
const manifest = JSON.stringify({
  name: "闲局 · 本地棋牌",
  short_name: "闲局",
  start_url: "/",
  scope: "/",
  display: "standalone",
  theme_color: "#0070d1",
  background_color: "#ffffff",
  icons,
});
write("manifest.webmanifest", manifest);
// Install a consistent snapshot or keep the previous worker active. A change
// to either embedded audio pack or the Worker also changes the shell digest.
const assets = {};
for (const url of [
  "/",
  "/manifest.webmanifest",
  ...icons.map((i) => i.src),
  "/LICENSE-majiang.txt",
]) {
  const file = url === "/" ? "/index.html" : url;
  assets[url] =
    "sha256-" +
    crypto
      .createHash("sha256")
      .update(fs.readFileSync("dist" + file))
      .digest("base64");
}
const sw = read("src/sw.js").replace("ASSET_HASHES", JSON.stringify(assets));
write(
  "sw.js",
  sw.replace(
    "BUILD_ID",
    crypto.createHash("sha256").update(sw).digest("hex").slice(0, 16),
  ),
);
write(
  "_headers",
  "/sw.js\n  Cache-Control: no-cache\n/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n",
);
console.log("dist/index.html", Buffer.byteLength(html), "bytes");
