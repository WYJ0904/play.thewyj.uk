"use strict";
const clips = require("./clips.json");
const { voiceFor, voiceClip } = require("./cast");
const defaults = { fx: 0.48, voice: 0.82, music: 0.28 };
const storageKey = "xianju.audio.1";
function mixer({
  load,
  packs,
  persist = true,
  context = () => new AudioContext(),
  output = (ctx) => ctx.destination,
}) {
  const levels = { ...defaults },
    buses = {},
    buffers = {},
    loading = new Map(),
    failed = new Set(),
    variations = new Map(),
    active = new Set(),
    seen = new Map();
  let ctx,
    speech = [],
    voice,
    voiceEnd = 0,
    music,
    paused = false,
    enabled = false,
    disposed = false;
  // Rotate real takes, never pitch-shift a single take or consume game RNG.
  for (const [key, slice] of Object.entries(packs?.fx ?? {})) {
    const material = key.split(".")[0];
    if (!variations.has(material))
      variations.set(material, { takes: [], next: 0 });
    variations.get(material).takes.push(slice);
  }
  if (persist) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      for (const key of Object.keys(levels)) {
        const x = saved?.[key];
        if (Number.isFinite(x) && x >= 0 && x <= 1) levels[key] = x;
      }
    } catch {}
  }
  function volume(key) {
    const g = buses[key]?.gain;
    if (!g) return;
    const v = levels[key] * (key === "music" && voice ? 0.23 : 1);
    g.cancelScheduledValues(ctx.currentTime);
    g.setTargetAtTime(
      v,
      ctx.currentTime,
      key === "music" && !voice ? 0.12 : 0.016,
    );
  }
  function bed() {
    if (!enabled || paused || !buffers.music || !levels.music || music) return;
    music = ctx.createBufferSource();
    music.buffer = buffers.music;
    music.loop = true;
    music.connect(buses.music);
    music.start();
  }
  function set(key, v) {
    if (!Object.hasOwn(levels, key) || !Number.isFinite(v) || disposed) return;
    const muted = levels[key] === 0;
    levels[key] = Math.max(0, Math.min(1, v));
    if (enabled && muted && levels[key]) warm();
    volume(key);
    if (key === "music") {
      if (!levels.music) {
        music?.stop();
        music = null;
      } else bed();
    }
    if (!levels[key]) {
      for (const entry of active)
        if (entry.channel === key) entry.source.stop();
      if (key === "voice" && voice) {
        voice = null;
        volume("music");
      }
    }
    if (persist) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(levels));
      } catch {}
    }
  }
  function needed() {
    const keys = [];
    if (levels.fx) keys.push(packs?.fx ? "fx" : "clips");
    if (levels.music) keys.push("music");
    if (levels.voice) keys.push(...(packs ? speech : ["clips"]));
    return keys;
  }
  async function decode(key, decoder = ctx) {
    try {
      const data = await load(key);
      const audio = await decoder.decodeAudioData(data);
      if (!disposed && needed().includes(key)) buffers[key] = audio;
    } catch {
      if (decoder !== ctx) {
        // Optional offline warmup failed. The real context can still try.
        if (enabled && !disposed && levels.fx) return decode(key);
        return;
      }
      failed.add(key);
      // Legacy effects can cover an unavailable effects bank. Never replace
      // a missing speaker with a different player's recording.
      if (key === "fx" && !disposed) {
        try {
          buffers.clips = await ctx.decodeAudioData(await load("clips"));
        } catch {}
      }
    }
  }
  // Start decoding the existing mono bank after settings are loaded. This
  // context has no physical output; the first gesture still unlocks playback.
  function primeEffects() {
    if (!packs?.fx || !levels.fx || disposed || buffers.fx || loading.has("fx"))
      return;
    try {
      const offline = new OfflineAudioContext(1, 1, 44100);
      loading.set(
        "fx",
        decode("fx", offline).finally(() => loading.delete("fx")),
      );
    } catch {} // Use normal gesture-based decoding if unavailable.
  }
  function warm() {
    const keys = needed();
    for (const key of keys) {
      if (!buffers[key] && !loading.has(key) && !failed.has(key))
        loading.set(
          key,
          decode(key).finally(() => loading.delete(key)),
        );
    }
    return Promise.all(keys.map((key) => loading.get(key))).then(() => {
      bed();
      return keys.every((key) => !!buffers[key]);
    });
  }
  function prepare(game) {
    if (!packs) return;
    const next = game === "mah" ? ["ja"] : ["zh0", "zh4"];
    for (const key of speech) if (!next.includes(key)) delete buffers[key];
    speech = next;
    if (enabled) return warm();
  }
  // Unlock from a gesture. An unsupported backend or missing file must not block play.
  async function unlock() {
    if (disposed) return false;
    try {
      if (!ctx) {
        ctx = context();
        const dest = output(ctx);
        for (const key of Object.keys(levels)) {
          const bus = (buses[key] = ctx.createGain());
          bus.gain.value = levels[key];
          bus.connect(dest);
        }
      }
      enabled = true;
      paused = false;
      const [, ready] = await Promise.all([ctx.resume(), warm()]);
      if (!enabled || paused || disposed) return false;
      bed();
      return ready;
    } catch {
      return false;
    }
  }
  function cue(event, speed, windowMs = 0) {
    const { channel, name, sample = name } = event;
    if (!enabled || paused || ctx?.state !== "running" || !levels[channel])
      return;
    const now = ctx.currentTime;
    // Merge close impacts during rapid deals. The full motion sequence stays
    // intact and every audible onset still belongs to an actual contact.
    const interval =
      speed === "fast"
        ? 0.105
        : sample === "draw" || sample === "deal"
          ? 0.085
          : 0.052;
    let when = now,
      buffer = buffers.clips,
      slice = clips[name];
    if (channel === "voice") {
      if (voice) {
        // onended runs on the main thread and may lag behind the rendered
        // audio. Join complete slices on the audio clock, never by a timer.
        if (speed !== "normal" || !["dd", "poker"].includes(event.game)) return;
        if (voiceEnd > now + windowMs / 1000) return;
        when = Math.max(now, voiceEnd);
      }
      if (packs) {
        const ref = voiceClip(event);
        if (!ref) return;
        buffer = buffers[ref.pack];
        slice = packs[ref.pack]?.[ref.key];
      }
    } else if (
      channel !== "fx" ||
      active.size >= 6 ||
      now - (seen.get(sample) ?? -1) < interval
    )
      return;
    else if (buffers.fx) {
      const group = variations.get(sample);
      if (!group) return;
      buffer = buffers.fx;
      slice = group.takes[group.next];
      group.next = (group.next + 1) % group.takes.length;
    }
    if (!buffer || !Array.isArray(slice)) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(buses[channel]);
    const entry = { source, channel };
    source.onended = () => {
      active.delete(entry);
      source.disconnect();
      if (voice === source) {
        voice = null;
        volume("music");
      }
    };
    const [offset, length] = slice;
    source.start(when, offset, length);
    active.add(entry);
    if (channel === "fx") seen.set(sample, now);
    if (channel === "voice") {
      voice = source;
      voiceEnd = when + length;
      volume("music");
    }
    return true;
  }
  function pause() {
    paused = true;
    stopActions();
    if (ctx && !disposed) ctx.suspend().catch(() => {});
  }
  function resume() {
    if (!enabled || disposed) return;
    paused = false;
    ctx
      .resume()
      .then(bed)
      .catch(() => {});
  }
  function stopActions() {
    voice = null;
    for (const { source } of active) source.stop();
    active.clear();
    seen.clear();
    volume("music");
  }
  function stop() {
    enabled = false;
    paused = false;
    music?.stop();
    music = null;
    stopActions();
  }
  function destroy() {
    if (disposed) return;
    stop();
    disposed = true;
    ctx?.close().catch(() => {});
  }
  return {
    primeEffects,
    prepare,
    voiceFor: packs ? voiceFor : undefined,
    unlock,
    stop,
    pause,
    resume,
    destroy,
    cue,
    set,
    get loadingEffects() {
      return (
        enabled &&
        levels.fx > 0 &&
        (loading.has("fx") || ctx.state === "suspended")
      );
    },
    get levels() {
      return { ...levels };
    },
  };
}
module.exports = { mixer };
