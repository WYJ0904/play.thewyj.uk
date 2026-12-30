"use strict";
const { mixer } = require("./index");
const packs = {
  fx: require("./fx.json"),
  ja: require("./ja.json"),
  zh0: require("./zh0.json"),
  zh4: require("./zh4.json"),
};
const sources = {
  music: () => require("./lounge.mp3"),
  clips: () => require("./clips.mp3"), // effects only if the FX decoder fails
  fx: () => require("./fx.mp3"),
  ja: () => require("./ja.mp3"),
  zh0: () => require("./zh0.mp3"),
  zh4: () => require("./zh4.mp3"),
};

// esbuild embeds the original bytes. No file: fetch, external codec or CDN.
function load(name) {
  const data = sources[name]();
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(data).buffer;
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

// The host saves the three buses with its P4 settings in IndexedDB.
const localMixer = () => mixer({ load, packs, persist: false });
module.exports = { localMixer };
