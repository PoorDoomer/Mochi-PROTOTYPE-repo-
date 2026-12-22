import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FRAGMENT_SHADER,
  VIDEO_SHADERS,
  VERTEX_SHADER,
  canProcessVideo,
  loadVideoShader,
  normalizeVideoShader,
  saveVideoShader,
} from "../src/core/player/video-shaders.ts";

test("video shader presets normalize and expose opt-in descriptions", () => {
  assert.deepEqual(
    Object.keys(VIDEO_SHADERS).sort(),
    ["anime", "deband", "night", "off", "sharp"],
  );
  assert.equal(normalizeVideoShader("anime"), "anime");
  assert.equal(normalizeVideoShader("deband"), "deband");
  assert.equal(normalizeVideoShader("evil"), "off");
  assert.equal(normalizeVideoShader(null), "off");
  assert.equal(VIDEO_SHADERS.off.preset, 0);
  assert.ok(VIDEO_SHADERS.anime.preset > 0);
  assert.match(FRAGMENT_SHADER, /#version 300 es/);
  assert.match(FRAGMENT_SHADER, /u_preset/);
  assert.match(VERTEX_SHADER, /v_uv/);
});

test("video shader safety check only approves same-origin/blob/data frames", () => {
  assert.equal(canProcessVideo({ currentSrc: "https://mochi.test/api/native-media/play?ticket=1" }, "https://mochi.test/read/1"), true);
  assert.equal(canProcessVideo({ currentSrc: "blob:https://mochi.test/abc" }, "https://mochi.test/read/1"), true);
  assert.equal(canProcessVideo({ currentSrc: "data:video/mp4;base64,AA==" }, "https://mochi.test/"), true);
  assert.equal(canProcessVideo({ currentSrc: "https://cdn.other.test/film.mp4" }, "https://mochi.test/read/1"), false);
  assert.equal(canProcessVideo({ currentSrc: "" }, "https://mochi.test/"), true);
});

test("video shader preference persists only known presets", () => {
  const map = new Map();
  globalThis.localStorage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
  saveVideoShader("night");
  assert.equal(loadVideoShader(), "night");
  map.set("mochi.player.videoShader", "bogus");
  assert.equal(loadVideoShader(), "off");
});
