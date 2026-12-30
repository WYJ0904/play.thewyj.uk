const http = require("node:http"),
  fs = require("node:fs");
const types = {
  "sw.js": "application/javascript",
  "manifest.webmanifest": "application/manifest+json",
  "icon-192.png": "image/png",
  "icon-512.png": "image/png",
  "index.html": "text/html",
  "LICENSE-majiang.txt": "text/plain",
};
const server = http.createServer((req, res) => {
  const path = req.url.split("?")[0].slice(1).replace(/\/$/, "");
  if (path === "favicon.ico") {
    res.writeHead(204);
    return res.end();
  }
  const file = [
    "",
    "mahjong",
    "landlord",
    "poker",
    "settings",
    "help",
  ].includes(path)
    ? "index.html"
    : path;
  if (!Object.hasOwn(types, file)) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, {
    "Content-Type": types[file] + "; charset=utf-8",
    "Cache-Control": "no-cache",
  });
  res.end(fs.readFileSync(__dirname + "/dist/" + file));
});
if (require.main === module)
  server.listen(4173, "127.0.0.1", () => console.log("http://127.0.0.1:4173"));
module.exports = server;
