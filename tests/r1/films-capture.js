"use strict";
// Capture only the offline game page. No microphone, OS capture, game hooks,
// fixed RNG, synthetic events, scripted poses, cuts or changes to playback time.
// The page clocks, not the capture machine's frame delivery times, drive muxing.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const sha256 = (file) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function audioCatalog() {
  const root = path.resolve(__dirname, "../../src/audio");
  return Object.fromEntries(
    fs
      .readdirSync(root)
      .filter((name) => name.endsWith(".mp3"))
      .map((name) => {
        const file = path.join(root, name);
        const index = file.slice(0, -4) + ".json";
        return [
          sha256(file),
          {
            pack: name.slice(0, -4),
            clips: fs.existsSync(index)
              ? JSON.parse(fs.readFileSync(index))
              : {},
          },
        ];
      }),
  );
}

function listenToPage() {
  // Mirror each existing gain output in parallel, without replacing it.
  const clock = () => (performance.timeOrigin + performance.now()) / 1000;
  const connect = AudioNode.prototype.connect;
  const start = AudioBufferSourceNode.prototype.start;
  const decode = BaseAudioContext.prototype.decodeAudioData;
  const buffers = new WeakMap(),
    hashes = [],
    sources = [],
    chunks = [];
  let recorder,
    sink,
    began,
    firstSample,
    buses = 0;
  BaseAudioContext.prototype.decodeAudioData = function (data, ...args) {
    const i = hashes.length;
    hashes.push(
      crypto.subtle
        .digest("SHA-256", data)
        .then((bytes) =>
          [...new Uint8Array(bytes)]
            .map((n) => n.toString(16).padStart(2, "0"))
            .join(""),
        ),
    );
    const promise = decode.call(this, data, ...args);
    promise.then(
      (buf) => buffers.set(buf, i),
      () => {},
    );
    return promise;
  };
  AudioNode.prototype.connect = function (target, ...rest) {
    const result = connect.call(this, target, ...rest);
    if (this instanceof GainNode && target === this.context.destination) {
      if (!sink) {
        sink = this.context.createMediaStreamDestination();
        recorder = new MediaRecorder(sink.stream, {
          mimeType: "audio/webm;codecs=opus",
          audioBitsPerSecond: 160000,
        });
        recorder.ondataavailable = (event) => chunks.push(event.data);
      }
      connect.call(this, sink);
      buses++;
    }
    return result;
  };
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (!began) {
      recorder.start(1000);
      began = clock();
      firstSample = this.context.currentTime;
    }
    const now = this.context.currentTime;
    const scheduledGap = Math.max(0, (args[0] || 0) - now);
    sources.push({
      scheduledGap,
      buffer: buffers.get(this.buffer),
      loop: this.loop,
      offset: args[1] || 0,
      duration: args[2],
      clock: clock() + scheduledGap,
      time: now + scheduledGap - firstSample,
    });
    return start.apply(this, args);
  };
  window.finishMix = async () => {
    if (!began) throw Error("No audio output");
    const end = clock(),
      audioDuration = sink.context.currentTime - firstSample;
    const output = new Promise((resolve, reject) => {
      recorder.onerror = reject;
      recorder.onstop = () => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.readAsDataURL(new Blob(chunks));
      };
    });
    recorder.stop();
    return {
      began,
      end,
      buses,
      sources,
      audioDuration,
      hashes: await Promise.all(hashes),
      base64: await output,
    };
  };
}

function mux(stem, mix, raw, offset, count) {
  const exec = (bin, args) =>
    execFileSync(bin, args, {
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
    });
  const out = stem + ".mp4";
  exec("ffmpeg", [
    "-v",
    "error",
    "-n",
    "-f",
    "mjpeg",
    "-framerate",
    "30",
    "-threads",
    "2",
    "-i",
    raw,
    "-i",
    mix,
    // WebM packet timestamps can jump while the Web Audio sample clock
    // runs continuously. Preserve every sample at its native rate and align
    // the first with its observed offset. No stretching, trimming or padding.
    "-af",
    "asetpts=N/SR/TB+" + offset.toFixed(9) + "/TB",
    "-vf",
    "format=yuv420p",
    "-c:v",
    "libx264",
    "-threads",
    "4",
    "-preset",
    "veryfast",
    "-crf",
    "17",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-movflags",
    "+faststart",
    out,
  ]);
  const { streams } = JSON.parse(
    exec("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_name,width,height,start_time,duration,nb_frames",
      "-of",
      "json",
      out,
    ]),
  );
  const [video, sound] = streams;
  assert.equal(video.codec_name, "h264");
  assert.equal(sound.codec_name, "aac");
  assert.ok(
    Math.abs(+sound.duration + +sound.start_time - video.duration) < 0.25,
    "Recording audio and video differ by more than 250 ms",
  );
  assert.equal(+video.nb_frames, count);
  exec("ffmpeg", [
    "-v",
    "error",
    "-xerror",
    "-threads",
    "2",
    "-i",
    out,
    "-f",
    "null",
    "-",
  ]);
  return streams;
}

async function watch(page) {
  const catalog = audioCatalog();
  await page.addInitScript(listenToPage);
  const cdp = await page.context().newCDPSession(page);
  // Keep only the latest image in memory. Stream the sequence of
  // received JPEGs sampled at 30 Hz to disk, including all stationary spans.
  const qa = process.env.XIANJU_EVIDENCE
    ? path.join(process.env.XIANJU_EVIDENCE, "raw-films")
    : path.resolve(__dirname, "../..") + "-qa/films";
  fs.mkdirSync(qa, { recursive: true });
  const dir = fs.mkdtempSync(path.join(qa, "xianju-film-"));
  const raw = path.join(dir, "screen.mjpg"),
    mix = path.join(dir, "mix.webm");
  let fd,
    origin,
    jpeg,
    last,
    count = 0,
    received = 0,
    unique = 0,
    pending = false;
  const flush = (t) => {
    while (jpeg && origin + count / 30 < t) {
      fs.writeSync(fd, jpeg);
      count++;
      if (pending) unique++;
      pending = false;
    }
  };
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    const t = metadata.timestamp;
    if (fd == null || !t || t < last) return;
    origin ??= t;
    flush(t);
    jpeg = Buffer.from(data, "base64");
    received++;
    last = t;
    pending = true;
  });
  function close() {
    if (fd != null) fs.closeSync(fd);
    fd = null;
    for (const f of [mix, raw]) if (fs.existsSync(f)) fs.unlinkSync(f);
    if (fs.existsSync(dir)) fs.rmdirSync(dir);
  }
  page.once("close", close);
  return {
    async start() {
      fd = fs.openSync(raw, "wx");
      await cdp.send("Page.startScreencast", {
        format: "jpeg",
        quality: 92,
        everyNthFrame: 1,
      });
    },
    async stop(stem) {
      try {
        const { base64, ...audio } = await page.evaluate(() =>
          window.finishMix(),
        );
        await cdp.send("Page.stopScreencast");
        const { began, end, buses, sources, audioDuration, hashes } = audio;
        flush(end);
        fs.closeSync(fd);
        fd = null;
        fs.writeFileSync(mix, Buffer.from(base64, "base64"));
        assert.ok(unique > 80, "Insufficient screen frames");
        const offset = end - origin - audioDuration;
        assert.ok(offset >= 0, "Audio before first frame");
        const played = {};
        let maxCueSkew = 0;
        for (const cue of sources) {
          const { pack, clips } = catalog[hashes[cue.buffer]] || {};
          const name = cue.loop
            ? "music"
            : Object.keys(clips || {}).find(
                (k) => Math.abs(clips[k][0] - cue.offset) < 1e-5,
              );
          cue.at = +(cue.clock - origin).toFixed(3);
          cue.name = cue.loop ? name : (pack || "?") + "/" + (name || "?");
          played[cue.name] = (played[cue.name] || 0) + 1;
          if (!cue.loop)
            maxCueSkew = Math.max(
              maxCueSkew,
              Math.abs(cue.at - offset - cue.time),
            );
        }
        const streams = mux(stem, mix, raw, offset, count);
        const audioClockError = Math.abs(+streams[1].duration - audioDuration);
        assert.ok(
          audioClockError < 0.2,
          "Captured samples differ from AudioContext by more than 200 ms",
        );
        const stats = {
          origin,
          began,
          end,
          audioDuration,
          audioClockError,
          offset,
          maxCueSkew,
          received,
          unique,
          streams,
          buses,
          played,
          hashes,
          sources,
          sha256: sha256(stem + ".mp4"),
        };
        fs.writeFileSync(stem + ".media.json", JSON.stringify(stats, null, 2));
        assert.ok(maxCueSkew < 0.2, "A/V drift above 200 ms");
        assert.equal(buses, 3);
        assert.ok(played.music);
        assert.ok(
          !Object.keys(played).some((k) => k.includes("?")),
          "Unknown audio pack or clip",
        );
        return stats;
      } finally {
        close();
      }
    },
  };
}
module.exports = { watch, sha256 };
