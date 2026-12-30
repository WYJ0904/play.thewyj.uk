"use strict";
const os = require("node:os");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { describe, interval } = require("./stats");

function environment() {
  const cpus = os.cpus();
  return {
    start: new Date(),
    os: [os.platform(), os.release(), os.arch()],
    cpu: cpus[0].model,
    logicalCpus: cpus.length,
    memoryBytes: os.totalmem(),
    node: process.version,
    htmlSha256: createHash("sha256")
      .update(fs.readFileSync("dist/index.html"))
      .digest("hex"),
    otherLoad:
      "See system-wide CPU time and free memory samples. Power and thermals unmeasured.",
  };
}

function loadMeter() {
  const read = () => {
    let total = 0,
      idle = 0;
    for (const { times } of os.cpus()) {
      idle += times.idle;
      for (const value of Object.values(times)) total += value;
    }
    return { total, idle };
  };
  let last = read();
  return () => {
    const current = read(),
      elapsed = current.total - last.total;
    const busy = elapsed ? 1 - (current.idle - last.idle) / elapsed : null;
    last = current;
    return {
      at: new Date(),
      systemBusyFraction: busy,
      freeBytes: os.freemem(),
    };
  };
}

function summary(values) {
  return { ...describe(values), ci95: interval(values).ci95 };
}

// One context per trial. Never clear or open the user's browser profile.
async function session(browser, row, work) {
  const context = await browser.newContext({
    viewport: row.viewport,
    hasTouch: row.touch,
    isMobile: row.touch,
    offline: true,
    deviceScaleFactor: 1,
  });
  try {
    const p = await context.newPage();
    watch(p, row);
    await work(p);
    if (row.errors.length) throw Error(row.errors.join("\n"));
  } finally {
    await context.close();
  }
}

function watch(p, row) {
  p.setDefaultTimeout(10000);
  p.on("pageerror", (e) => row.errors.push(e.stack));
  p.on("console", (m) => {
    if (m.type() === "error") row.errors.push(m.text());
  });
  p.on("request", (r) => {
    if (/^https?:/.test(r.url())) row.errors.push(r.url());
  });
}

// Retain aggregate counts, never source objects or PCM data.
function audioMonitor() {
  let started = 0,
    ended = 0,
    context;
  const proto = AudioBufferSourceNode.prototype,
    start = proto.start;
  proto.start = function (...args) {
    const result = start.apply(this, args);
    context = this.context;
    started++;
    this.addEventListener("ended", () => ended++, { once: true });
    return result;
  };
  window.qaAudio = () => ({
    state: context?.state,
    seconds: context?.currentTime,
    started,
    active: started - ended,
  });
}

// Aggregate counts only. No journals, player data, or undealt cards leave the browser.
async function stored() {
  const read = (r) =>
    new Promise((resolve, reject) => {
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  const db = await read(indexedDB.open("xianju.p4"));
  try {
    const names = ["active", "history", "results"];
    const tx = db.transaction(names);
    const counts = await Promise.all(
      names.map((name) => read(tx.objectStore(name).count())),
    );
    return Object.fromEntries(names.map((name, i) => [name, counts[i]]));
  } finally {
    db.close();
  }
}

module.exports = {
  environment,
  loadMeter,
  summary,
  session,
  watch,
  audioMonitor,
  stored,
};
