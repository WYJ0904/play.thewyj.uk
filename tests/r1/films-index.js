"use strict";
// Produce the viewer's index only from verified captures of the same build.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { sha256 } = require("./films-capture");
const root = path.resolve(__dirname, "../..");
const out = root + "-delivery/matches";
const hash = sha256(path.join(root, "dist/index.html"));
const cases = {
  "desktop-mah": "立直麻将 · 东风战第一局",
  "phone-mah": "立直麻将 · 东风战第一局",
  "mah-actions": "立直麻将 · 两局连续实录",
  "desktop-poker": "德州扑克 · 六人休闲桌一手",
  "phone-poker": "德州扑克 · 六人淘汰锦标赛首手",
  "desktop-dd": "斗地主 · 经典叫分",
  "phone-dd": "斗地主 · 抢地主",
};
function describe(a) {
  if (a.kind === "draw" && a.rinshan) return "岭上摸牌";
  if (a.kind === "meld") return { chi: "吃", pon: "碰", kan: "明杠" }[a.meld];
  if (a.kind === "multiplier")
    return { bomb: "炸弹", rocket: "王炸", rob: "抢地主翻倍" }[a.cause];
  if (a.kind === "discard") return a.tsumogiri ? "摸切" : "手切";
  if (a.kind === "bid")
    return a.bid
      ? a.rob
        ? "抢地主"
        : a.mode === "bid"
          ? "叫 " + a.bid + " 分"
          : "叫地主"
      : a.rob
        ? "不抢"
        : "不叫";
  if (a.kind === "call") return a.allIn ? "全下" : a.amount ? "跟注" : "过牌";
  if (a.kind === "raise")
    return a.allIn ? "全下" : a.highBefore ? "加注" : "下注";
  return {
    deal: "发牌",
    draw: "摸牌",
    indicator: "翻宝牌指示牌",
    riichi: "立直",
    deposit: "放置点棒",
    ankan: "暗杠",
    kakan: "宣告加杠",
    addedKan: "加杠成立",
    ron: "荣和",
    tsumo: "自摸",
    exhaustive: "流局",
    settle: "结算",
    blinds: "盲注",
    fold: "弃牌",
    burn: "烧牌",
    flop: "翻牌",
    turn: "转牌",
    river: "河牌",
    collect: "收池",
    showdown: "摊牌",
    award: "派彩",
    refund: "退还",
    eliminate: "淘汰",
    champion: "冠军",
    bottom: "揭底收牌",
    play: "出牌",
    sweep: "收牌",
    pass: "Pass",
    spring: a.spring,
  }[a.kind];
}
const clock = (t) =>
  Math.floor(t / 60) + ":" + (t % 60).toFixed(2).padStart(5, "0");
const lines = [
  "# 闲局 · 实际对局录屏",
  "",
  "从离线大厅进入正式牌桌，随机开局，使用页面按钮和本地提示，保留等待、动效、三路音频及结算。每条视频都来自一次连续录制，未剪辑、加速或替换音轨。手机为 Chromium 横屏触控模拟，未据此判定 Galaxy S25+ 真机表现。",
  "",
  "桌面视口 1366×768。手机视口 892×412，设备像素比 2。使用浏览器页面录屏与实际 Web Audio 输出按采集时间封装为 H.264 / AAC。30 fps 是视频封装帧率，静止时间保留上一帧。",
  "",
  "离线入口 SHA-256 为 `" + hash + "`。",
  "",
  "| 实录 | 环境 | 动画 | 时长 | 本人决策 | 核对语音 | 最大时钟偏差 |",
  "|---|---|---|---:|---:|---:|---:|",
];
const sections = [];
for (const [name, title] of Object.entries(cases)) {
  const stem = path.join(out, name);
  const note = JSON.parse(fs.readFileSync(stem + ".json"));
  const media = JSON.parse(fs.readFileSync(stem + ".media.json"));
  assert.ok(
    note.pass &&
      note.errors.length === 0 &&
      note.humans === 0 &&
      note.hiddenViolations === 0,
  );
  assert.equal(note.sha256, hash);
  assert.equal(sha256(stem + ".mp4"), media.sha256);
  assert.equal(note.fileSha256, media.sha256);
  const device = note.options.hasTouch ? "横屏模拟" : "桌面";
  lines.push(
    "| [" +
      title +
      "](" +
      name +
      ".mp4) | " +
      device +
      " | " +
      (note.motion === "fast" ? "快速" : "正常") +
      " | " +
      clock(note.duration) +
      " | " +
      note.moves +
      " | " +
      note.voiceChecks.length +
      " | " +
      (note.maxCueSkew * 1000).toFixed(1) +
      " ms |",
  );
  sections.push(
    "",
    "## " + title + " · " + device,
    "",
    "[播放](" +
      name +
      ".mp4)　[公开裁判动作与交互记录](" +
      name +
      ".json)　[实际音频与画面统计](" +
      name +
      ".media.json)",
    "",
  );
  const seen = new Set();
  const points = [];
  for (const a of note.actions) {
    const label = describe(a);
    if (
      !label ||
      a.at == null ||
      (seen.has(label) &&
        ![
          "结算",
          "发牌",
          "立直",
          "荣和",
          "自摸",
          "加杠成立",
          "暗杠",
          "明杠",
          "岭上摸牌",
          "流局",
        ].includes(label))
    )
      continue;
    seen.add(label);
    points.push(clock(a.at) + " " + label);
  }
  sections.push(
    points.join("　·　"),
    "",
    "记录 " +
      note.steps.length +
      " 个展示步骤，" +
      note.errors.length +
      " 条运行错误，" +
      note.warnings.length +
      " 条控制台警告。",
  );
}
lines.push(
  "",
  "语音按实际播放次数统计。仅核对已播出的音频切片、行动者及对应动作，未将发音和自然度作为自动通过项。时钟偏差为页面时间与音频采样时间之间的差值，无法代表真机扬声器延迟。下方列出首次典型动作及各局主要节点。",
  "",
  "精确动作计数以 JSON 的 actions（公开裁判事实）和 steps（逐步记录）为准。events 保留旧版观察器的原始统计，同一帧多次更新时可能重复读取最后一个动作名称。voiceChecks 逐条记录实播切片与对应身份。",
  ...sections,
  "",
);
fs.writeFileSync(path.join(out, "README.md"), lines.join("\n"));
