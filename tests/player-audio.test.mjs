import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AUDIO_ENHANCEMENTS,
  canProcessAudio,
  loadAudioEnhancement,
  normalizeAudioEnhancement,
  saveAudioEnhancement,
} from "../src/core/player/audio-master.ts";
import {
  DEFAULT_SUBTITLE_STYLE,
  loadSubtitleStyle,
  normalizeSubtitleStyle,
  saveSubtitleStyle,
} from "../src/core/player/subtitle-style.ts";

test("audio mastering presets expose a safe neutral bypass and dialogue/loudness modes", () => {
  assert.equal(normalizeAudioEnhancement("night"), "night");
  assert.equal(normalizeAudioEnhancement("boost"), "boost");
  assert.equal(normalizeAudioEnhancement("invalid"), "off");
  assert.equal(AUDIO_ENHANCEMENTS.off.compressor.ratio, 1);
  assert.equal(AUDIO_ENHANCEMENTS.off.inputGain, 1);
  assert.ok(AUDIO_ENHANCEMENTS.night.dialogueGain > 0);
  assert.ok(AUDIO_ENHANCEMENTS.night.compressor.ratio > 1);
  assert.ok(AUDIO_ENHANCEMENTS.boost.inputGain > AUDIO_ENHANCEMENTS.night.inputGain);
  assert.ok(/dialogue/i.test(AUDIO_ENHANCEMENTS.night.label));
});

test("audio graph is limited to same-origin, blob and data media sources", () => {
  assert.equal(canProcessAudio({ currentSrc: "blob:https://mochi.test/abc" }, "https://mochi.test/read/1"), true);
  assert.equal(canProcessAudio({ currentSrc: "data:video/mp4;base64,AA==" }, "https://mochi.test/"), true);
  assert.equal(canProcessAudio({ currentSrc: "https://mochi.test/api/native-media/play?ticket=1" }, "https://mochi.test/read/1"), true);
  assert.equal(canProcessAudio({ currentSrc: "https://cdn.other.test/movie.mp4" }, "https://mochi.test/read/1"), false);
  assert.equal(canProcessAudio({ currentSrc: "" }, "https://mochi.test/read/1"), true);
});

test("player preferences persist only normalized audio and subtitle style values", () => {
  const map = new Map();
  globalThis.localStorage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
  saveAudioEnhancement("night");
  assert.equal(loadAudioEnhancement(), "night");
  map.set("mochi.player.audioEnhancement", "evil");
  assert.equal(loadAudioEnhancement(), "off");
  saveSubtitleStyle({ size: 9, color: "red", outline: "x".repeat(500), background: 7, position: -20 });
  const style = loadSubtitleStyle();
  assert.equal(style.size, 2.2);
  assert.equal(style.color, DEFAULT_SUBTITLE_STYLE.color);
  assert.equal(style.position, 0);
  assert.equal(style.background, DEFAULT_SUBTITLE_STYLE.background);
  assert.deepEqual(normalizeSubtitleStyle(null), DEFAULT_SUBTITLE_STYLE);
});
