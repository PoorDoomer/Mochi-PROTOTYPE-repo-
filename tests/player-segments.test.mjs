import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyChapter,
  normalizeChapters,
  segmentsFromChapters,
  parseAniSkip,
  parseIntroSegments,
  buildTimeline,
  activeSegment,
  skipSegmentAt,
  chapterAt,
  shouldOfferNextEpisode,
  segmentsToMarkers,
} from "../packages/player-core/src/index.ts";

test("chapter classification detects intro/recap/outro/preview across common labels", () => {
  assert.equal(classifyChapter("Opening"), "intro");
  assert.equal(classifyChapter("OP 1"), "intro");
  assert.equal(classifyChapter("Recap"), "recap");
  assert.equal(classifyChapter("Ending Credits"), "outro");
  assert.equal(classifyChapter("Next Episode Preview"), "preview");
  assert.equal(classifyChapter("Part A"), "chapter");
});

test("timeline merges chapter and AniSkip segments and resolves skips and next-episode pacing", () => {
  const chapters = normalizeChapters(
    [
      { start: 0, end: 10, title: "Intro" },
      { start: 10, end: 60, title: "Part A" },
      { start: 85, end: 100, title: "Ending" },
    ],
    100,
  );
  assert.equal(segmentsFromChapters(chapters).length, 2);
  const aniskip = parseAniSkip({
    found: true,
    results: [
      {
        interval: { startTime: 12, endTime: 102 },
        skipType: "op",
        skipId: "op-1",
      },
      {
        interval: { startTime: 1300, endTime: 1400 },
        skipType: "ed",
      },
      { interval: { startTime: 20, endTime: 30 }, skipType: "recap" },
    ],
  });
  assert.deepEqual(
    aniskip.map((segment) => [segment.kind, segment.start, segment.end]),
    [
      ["intro", 12, 102],
      ["recap", 20, 30],
      ["outro", 1300, 1400],
    ],
  );
  const timeline = buildTimeline(chapters, aniskip, 1500);
  assert.equal(skipSegmentAt(timeline, 50)?.label, "Skip Intro");
  assert.equal(skipSegmentAt(timeline, 200), null);
  assert.equal(skipSegmentAt(timeline, 1350)?.label, "Skip Outro");
  assert.equal(chapterAt(timeline, 20)?.title, "Part A");
  assert.equal(activeSegment(timeline, 70)?.kind, "intro");
  assert.equal(activeSegment(timeline, 150), null);
  assert.equal(shouldOfferNextEpisode(95, 1500, timeline), true);
  assert.equal(shouldOfferNextEpisode(1471, 1500, timeline), true);
  assert.equal(shouldOfferNextEpisode(200, 1500, null), false);
  const markers = segmentsToMarkers(buildTimeline([], [], 100));
  assert.deepEqual(markers, []);
});

test("IntroDB style payloads normalize into merged skip segments", () => {
  const segments = parseIntroSegments({
    intro: { start: 5, end: 35 },
    recap: { start: 0, end: 5 },
    outro: { start: 1300, end: 1400 },
    segments: [
      { type: "intro", start: 34.9, end: 40 },
      { type: "preview", start: 1400, end: 1450 },
    ],
  });
  assert.deepEqual(
    segments.map((segment) => [segment.kind, segment.start, segment.end]),
    [
      ["recap", 0, 5],
      ["intro", 5, 40],
      ["outro", 1300, 1400],
      ["preview", 1400, 1450],
    ],
  );
});
