import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildNativeSubtitleTracks,
  isTextSubtitleCodec,
  nativeSubtitleLabel,
} from "../src/core/player/native-subtitles.ts";

const playUrl = "/api/native-media/play?ticket=abc123";
const subtitles = [
  { id: 2, codec: "subrip", language: "eng", title: "English", forced: false, default: true },
  { id: 3, codec: "ass", language: "jpn", title: "", forced: true, default: false },
  { id: 4, codec: "hdmv_pgs_subtitle", language: "eng", title: "PGS", forced: false, default: false },
];

test("native MKV subtitles become capability-scoped WebVTT routes", () => {
  const tracks = buildNativeSubtitleTracks(playUrl, subtitles, "https://mochi.test");
  assert.equal(tracks.length, 2);
  assert.equal(tracks[0].url, "https://mochi.test/api/native-media/subtitle?ticket=abc123&index=2");
  assert.equal(tracks[1].url, "https://mochi.test/api/native-media/subtitle?ticket=abc123&index=3");
  assert.equal(tracks[0].label, "English (Default)");
  assert.equal(tracks[1].label, "jpn (Forced)");
  assert.equal(tracks[0].codec, "subrip");
  assert.equal(tracks[1].forced, true);
});

test("bitmap-only, duplicate and foreign playback URLs are ignored safely", () => {
  assert.equal(isTextSubtitleCodec("subrip"), true);
  assert.equal(isTextSubtitleCodec("ass"), true);
  assert.equal(isTextSubtitleCodec("hdmv_pgs_subtitle"), false);
  assert.deepEqual(buildNativeSubtitleTracks("/elsewhere?ticket=1", subtitles), []);
  assert.deepEqual(buildNativeSubtitleTracks("not a url", subtitles, "not-an-origin"), []);
  assert.deepEqual(buildNativeSubtitleTracks(playUrl, []), []);
  const tracks = buildNativeSubtitleTracks(playUrl, [
    ...subtitles,
    { ...subtitles[0] },
    { id: -1, codec: "subrip", language: "eng", title: "Bad", forced: false, default: false },
  ], "https://mochi.test");
  assert.deepEqual(tracks.map((track) => track.id), [2, 3]);
  assert.equal(nativeSubtitleLabel({ title: "", language: "", forced: false, default: false }, 9), "Subtitle 9");
});
