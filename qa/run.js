// Local only. Every child has its own evidence path under a fresh run.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { spawnSync, execFileSync } = require("node:child_process");
const a = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
process.chdir(root);
const groups = {
  base: [
    "rules",
    "tables",
    "handoff",
    "smoke",
    "cases",
    "oracle",
    "privacy",
    "worker",
    "statistics",
  ],
  behavior: ["behavior"],
  probe: ["motion", "fault", "offline", "instrument", "recovery", "restart"],
  r1: [
    "regression",
    "lessons",
    "persistenceBuild",
    "persistence",
    "journeys",
    "speeds",
    "screens",
  ],
  visual: ["visual"],
  offline: ["offline"],
  layouts: ["layout", "interaction", "visual", "safe"],
  legacy: [
    "rules",
    "tables",
    "handoff",
    "smoke",
    "sim",
    "layout",
    "interaction",
    "browser",
    "soak",
  ],
  deep: ["contracts", "matches", "tournament", "privacyAll"],
  strength: ["compare"],
  perf: ["latency", "frames", "endurance"],
  record: ["videoMah", "videoPoker", "videoDD"],
  landscape: ["touchMah", "touchPoker", "touchDD"],
  voices: ["ddVoices"],
  audible: ["soundPoker", "soundDD", "soundMah"],
};
groups.full = [
  ...new Set(
    groups.voices.concat(groups.audible, Object.values(groups).flat()),
  ),
];
groups.instrument = ["instrument"];
groups.dense = ["dense"];
groups.isolation = ["privacyAll"];
groups.contracts = ["contracts"];
groups.fault = ["fault"];
groups.motion = ["motion"];
groups.safe = ["safe"];
const [group = "base", flag] = process.argv.slice(2);
a.ok(Object.hasOwn(groups, group), "Choose " + Object.keys(groups));
const serial = ![
  "base",
  "instrument",
  "behavior",
  "probe",
  "layouts",
  "visual",
  "dense",
  "contracts",
  "fault",
  "motion",
  "safe",
  "isolation",
  "offline",
].includes(group);
if (serial)
  a.equal(flag, "--serial", "Reserve an idle machine before large runs");
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dir = path.resolve("evidence", "p5", stamp + "-" + group);
fs.mkdirSync(path.dirname(dir), { recursive: true });
fs.mkdirSync(dir);
console.log(dir);
const report = {
  group,
  start: new Date(),
  head: git("rev-parse", "HEAD"),
  changes: git("status", "--porcelain"),
  node: process.version,
  os: [os.platform(), os.release(), os.arch(), os.cpus()[0]?.model],
  playwright: require("playwright/package.json").version,
  scope: "Local QA only. No product sign-off.",
  pending: [
    "physical device and listening review",
    "Android Chrome",
    "Samsung Internet",
    "Galaxy S25+",
    "owner acceptance",
  ],
  steps: [],
};
function save() {
  fs.writeFileSync(
    path.join(dir, "summary.json"),
    JSON.stringify(report, null, 2),
  );
  fs.writeFileSync(
    path.join(dir, "summary.md"),
    [
      "# 闲局本地检测",
      report.head,
      report.scope,
      "待人工确认 " + report.pending.join(" / "),
      "",
      "| 检测 | 状态 | 秒 | 日志 |",
      "|---|---|---:|---|",
      ...report.steps.map(
        (x) =>
          "| " +
          [x.key, x.status, x.seconds, "[日志](" + x.key + ".log)"].join(
            " | ",
          ) +
          " |",
      ),
    ].join("\n"),
  );
}
const suites = new Set([
  "regression",
  "lessons",
  "rules",
  "tables",
  "cases",
  "oracle",
  "privacy",
  "worker",
  "statistics",
  "matches",
  "contracts",
  "tournament",
  "privacyAll",
]);
const browsers = new Set([
  ...groups.r1,
  ...groups.audible,
  ...groups.voices,
  "recovery",
  "restart",
  "safe",
  "motion",
  "instrument",
  "offline",
  "fault",
  "dense",
  "layout",
  "interaction",
  "visual",
  "browser",
  "soak",
  "frames",
  "endurance",
  "videoMah",
  "videoPoker",
  "videoDD",
  "touchMah",
  "touchPoker",
  "touchDD",
]);
function verify(key, log, counts) {
  const json = (f) =>
    JSON.parse(fs.readFileSync(path.join(dir, "evidence", f + ".json")));
  if (suites.has(key)) {
    a.ok(
      counts.tests >=
        ({
          rules: 35,
          tables: 6,
          regression: 146,
          lessons: 2,
          matches: 7,
          tournament: 11,
          cases: 25,
          contracts: 12,
          worker: 5,
        }[key] || 1),
    );
    a.equal(counts.tests, counts.pass + counts.skipped);
    a.equal(counts.fail + counts.todo + counts.cancelled, 0);
    if (counts.skipped) {
      a.ok(["contracts", "tournament"].includes(key));
      return "PENDING";
    }
  }
  if (["smoke", "handoff"].includes(key)) {
    const data = JSON.parse(log);
    a.equal(new Set(data.map((x) => x.game)).size, 3);
    for (const row of data) {
      a.ok(row.passed >= 100);
      a.equal(row.failed, 0);
      a.deepEqual(row.errors, []);
    }
  }
  if (key === "compare") {
    const result = json("compare");
    a.equal(result.engine, "P4");
    a.equal(result.trials, 22000);
    a.equal(result.results.length, 5);
    for (const cohort of result.results) {
      a.equal(cohort.rows.length, 200);
      a.equal(cohort.stats.length, 5);
      cohort.rows.forEach((r, i) => a.equal(r.seed, 0x5ac20000 + i));
    }
  }
  if (key === "ddVoices") {
    const v = json("dd-voices/report");
    a.equal(v.head, report.head);
    a.equal(v.html, report.html);
    a.equal(v.status, "PASS");
    a.equal(v.matrix.length, 66);
    a.equal(v.captures.length, 5);
    a.deepEqual(v.errors, []);
  }
  if (key === "restart") {
    const restart = json("restart");
    a.equal(restart.after, report.html);
    a.equal(restart.pass, true);
    if (process.env.P5_PREVIOUS_DIST) a.equal(restart.baseline, "70aadb9");
  }
  if (key === "recovery") {
    const cases = json(key).cases;
    a.equal(cases.length, 14);
    for (const r of cases) a.equal(r.status, "PASS");
  }
  if (key === "sim") {
    const data = json("simulation");
    a.ok(data.N >= 1000);
    a.deepEqual(data.results.map((x) => x.id).sort(), ["dd", "mah", "poker"]);
    for (const r of data.results) {
      a.deepEqual(r.failed, []);
      for (const d of ["easy", "normal", "hard"]) a.ok(r.levels[d] >= 333);
      a.equal(
        Object.values(r.levels).reduce((x, y) => x + y),
        data.N,
      );
    }
  }
  if (key === "soak" || key === "endurance") {
    const data = json("soak");
    a.ok(data.duration >= (key === "soak" ? 240000 : 1800000));
    a.ok(data.samples.length >= 16);
    for (const id of ["mah", "dd", "poker"]) a.ok(data.rounds[id] > 0);
  }
  if (key === "layout") {
    const r = json("layout");
    a.ok(new Set(r.map((x) => [x.id, x.width, x.height].join())).size >= 15);
    a.ok(r.every((x) => x.y <= 2));
  }
  if (key === "interaction") a.ok(json("tables/interaction").length >= 2);
  if (["motion", "fault", "visual", "dense", "safe"].includes(key)) {
    const rows = json(key === "dense" ? "visual" : key).cases;
    const total = { visual: 21, dense: 7, safe: 6 }[key] ?? 3;
    a.equal(new Set(rows.map((r) => r.label)).size, total);
    a.equal(rows.length, total);
    for (const r of rows) {
      a.deepEqual(r.errors, []);
      a.equal(r.status, r.pending ? "PENDING" : "PASS");
    }
  }
  if (key === "browser") {
    const r = json("browser");
    a.ok(r.standalone);
    a.equal(
      new Set(
        r.results
          .filter((x) => x.moves > 0 && x.offline)
          .map((x) => x.name + x.id),
      ).size,
      6,
    );
  }
  if (
    ["frames", "visual", "dense"].includes(key) &&
    json(key === "dense" ? "visual" : key).cases.some((x) => x.pending)
  )
    return "PENDING";
  if (["behavior", "compare"].includes(key) && json(key).pending.length)
    return "PENDING";
  return "PASS";
}
const tests =
  "rules tables p2 p3/unit p4/core p4/ranks p4/tournament integration/facts integration/runner integration/timeline integration/history r1/mah r1/cards r1/audio r1/playback integration/offline".split(
    " ",
  );
function run(key) {
  const audible = {
    soundMah: "mah-actions",
    soundPoker: "desktop-poker",
    soundDD: "desktop-dd",
  }[key];
  const video = {
    touchMah: "mah",
    touchPoker: "poker",
    touchDD: "dd",
    videoMah: "mah",
    videoPoker: "poker",
    videoDD: "dd",
  }[key];
  const file =
    {
      build: "build.js",
      ddVoices: "qa/dd-voices.js",
      lessons: "tests/r1/lessons.js",
      persistenceBuild: "tests/p4/build.js",
      persistence: "tests/p4/browser.js",
      journeys: "tests/integration/journeys.js",
      speeds: "tests/integration/speeds.js",
      screens: "tests/r1/screens.js",
      handoff: "card-table-handoff/tests/smoke.js",
      endurance: "tests/soak.js",
      privacyAll: "qa/privacy.js",
      dense: "qa/visual.js",
    }[key] ||
    (video
      ? "tests/record.js"
      : ([
          "rules",
          "tables",
          "smoke",
          "sim",
          "browser",
          "layout",
          "interaction",
          "soak",
        ].includes(key)
          ? "tests/"
          : "qa/") +
        key +
        ".js");
  const args = [
    ...(suites.has(key) ? ["--test", "--test-reporter=tap"] : []),
    ...(key === "sim" ? ["--expose-gc"] : []),
    ...(key === "regression"
      ? [
          "--test-concurrency=1",
          ...tests.map((f) => path.resolve(dir, "tests/" + f + ".js")),
        ]
      : audible
        ? [path.resolve(dir, "tests/r1/films.js"), audible, "--deliver"]
        : [path.resolve(dir, file)]),
    ...(video ? [video] : []),
    ...(key === "ddVoices" ? ["evidence/dd-voices"] : []),
  ];
  const start = Date.now(),
    row = { key, args, status: "FAIL" };
  console.log(">", key);
  const out = spawnSync(process.execPath, args, {
    encoding: "utf8",
    cwd: dir,
    maxBuffer: 32000000,
    timeout:
      key === "frames"
        ? 5400000
        : key === "compare"
          ? 86400000
          : key === "endurance"
            ? 2100000
            : key === "tournament" || key === "matches"
              ? 7200000
              : 1200000,
    env: {
      ...process.env,
      XIANJU_EVIDENCE: path.join(dir, "evidence"),
      HANDS: "1000",
      SOAK_MS: key === "endurance" ? "1800000" : "240000",
      P5_VIEW: key.startsWith("touch") ? "landscape" : "desktop",
      P5_SERIAL: "1",
      P5_DENSE: key === "dense" ? "1" : "0",
      P5_ALL: key === "privacyAll" ? "1" : "0",
      FORCE_COLOR: "0",
    },
  });
  const log = (out.stdout || "") + (out.stderr || "");
  row.exit = out.status;
  row.seconds = (Date.now() - start) / 1000;
  fs.writeFileSync(path.join(dir, key + ".log"), log);
  try {
    if (out.error) throw out.error;
    if (suites.has(key))
      row.tests = Object.fromEntries(
        [
          ...log.matchAll(
            /^# (tests|pass|fail|skipped|todo|cancelled) (\d+)/gm,
          ),
        ].map((m) => [m[1], +m[2]]),
      );
    a.equal(out.status, 0, String(out.signal || "child failed"));
    row.status = verify(key, log, row.tests);
  } catch (e) {
    row.reason = e.message;
    fs.appendFileSync(path.join(dir, key + ".log"), "\n" + e.stack);
  }
  if (row.status === "FAIL") process.exitCode = 1;
  if (row.status === "PENDING" && !process.exitCode) process.exitCode = 2;
  console.log(row.status, row.seconds);
  report.steps.push(row);
  save();
  return row.status;
}
const lock = path.join(
  git("rev-parse", "--path-format=absolute", "--git-common-dir"),
  "p5-serial.lock",
);
fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, dir }), {
  flag: "wx",
});
try {
  fs.mkdirSync(path.join(dir, "evidence"));
  fs.mkdirSync(path.join(dir, "docs/p4"), { recursive: true });
  fs.copyFileSync(
    "docs/MAJIANG-LICENSE.txt",
    path.join(dir, "docs/MAJIANG-LICENSE.txt"),
  );
  // Take one fixed source snapshot. Browser and Node tests use those same
  // files, including serve.js whose asset path is relative to __dirname.
  // Builds and recordings never replace the player's dist or other runs.
  for (const input of [
    "src",
    "tests",
    "qa",
    "demo",
    "card-table-handoff",
    "build.js",
    "serve.js",
    "package.json",
    "package-lock.json",
  ])
    fs.cpSync(input, path.join(dir, input), { recursive: true });
  if (groups[group].some((x) => browsers.has(x))) {
    // Resolve at the same relative path so esbuild module labels (and the
    // resulting service worker snapshot digest) match a normal build.
    for (const part of ["LICENSE", "lib", "package.json"]) {
      const source = "node_modules/@kobalab/majiang-core/" + part;
      fs.cpSync(source, path.join(dir, source), { recursive: true });
    }
    if (run("build") !== "PASS") throw Error("Build required");
    report.html = require("node:crypto")
      .createHash("sha256")
      .update(fs.readFileSync(path.join(dir, "dist/index.html")))
      .digest("hex");
  }
  if (group === "full") {
    a.equal(
      report.changes,
      "",
      "A clean candidate is required for full acceptance",
    );
    a.equal(
      report.html,
      require("node:crypto")
        .createHash("sha256")
        .update(fs.readFileSync("dist/index.html"))
        .digest("hex"),
      "Standalone build mismatch",
    );
  }
  for (const key of groups[group]) {
    if (
      key === "endurance" &&
      fs.existsSync(path.join(dir, "evidence/soak.json"))
    )
      fs.renameSync(
        path.join(dir, "evidence/soak.json"),
        path.join(dir, "evidence/soak-240.json"),
      );
    run(key);
    if (key === "persistence" && fs.existsSync(path.join(dir, "dist/p4.html")))
      fs.renameSync(
        path.join(dir, "dist/p4.html"),
        path.join(dir, "evidence/p4.html"),
      );
  }
  function hash(file) {
    const h = require("node:crypto").createHash("sha256");
    const fd = fs.openSync(file, "r");
    try {
      const buffer = Buffer.allocUnsafe(1024 * 1024);
      for (let read; (read = fs.readSync(fd, buffer)) > 0;)
        h.update(buffer.subarray(0, read));
      return h.digest("hex");
    } finally {
      fs.closeSync(fd);
    }
  }
  report.files = Object.fromEntries(
    fs
      .readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && !f.name.startsWith("summary."))
      .map((f) => {
        const file = path.join(f.parentPath, f.name);
        return [path.relative(dir, file), hash(file)];
      }),
  );
  report.end = new Date();
  save();
} finally {
  fs.unlinkSync(lock);
}
