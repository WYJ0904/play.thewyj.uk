const { a, G, random } = require("./common");
function dense() {
  const g = new G.Mahjong({ rng: random(1) });
  for (let k = 0; k < 110 && !g.done; k++) {
    if (
      g.wall.length < 7 &&
      g.turn === 0 &&
      g.phase === "discard" &&
      G.sum(g.players.map((p) => p.melds.length)) >= 2 &&
      Math.max(...g.players.map((p) => p.river.length)) >= 18
    )
      return g;
    if (g.phase === "offer")
      a.ok(g.respond(g.offer.type === "ron" ? "pass" : 0));
    else a.ok(g.discard(g.turn, g.legal().discard.at(-1)));
  }
  throw Error("seed 1 no longer reaches dense state");
}
function pots() {
  const g = new G.Poker({ n: 6, rng: random(31) });
  // Six seats with unequal starting stacks, all-in calls. Last two cover the same amount.
  const opening = [30, 60, 100, 120, 200, 200];
  g.players.forEach((p, i) => (p.stack = opening[i] - p.bet));
  for (const i of [3, 4, 5, 0, 1, 2])
    a.ok(g.act(i, i === 3 || i === 4 ? "raise" : "call", opening[i]));
  a.ok(g.done);
  a.deepEqual(
    g.pots.map((p) => p.amount),
    [180, 150, 160, 60, 160],
  );
  return g;
}
// Only the two synthetic layout fixtures use this separate read-only bundle.
// The real app does not accept a test snapshot or import an unverifiable v1 save.
let url;
function fixturePage() {
  const fs = require("node:fs"),
    path = require("node:path");
  const html = fs.readFileSync("dist/index.html", "utf8");
  const file = path.resolve("evidence/visual-fixtures.html");
  const script = require("esbuild").buildSync({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
      const store = require("./src/p4/store");
      const open = store.openStore;
      store.openStore = async () => {
        const db = await open();
        await db.writeSettings({motion:"off"});
        db.load = async slot => {
          const {v,config} = window.qaProjection;
          if (slot !== store.slotFor(config)) return null;
          const table = {
            config,view:()=>structuredClone(v),
            cursor:{matchId:"fixture",handId:1,expectedRevision:0,seat:v.turn},
            events:()=>[],cancel(){},finished:false,
            replay:()=>({length:0}),decide:async()=>null
          };
          return {table,recovered:false,revision:0};
        };
        return db;
      };
      require("./src/app");
    `,
    },
    define: { WORKER_CODE: '""' },
    loader: { ".mp3": "base64" },
    bundle: true,
    write: false,
    charset: "utf8",
    target: "es2022",
  }).outputFiles[0].text;
  a.ok(html.includes("<script>"));
  fs.writeFileSync(
    file,
    html.slice(0, html.indexOf("<script>")) +
      "<script>" +
      script.replace(/<\/script/gi, "<\\/script") +
      "</script></body></html>",
  );
  return require("node:url").pathToFileURL(file).href;
}
async function restore(p, id, g) {
  url ??= fixturePage();
  const v = require("../src/p4/view").project(id, g, 0);
  const config = require("../src/p4/table").settings({ game: id });
  await p.addInitScript(
    (data) => {
      window.qaProjection = data;
    },
    { v, config },
  );
  await p.goto(url + "#/" + { mah: "mahjong", poker: "poker" }[id]);
  await p.locator(".table." + id + " .bottom[aria-busy=false]").waitFor();
}
module.exports = { dense, pots, restore };
