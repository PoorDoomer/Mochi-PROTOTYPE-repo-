import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseSubtitles,
  parseTimecode,
  formatTimecode,
  detectSubtitleEncoding,
  decodeSubtitleBytes,
  createCueIndex,
  shiftCues,
  rebaseCues,
  toVtt,
  activeText,
  dualSubtitleText,
  subtitleToVtt,
} from "../packages/player-core/src/index.ts";

test("SRT parser handles indexes, multiline text, tags and entities", () => {
  const cues = parseSubtitles(
    `1\n00:00:01,000 --> 00:00:03,500\n<i>Hello</i> &amp; welcome\n\n2\n00:00:04.000 --> 00:00:06,000\nLine one\nLine two\n\nbroken`,
  );
  assert.equal(cues.length, 2);
  assert.deepEqual(cues[0], { start: 1, end: 3.5, text: "Hello & welcome" });
  assert.deepEqual(cues[1], { start: 4, end: 6, text: "Line one\nLine two" });
  assert.equal(parseTimecode("01:02:03,250"), 3723.25);
  assert.equal(parseTimecode("02:03.5"), 123.5);
  assert.equal(parseTimecode("bad"), null);
  assert.equal(formatTimecode(3723.25), "01:02:03,250");
});

test("WebVTT parser ignores headers/notes and understands MM:SS timestamps", () => {
  const cues = parseSubtitles(
    `WEBVTT\n\nNOTE ignore me\n\nid-1\n00:01.000 --> 00:03.000 line:90%\nHello <b>there</b>\n\n00:00:05.000 --> 00:00:06.000\nSecond <v Speaker>cue</v>`,
  );
  assert.deepEqual(cues, [
    { start: 1, end: 3, text: "Hello there" },
    { start: 5, end: 6, text: "Second cue" },
  ]);
});

test("ASS/SSA parser handles Format columns, commas in text, overrides and line breaks", () => {
  const ass = `[Script Info]\nTitle: Demo\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.50,0:00:03.00,Default,,0,0,0,,{\\pos(10,10)}Hello, world\\NSecond line\nDialogue: 0,0:00:04.00,0:00:05.25,Default,,0,0,0,,{\\an8}Top {\\b1}line{\\b0}`;
  const cues = parseSubtitles(ass);
  assert.deepEqual(cues, [
    { start: 1.5, end: 3, text: "Hello, world\nSecond line" },
    { start: 4, end: 5.25, text: "Top line" },
  ]);
});

test("legacy subtitle encodings are detected and decoded", () => {
  const utf8 = new TextEncoder().encode("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nПривет");
  assert.equal(detectSubtitleEncoding(utf8), "utf-8");
  assert.match(decodeSubtitleBytes(utf8).text, /Привет/);
  // "السلام" encoded as Windows-1256.
  const arabic = new Uint8Array([0xc7, 0xe1, 0xd3, 0xe1, 0xc7, 0xe3]);
  assert.equal(new TextDecoder("windows-1256").decode(arabic), "السلام");
  assert.equal(detectSubtitleEncoding(arabic), "windows-1256");
  assert.equal(decodeSubtitleBytes(arabic).text, "السلام");
  const utf16 = new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00]);
  assert.equal(detectSubtitleEncoding(utf16), "utf-16le");
  assert.equal(decodeSubtitleBytes(utf16).text, "Hi");
});

test("cue index returns active overlapping cues with binary search and shifts offsets", () => {
  const cues = [
    { start: 0, end: 10, text: "long" },
    { start: 2, end: 4, text: "short" },
    { start: 5, end: 6, text: "middle" },
  ];
  const index = createCueIndex(cues);
  assert.deepEqual(index.activeAt(3).map((c) => c.text), ["long", "short"]);
  assert.deepEqual(index.activeAt(4.5).map((c) => c.text), ["long"]);
  assert.deepEqual(index.activeAt(5.5).map((c) => c.text), ["long", "middle"]);
  assert.deepEqual(index.activeAt(11), []);
  const shifted = shiftCues(cues, 1.25);
  assert.equal(shifted[0].start, 1.25);
  assert.equal(shifted[0].end, 11.25);
  const rebased = rebaseCues(shifted, 1.25);
  assert.equal(rebased[0].start, 0);
  assert.equal(activeText(cues, 3.5), "long\nshort");
  assert.equal(
    dualSubtitleText([{ start: 0, end: 2, text: "上" }], [{ start: 0, end: 2, text: "top" }], 1),
    "上\ntop",
  );
  const vtt = toVtt([{ start: 1, end: 2, text: "hi" }]);
  assert.match(vtt, /^WEBVTT/);
  assert.match(vtt, /00:00:01\.000 --> 00:00:02\.000\nhi/);
  const converted = subtitleToVtt("1\n00:00:01,000 --> 00:00:02,000\n你好");
  assert.match(converted, /你好/);
});
