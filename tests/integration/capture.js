"use strict";
// XIANJU_CAPTURE=1 node tests/record.js [poker|dd|mah]
// Only record this isolated page. Do not request microphone or OS capture.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const clips = require("../../src/audio/clips.json");

function tapMixer() {
  const clock = () => (performance.timeOrigin + performance.now()) / 1000;
  const connect = AudioNode.prototype.connect;
  const start = AudioBufferSourceNode.prototype.start;
  let recorder,
    sink,
    began,
    firstSample,
    buses = 0;
  const chunks = [],
    sources = [];
  AudioNode.prototype.connect = function (target, ...rest) {
    // Mirror the three gain outputs without replacing their destination.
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
      recorder.start();
      began = clock();
      firstSample = this.context.currentTime;
    }
    sources.push({
      clip: this.loop ? "music" : args[1],
      clock: clock(),
      time: this.context.currentTime - firstSample,
    });
    return start.apply(this, args);
  };
  window.finishMix = async () => {
    if (!began) throw Error("no page audio started");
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
    return { began, end, buses, sources, audioDuration, base64: await output };
  };
}

function htmlHash() {
  return createHash("sha256")
    .update(fs.readFileSync("dist/index.html"))
    .digest("hex");
}

async function watch(page) {
  await page.addInitScript(tapMixer);
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  let previous = -Infinity;
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    const t = metadata.timestamp;
    if (!t || t < previous) return;
    if (
      frames.length > 1 &&
      Math.floor((t - frames[0].t) * 30) ===
        Math.floor((previous - frames[0].t) * 30)
    )
      frames.pop();
    frames.push({ t, jpeg: Buffer.from(data, "base64") });
    previous = t;
  });
  return {
    async start() {
      await cdp.send("Page.startScreencast", {
        format: "jpeg",
        quality: 92,
        everyNthFrame: 1,
      });
    },
    async stop(stem) {
      const { base64, ...audio } = await page.evaluate(() =>
        window.finishMix(),
      );
      await cdp.send("Page.stopScreencast");
      const mix = stem + ".mix.webm";
      fs.writeFileSync(mix, Buffer.from(base64, "base64"));
      assert.ok(frames.length > 80);
      const { began, end, buses, sources, audioDuration } = audio,
        origin = frames[0].t;
      // The browser audio clock may begin ticking after the first gesture.
      // Align by elapsed audio samples and verify every subsequent cue.
      const offset = end - origin - audioDuration;
      assert.ok(offset >= 0, "first frame missing");
      // Encode the last real screen image at each 30 Hz tick. Wall-clock
      // timestamps include stationary spans and wait times between decisions.
      const raw = stem + ".mjpg",
        fd = fs.openSync(raw, "wx");
      let j = 0,
        count = 0;
      try {
        for (; origin + count / 30 < end; count++) {
          while (
            j + 1 < frames.length &&
            frames[j + 1].t <= origin + count / 30
          )
            j++;
          fs.writeSync(fd, frames[j].jpeg);
        }
      } finally {
        fs.closeSync(fd);
      }
      const unique = frames.length;
      frames.length = 0;
      const exec = (bin, args) =>
        execFileSync(bin, args, { encoding: "utf8", windowsHide: true });
      const packets = exec("ffprobe", [
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "packet=pts_time,duration_time",
        "-of",
        "csv=p=0",
        mix,
      ])
        .trim()
        .split(/\r?\n/);
      const [last, duration] = packets.at(-1).split(",").map(Number);
      const rate = (last + duration) / audioDuration;
      assert.ok(
        Math.abs(1 - rate) < 0.055,
        JSON.stringify({ rate, last, duration, began, end }),
      );
      const out = stem + ".mp4";
      exec("ffmpeg", [
        "-v",
        "error",
        "-n",
        "-f",
        "mjpeg",
        "-framerate",
        "30",
        "-i",
        raw,
        "-itsoffset",
        String(offset),
        "-i",
        mix,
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
      );
      assert.equal(+video.nb_frames, count);
      exec("ffmpeg", ["-v", "error", "-xerror", "-i", out, "-f", "null", "-"]);
      fs.unlinkSync(raw);
      const played = {};
      let maxCueSkew = 0;
      for (const { clip: x, clock, time } of sources) {
        if (x !== "music")
          maxCueSkew = Math.max(
            maxCueSkew,
            Math.abs(clock - origin - offset - time),
          );
        const key =
          x === "music" ? x : Object.keys(clips).find((k) => clips[k][0] === x);
        played[key] = (played[key] || 0) + 1;
      }
      const stats = {
        origin,
        began,
        end,
        audioDuration,
        offset,
        rate,
        maxCueSkew,
        unique,
        streams,
        buses,
        played,
      };
      fs.writeFileSync(stem + ".media.json", JSON.stringify(stats, null, 2));
      assert.ok(maxCueSkew < 0.2, "A/V drift above 200 ms");
      assert.equal(buses, 3);
      assert.ok(played.music);
      assert.ok(played.paper || played.tile);
      assert.ok(
        Object.keys(played).some((k) => clips[k]?.[0] >= clips.chi[0]),
        "no voice cues",
      );
      return stats;
    },
  };
}
module.exports = { watch, htmlHash };
