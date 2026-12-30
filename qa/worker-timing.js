"use strict";
const { a, levels } = require("./common");
const { file, input } = require("./web");
const { session, summary, loadMeter } = require("./performance");

// Browser clock, microseconds. Match each post to its dispatch by trace ID,
// then the nested reply on the same worker thread. No worker code, payload,
// runner timeout or user command is replaced.
function pair(events) {
  const dispatch = new Map(
    events.filter((e) => e.name === "HandlePostMessage").map((e) => [e.id, e]),
  );
  const messages = events
    .filter((e) => e.name === "SchedulePostMessage" && dispatch.has(e.id))
    .map((send) => ({ send, receive: dispatch.get(send.id) }))
    .filter(({ send, receive }) => send.thread !== receive.thread)
    .sort((a, b) => a.send.ts - b.send.ts);
  const trials = [];
  for (const { send, receive } of messages) {
    const reply = messages.find(
      (m) =>
        m.send.thread === receive.thread &&
        m.receive.thread === send.thread &&
        m.send.ts >= receive.ts &&
        m.send.ts <= receive.ts + receive.dur,
    );
    if (!reply) continue;
    const result = reply.receive;
    a.ok(send.ts <= receive.ts && reply.send.ts <= result.ts);
    trials.push({
      request: send.id,
      response: reply.send.id,
      queueMs: (receive.ts - send.ts) / 1000,
      computeMs: (reply.send.ts - receive.ts) / 1000,
      returnMs: (result.ts - reply.send.ts) / 1000,
      roundTripMs: (result.ts - send.ts) / 1000,
    });
  }
  return trials;
}

async function probe(browser, p, row) {
  const hit = input(p, false),
    load = loadMeter();
  await p.goto(file);
  await hit("settings");
  await hit("motion", "off");
  await hit("close");
  await hit("level", row.difficulty);
  await hit("enter", row.game);
  a.equal(
    await p
      .locator("dialog[open] [data-cmd=level][aria-pressed=true]")
      .getAttribute("data-arg"),
    row.difficulty,
  );
  await hit("start", { mah: 4, poker: 2, dd: 0 }[row.game]);
  if (row.game === "dd") await hit("bid", 3);
  await p.locator(".bottom [data-cmd=hint]:enabled").waitFor();
  a.equal(p.workers().length, 0);
  const cdp = await browser.newBrowserCDPSession();
  row.events = [];
  cdp.on("Tracing.dataCollected", ({ value }) => {
    for (const { ts, dur, tid, pid, name, args } of value) {
      const id = args?.data?.traceId;
      if (id && ["SchedulePostMessage", "HandlePostMessage"].includes(name))
        row.events.push({ name, thread: pid + "/" + tid, id, ts, dur });
    }
  });
  try {
    await cdp.send("Tracing.start", {
      categories: "devtools.timeline,disabled-by-default-devtools.timeline",
    });
    try {
      for (let i = -5; i < 30; i++) {
        await hit("hint");
        await p.locator(".bottom[aria-busy=false]").waitFor();
        a.equal(
          p.workers().length,
          1,
          "unexpected worker cancellation/fallback",
        );
        a.doesNotMatch(await p.locator(".prompt").innerText(), /计算中断/);
      }
    } finally {
      const done = new Promise((resolve) =>
        cdp.once("Tracing.tracingComplete", resolve),
      );
      await cdp.send("Tracing.end");
      const result = await done;
      a.ok(!result.dataLossOccurred);
    }
  } finally {
    await cdp.detach();
  }
  const data = pair(row.events);
  a.equal(data.length, 35);
  row.warmup = data.slice(0, 5);
  row.samples = data.slice(5);
  for (const k of ["queueMs", "computeMs", "returnMs", "roundTripMs"])
    row[k] = summary(row.samples.map((s) => s[k]));
  row.load = load();
}

async function measure(browser, run) {
  for (const game of ["mah", "poker", "dd"])
    for (const difficulty of levels)
      await run(
        "worker-" + game + "-" + difficulty,
        {
          game,
          difficulty,
          touch: false,
          viewport: { width: 1440, height: 900 },
          method:
            "5 warmups including cold start, then 30 hints on one opening. East, heads-up cash, or 20-card landlord. CDP scheduled post to worker dispatch (includes delivery/startup), handler to reply (includes message overhead), reply to UI dispatch (includes queue). Timings with tracing enabled.",
        },
        (row) => session(browser, row, (p) => probe(browser, p, row)),
      );
}

module.exports = { measure };
