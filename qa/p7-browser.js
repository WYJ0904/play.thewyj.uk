// Node 24. No credentials or raw wire captures are written to evidence.
// node qa/p7-browser.js [http://127.0.0.1:8787] [all|dd|mah|poker]
// The QR decoder is an independent QA tool only, never loaded by the game.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { setTimeout: delay } = require("node:timers/promises");
const [origin = "http://127.0.0.1:8787", suite = "all"] = process.argv.slice(2);
const allowed = [
  "http://127.0.0.1:8787",
  "https://p7.play-thewyj-uk.pages.dev",
];
const games = ["dd", "poker", "mah"];
const desktop = { width: 1366, height: 768 },
  landscape = { width: 892, height: 412 };
let stage = "arguments",
  output,
  jsQR,
  PNG;
function check(ok, label) {
  if (!ok) throw Object.assign(Error(label), { safe: label });
}
async function until(predicate, label, timeout = 15000) {
  const end = Date.now() + timeout;
  while (!predicate()) {
    check(Date.now() < end, label);
    await delay(40);
  }
}

async function peer(browser, game, touch, issues) {
  const viewport = touch ? landscape : desktop;
  const context = await browser.newContext({
    viewport,
    isMobile: touch,
    hasTouch: touch,
    deviceScaleFactor: 1,
    locale: "zh-CN",
    ...(!touch ? { recordVideo: { dir: output, size: viewport } } : {}),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(50000);
  const c = { page, context, touch, frames: 0, opens: 0, moves: 0, credits: 0 };
  page.on("pageerror", () => issues.push("uncaught page error"));
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (/^https?:$/.test(u.protocol) && u.origin !== origin)
      issues.push("cross-origin request");
  });
  page.on("response", (res) => {
    const u = new URL(res.url());
    if (
      u.pathname.startsWith("/api/") &&
      (res.fromServiceWorker() ||
        !res.ok() ||
        !res.headers()["cache-control"]?.includes("no-store"))
    )
      issues.push(
        stage +
          " " +
          (touch ? "landscape" : "desktop") +
          " API " +
          u.pathname.split("/")[2] +
          " HTTP " +
          res.status() +
          " SW=" +
          res.fromServiceWorker() +
          " private=" +
          !!res.headers()["cache-control"]?.includes("no-store"),
      );
  });
  page.on("websocket", (ws) => {
    if (!ws.url().startsWith(origin.replace(/^http/, "ws") + "/api/room/")) {
      issues.push("unexpected websocket");
      return;
    }
    c.opens++;
    ws.on("framereceived", ({ payload }) => {
      c.frames++;
      try {
        const p = JSON.parse(payload);
        if (
          /"(seed|deck|wall|dead|rng|snapshot|journal|guest|token|samples|lease|recovery|claims|userId|cookie)"\s*:/i.test(
            payload,
          )
        )
          issues.push("private field in frame");
        if (p.type === "error") issues.push("command rejected");
        if (p.type === "hint") c.hint = p;
        if (p.type === "credit") c.credits++;
        if (p.type !== "state") return;
        if (p.view) {
          const v = p.view;
          if (
            v.seat !== p.seat ||
            v.hand.length !== v.players[p.seat].count ||
            v.players.some((x) => x.hand || x.cards || (!v.done && x.shown)) ||
            (v.game === "dd" && v.landlord < 0 && v.bottom.length) ||
            (v.game === "poker" &&
              v.board.length !==
                { pre: 0, flop: 3, turn: 4, river: 5 }[v.phase])
          )
            issues.push("invalid seat projection");
          if (c.last?.view && p.revision < c.last.revision)
            issues.push("revision decreased");
        }
        c.last = p;
      } catch {
        issues.push("invalid websocket message");
      }
    });
  });
  c.click = async (sel) => {
    stage = game + (touch ? " landscape " : " desktop ") + sel;
    const loc = page.locator(sel);
    await (touch ? loc.tap() : loc.click());
  };
  c.button = (key) => c.click("[data-online=" + key + "]");
  c.shot = async (label) => {
    const ok = await page.evaluate(() => {
      const el = document.documentElement;
      const fits = (e) => {
        const r = e.getBoundingClientRect();
        return (
          r.width > 0 &&
          r.height > 0 &&
          r.left >= -1 &&
          r.top >= -1 &&
          r.right <= innerWidth + 1 &&
          r.bottom <= innerHeight + 1
        );
      };
      return (
        el.scrollWidth <= innerWidth + 1 &&
        el.scrollHeight <= innerHeight + 1 &&
        [
          ...document.querySelectorAll(
            ".round-live > header button.tool, .round-live .live-seat, .round-live .bottom button, .round-tabs button",
          ),
        ].every(fits)
      );
    });
    check(ok, "viewport overflow: " + label);
    const file =
      game + "-" + (touch ? "landscape" : "desktop") + "-" + label + ".png";
    await page.screenshot({ path: path.join(output, file) });
  };
  return c;
}
async function setup(host, guest, game, n) {
  const p = host.page;
  await p.goto(origin + "/", { waitUntil: "domcontentloaded" });
  check((await p.title()) === "Round 闲局", "document branding");
  await p.locator("[data-online=friend]").waitFor();
  await host.shot("lobby");
  await host.button("friend");
  const select = (k, value) => p.selectOption("select[name=" + k + "]", value);
  await select("game", game);
  if (game === "poker") await select("n", String(n));
  for (let i = 2; i < n; i++) {
    await select("kind-" + i, "bot");
    await select("difficulty-" + i, i === 2 ? "hard" : "easy");
    await select("style-" + i, i === 2 ? "attack" : "safe");
  }
  if (game === "poker") await p.uncheck("input[name=hints]");
  await host.shot("settings");
  await host.button("create");
  stage = game + ": QR";
  const qr = p.locator(".round-invite svg");
  await qr.waitFor();
  const { data, width, height } = PNG.sync.read(await qr.screenshot());
  const invite = jsQR(new Uint8ClampedArray(data), width, height)?.data;
  const code = await p.locator(".round-invite strong").textContent();
  check(
    /^[A-HJ-NP-Z2-9]{6}$/.test(code) && invite === origin + "/?join=" + code,
    "QR differs from room code",
  );
  stage = game + ": join";
  const manual = game === "poker";
  await guest.page.goto(manual ? origin + "/" : invite, {
    waitUntil: "domcontentloaded",
  });
  const input = guest.page.locator("input[name=room]");
  if (manual) {
    await guest.button("friend");
    await input.fill(code.toLowerCase());
  } else {
    check(
      (await input.inputValue()) === code &&
        !guest.page.url().includes("?join="),
      "invitation landing",
    );
  }
  await guest.shot("invite");
  await guest.button("join");
  await guest.page.locator("[data-online=ready]").waitFor();
  check(
    await p.locator("[data-online=start]").isDisabled(),
    "started before ready",
  );
  await guest.button("ready");
  await host.button("start");
  await until(() => host.last?.view && guest.last?.view, "opening frame");
  const { config, members } = host.last;
  check(
    host.last.matchId === guest.last.matchId &&
      host.last.seat === 0 &&
      guest.last.seat === 1 &&
      config.game === game &&
      config.n === n &&
      config.timed &&
      config.hints === !manual &&
      members[2].difficulty === "hard" &&
      members[2].style === "attack" &&
      (n < 4 ||
        (members[3].difficulty === "easy" && members[3].style === "safe")),
    "room settings or seats changed",
  );
}
async function table(c, n) {
  await c.page.locator(".round-live .bottom[aria-busy=false]").waitFor();
  await c.page
    .locator(".round-live .live-seat")
    .nth(n - 1)
    .waitFor();
  check(
    (await c.page.locator(".live-seat[aria-label^=真人]").count()) === 2 &&
      (await c.page.locator(".live-seat[aria-label^=算法]").count()) === n - 2,
    "seat identity UI",
  );
}
async function act(c, game) {
  const { view: v, revision } = c.last;
  const move = (cmd, arg) =>
    c.click(
      ".bottom[aria-busy=false] [data-cmd=" +
        cmd +
        "]" +
        (arg == null ? "" : '[data-arg="' + arg + '"]'),
    );
  if (game === "poker") {
    await c.page.locator(".bottom [data-cmd=call]").waitFor();
    check(
      !(await c.page.locator(".bottom [data-cmd=hint]:visible").count()),
      "disabled hints visible",
    );
    await move("call");
  } else if (v.legal.bids) await move("bid", 3);
  else if (v.legal.type)
    await move("respond", v.legal.type === "ron" ? "ron" : "pass");
  else {
    await move("hint");
    await until(() => c.hint?.revision === revision, "hint response");
    const { type, arg } = c.hint.action;
    await move(type, ["ankan", "kakan"].includes(type) ? arg : undefined);
  }
  await until(() => c.last.revision > revision, "action not acknowledged");
  c.moves++;
}

async function round(browser, game) {
  const issues = [],
    n = game === "mah" ? 4 : 3,
    start = Date.now();
  stage = game + ": lobby";
  const pair = await Promise.all(
    [false, true].map((touch) => peer(browser, game, touch, issues)),
  );
  const [host, guest] = pair;
  const video = host.page.video();
  try {
    await setup(host, guest, game, n);
    stage = game + ": rendering";
    await Promise.all(
      pair.map(async (c) => {
        await table(c, n);
        await c.shot("table");
      }),
    );
    stage = game + ": phrase";
    await guest.click(".round-chat");
    await guest.click('[data-phrase="5"]');
    await host.page
      .locator(".round-bubble")
      .filter({ hasText: "别急，好戏还在后面。" })
      .waitFor();
    await host.shot("phrase");
    // Reload after a transition to a human turn. An authoritative snapshot
    // must restore the same player, hand and revision without autoplay.
    stage = game + ": reconnect";
    await until(() => pair.some((c) => c.last.view.legal), "first human turn");
    const before = guest.last;
    guest.last = null;
    await guest.page.reload({ waitUntil: "domcontentloaded" });
    await until(() => guest.opens > 1 && guest.last?.view, "reconnection");
    check(
      guest.last.matchId === before.matchId &&
        guest.last.seat === before.seat &&
        guest.last.revision === before.revision &&
        JSON.stringify(guest.last.view.hand) ===
          JSON.stringify(before.view.hand),
      "reconnected state differs",
    );
    await table(guest, n);
    await guest.shot("reconnected");
    const finish = game === "dd";
    while (
      finish ? host.last.status !== "finished" : pair.some((c) => !c.moves)
    ) {
      stage = game + ": actions " + pair.map((c) => c.moves).join("/");
      check(Date.now() - start < 240000, "overall timeout");
      check(!issues.length, issues[0]);
      await until(
        () =>
          pair.every((c) => c.last.revision === host.last.revision) &&
          (host.last.status === "finished" ||
            pair.some((c) => c.last.view.legal)),
        "human turn",
      );
      if (host.last.status === "finished") break;
      const actor = pair.find((c) => c.last.view.legal);
      await act(actor, game);
    }
    check(
      pair.every((c) => c.moves > 0),
      "missing player action",
    );
    if (finish) {
      stage = game + ": result";
      await until(
        () =>
          pair.every(
            (c) =>
              c.last.status === "finished" &&
              c.last.revision === host.last.revision &&
              c.credits > 0,
          ),
        "settlement and XP acknowledgement",
      );
      for (const c of pair) {
        await c.page.locator("dialog[open][data-page=result]").waitFor();
        await c.shot("result");
        const { last, landlord } = c.last.view;
        const win = (last === landlord) === (c.last.seat === landlord);
        c.xp = win ? 32 : 16;
        await c.click("dialog[open][data-page=result] [data-cmd=home]");
        await c.page
          .locator(".round-xp")
          .filter({ hasText: c.xp + "/100 XP" })
          .waitFor();
      }
    }
    check(!issues.length, issues[0]);
    return {
      game,
      mode: host.last.config.mode,
      players: 2,
      bots: n - 2,
      invite: game === "poker" ? "input" : "decoded URL",
      qr: true,
      reconnected: true,
      phrase: true,
      finished: finish,
      actions: pair.map((c) => c.moves),
      revision: host.last.revision,
      frames: pair.map((c) => c.frames),
      credits: pair.map((c) => c.credits),
      ...(finish ? { xp: pair.map((c) => c.xp) } : {}),
      elapsedMs: Date.now() - start,
    };
  } finally {
    await Promise.all(pair.map((c) => c.context.close()));
    await video.saveAs(path.join(output, game + ".webm"));
    await video.delete();
  }
}

async function main() {
  check(
    allowed.includes(origin) && [...games, "all"].includes(suite),
    "Only local or isolated preview is allowed; choose all, dd, poker or mah.",
  );
  try {
    jsQR = require("../evidence/tools/node_modules/jsqr");
    ({ PNG } = require("../evidence/tools/node_modules/pngjs"));
  } catch {
    check(
      false,
      "Run npm install --prefix evidence/tools --ignore-scripts --no-audit --no-fund jsqr@1.4.0 pngjs@7.0.0",
    );
  }
  output = path.join(
    "evidence",
    "p7-browser",
    new Date().toISOString().replace(/[:.]/g, "-") + "-" + suite,
  );
  fs.mkdirSync(output, { recursive: true });
  console.log(output);
  const browser = await chromium.launch({ channel: "chromium" });
  const results = [];
  try {
    for (const game of suite === "all" ? games : [suite]) {
      const row = await round(browser, game);
      results.push(row);
      fs.writeFileSync(
        path.join(output, "report.json"),
        JSON.stringify({ origin, desktop, landscape, results }, null, 2),
      );
      console.log(row);
    }
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  // Avoid printing URLs, credentials, frame contents or page text on failure.
  console.error(stage, e.safe || e.name);
  process.exitCode = 1;
});
