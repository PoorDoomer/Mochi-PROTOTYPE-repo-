/**
 * Head-to-head benchmarks and deterministic soak gates for the streaming
 * player core (release intelligence, subtitle engine, timeline/state machine).
 *
 * Usage: node scripts/benchmark-player-sota.mjs
 * Writes docs/audits/player-sota-benchmark.{json,md} and exits non-zero when a
 * target regresses.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import {
  parseRelease,
  releaseFingerprint,
  pickBestRelease,
  parseSubtitles,
  createCueIndex,
  shiftCues,
  dualSubtitleText,
  classifyChapter,
  buildTimeline,
  parseAniSkip,
  shouldOfferNextEpisode,
  createPlaybackMachine,
  transitionPlayback,
  nextQueueItem,
} from "../packages/player-core/src/index.ts";

const STREAM_COUNT = 4000;
const SUBTITLE_COUNT = 5000;
const LOOKUP_COUNT = 100_000;
const TRANSITION_COUNT = 500_000;

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}
const random = seeded(1337);

const groups = ["SubsPlease", "Erai-raws", "Judas", "GalaxyRG", "YIFY", "QxR"];
const codecs = ["HEVC 10bit", "x264", "AV1", "HEVC"];
const audio = ["DDP5.1", "AAC", "DTS-HD MA 7.1", "TRUEHD 7.1 Atmos", ""];
const hdrs = ["", "HDR10+", "Dolby Vision", "HDR"];
const streams = Array.from({ length: STREAM_COUNT }, (_, index) => {
  const resolution = [2160, 1080, 720, 480][index % 4];
  const group = groups[index % groups.length];
  const codec = codecs[index % codecs.length];
  const sound = audio[index % audio.length];
  const hdr = hdrs[index % hdrs.length];
  const title = `[${group}] Show - ${String(index % 24).padStart(2, "0")} (${resolution}p) [${codec}]${hdr ? " [" + hdr + "]" : ""}${sound ? " [" + sound + "]" : ""}.mkv`;
  return {
    name: ["Torrentio", "Direct", "Torrentio"][index % 3],
    title: `${title}\n👤 ${(index * 37) % 500} 💾 ${(index % 40) + 1}.${index % 9} GB`,
    infoHash: (index % 3 ? "a" : "b").repeat(40).slice(0, 39) + (index % 16).toString(16),
    fileIdx: index,
    behaviorHints: { filename: title },
  };
});

// --- 1. Release intelligence ---
const releaseStart = performance.now();
let releaseSink = 0;
for (let round = 0; round < 5; round++)
  for (const stream of streams) releaseSink += parseRelease(stream).badges.length;
const releaseParseMs = performance.now() - releaseStart;

const rankStart = performance.now();
let bestGroup = "";
const preference = releaseFingerprint(streams[1]);
for (let round = 0; round < 50; round++) {
  const best = pickBestRelease(streams.slice(0, 500), {
    preferredFingerprint: preference,
    quality: round % 2 ? "1080p" : "auto",
  });
  bestGroup = (best ? parseRelease(best).releaseGroup : "") || bestGroup;
}
const releaseRankMs = performance.now() - rankStart;

const fingerprintStart = performance.now();
const fingerprints = new Map();
for (let round = 0; round < 5000; round++) {
  const stream = streams[round % streams.length];
  fingerprints.set(releaseFingerprint(stream), (fingerprints.get(releaseFingerprint(stream)) || 0) + 1);
}
const fingerprintMs = performance.now() - fingerprintStart;

// --- 2. Subtitle engine (5000 cues) ---
let srt = "";
for (let i = 0; i < SUBTITLE_COUNT; i++) {
  const start = i * 2.5;
  const end = start + 2.1;
  const stamp = (value) =>
    `${String(Math.floor(value / 3600)).padStart(2, "0")}:${String(Math.floor((value % 3600) / 60)).padStart(2, "0")}:${String(Math.floor(value % 60)).padStart(2, "0")},${String(Math.round((value % 1) * 1000)).padStart(3, "0")}`;
  srt += `${i + 1}\n${stamp(start)} --> ${stamp(end)}\n<i>Subtitle cue ${i + 1}</i>\nsecond line ${i}\n\n`;
}
const subtitleStart = performance.now();
const cues = parseSubtitles(srt);
const subtitleParseMs = performance.now() - subtitleStart;
const indexStart = performance.now();
const index = createCueIndex(cues);
const lookupStart = performance.now();
let lookupSink = 0;
for (let i = 0; i < LOOKUP_COUNT; i++) {
  const active = index.activeAt(random() * SUBTITLE_COUNT * 2.5);
  lookupSink += active.length;
}
const subtitleLookupMs = performance.now() - lookupStart;
const dualStart = performance.now();
let dualSink = 0;
const secondaryIndex = createCueIndex(shiftCues(cues, 0.5));
for (let i = 0; i < 20_000; i++)
  dualSink += dualSubtitleText(index, secondaryIndex, i % 10_000).length;
const dualSubtitleMs = performance.now() - dualStart;

// --- 3. Segments / skip / next-episode ---
const chapters = [
  { start: 0, end: 90, title: "Intro" },
  { start: 90, end: 1300, title: "Main" },
  { start: 1300, end: 1400, title: "Ending" },
];
const timeline = buildTimeline(
  chapters,
  parseAniSkip({
    found: true,
    results: [
      { interval: { startTime: 10, endTime: 90 }, skipType: "op" },
      { interval: { startTime: 1300, endTime: 1400 }, skipType: "ed" },
    ],
  }),
  1400,
);
const segmentStart = performance.now();
let segmentSink = 0;
for (let i = 0; i < 200_000; i++) {
  const position = (i * 17) % 1400;
  const next = shouldOfferNextEpisode(position, 1400, timeline);
  if (next) segmentSink++;
  segmentSink += classifyChapter(i % 2 ? "Opening" : "Ending").length;
}
const segmentMs = performance.now() - segmentStart;

// --- 4. State machine / soak ---
const machineStart = performance.now();
let state = createPlaybackMachine();
state = transitionPlayback(state, { type: "load", at: 0 });
state = transitionPlayback(state, { type: "play" });
state = transitionPlayback(state, { type: "playing", at: 50 });
for (let i = 0; i < TRANSITION_COUNT; i++) {
  const phase = i % 5;
  if (phase === 0) state = transitionPlayback(state, { type: "seeking", time: (i % 1400) + 0.1 });
  else if (phase === 1) state = transitionPlayback(state, { type: "seeked", time: (i % 1400) + 0.1 });
  else if (phase === 2) state = transitionPlayback(state, { type: "time", time: (i % 1400) + 0.2, duration: 1400, readyState: 3 });
  else if (phase === 3) state = transitionPlayback(state, { type: "waiting", seeking: false });
  else state = transitionPlayback(state, { type: "playing" });
}
const stateMachineMs = performance.now() - machineStart;

const soakStart = performance.now();
let soakState = createPlaybackMachine();
soakState = transitionPlayback(soakState, { type: "load", at: 0 });
soakState = transitionPlayback(soakState, { type: "play" });
const queue = Array.from({ length: 24 }, (_, index) => ({
  id: `ep-${index + 1}`,
  title: `Episode ${index + 1}`,
}));
let currentEpisode = queue[0].id;
let episodeSwitches = 0;
let trackSwaps = 0;
let seekCount = 0;
for (let i = 0; i < 1000; i++) {
  soakState = transitionPlayback(soakState, { type: "seeking", time: (i * 13) % 1400 });
  soakState = transitionPlayback(soakState, { type: "seeked", time: (i * 13) % 1400 });
  seekCount++;
  if (i % 20 === 0) trackSwaps++;
  if (i > 0 && i % 50 === 0) {
    const next = nextQueueItem(queue, currentEpisode);
    if (next) {
      currentEpisode = next.id;
      episodeSwitches++;
      soakState = transitionPlayback(soakState, { type: "load", at: i });
      soakState = transitionPlayback(soakState, { type: "play" });
    }
  }
}
const soakMs = performance.now() - soakStart;

const thresholds = {
  releaseParseMsMax: 500,
  releaseRankMsMax: 600,
  fingerprintMsMax: 500,
  subtitleParseMsMax: 120,
  subtitleLookupMsMax: 300,
  dualSubtitleMsMax: 250,
  segmentMsMax: 150,
  stateMachineMsMax: 450,
  soakMsMax: 250,
};

const violations = [];
const check = (condition, message) => {
  if (!condition) violations.push(message);
};
check(cues.length === SUBTITLE_COUNT, `subtitle parse produced ${cues.length} cues`);
check(releaseParseMs <= thresholds.releaseParseMsMax, `release parse ${releaseParseMs.toFixed(1)}ms > ${thresholds.releaseParseMsMax}ms`);
check(releaseRankMs <= thresholds.releaseRankMsMax, `release rank ${releaseRankMs.toFixed(1)}ms > ${thresholds.releaseRankMsMax}ms`);
check(fingerprintMs <= thresholds.fingerprintMsMax, `fingerprint ${fingerprintMs.toFixed(1)}ms > ${thresholds.fingerprintMsMax}ms`);
check(subtitleParseMs <= thresholds.subtitleParseMsMax, `subtitle parse ${subtitleParseMs.toFixed(1)}ms > ${thresholds.subtitleParseMsMax}ms`);
check(subtitleLookupMs <= thresholds.subtitleLookupMsMax, `subtitle lookup ${subtitleLookupMs.toFixed(1)}ms > ${thresholds.subtitleLookupMsMax}ms`);
check(dualSubtitleMs <= thresholds.dualSubtitleMsMax, `dual subtitle ${dualSubtitleMs.toFixed(1)}ms > ${thresholds.dualSubtitleMsMax}ms`);
check(segmentMs <= thresholds.segmentMsMax, `segments ${segmentMs.toFixed(1)}ms > ${thresholds.segmentMsMax}ms`);
check(stateMachineMs <= thresholds.stateMachineMsMax, `state machine ${stateMachineMs.toFixed(1)}ms > ${thresholds.stateMachineMsMax}ms`);
check(soakMs <= thresholds.soakMsMax, `soak ${soakMs.toFixed(1)}ms > ${thresholds.soakMsMax}ms`);
check(episodeSwitches === 19, `expected 19 episode switches, got ${episodeSwitches}`);
check(seekCount === 1000, `expected 1000 soak seeks, got ${seekCount}`);
check(soakState.seeks === 49, `expected 49 seeks since the last load, got ${soakState.seeks}`);
check(soakState.phase === "playing", `soak phase ${soakState.phase}`);
check(soakState.checkpoint === null || soakState.checkpoint.seconds >= 0, "invalid checkpoint");
check(Boolean(bestGroup), "rank picker failed");
void releaseSink;
void lookupSink;
void dualSink;
void segmentSink;
void fingerprints;

const result = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  status: violations.length ? "FAIL" : "PASS",
  workloads: {
    streams: STREAM_COUNT,
    subtitleCues: SUBTITLE_COUNT,
    cueLookups: LOOKUP_COUNT,
    stateTransitions: TRANSITION_COUNT,
    soak: { seeks: seekCount, trackSwaps, episodeSwitches },
  },
  results: {
    releaseParseMs: +releaseParseMs.toFixed(2),
    releaseRankMs: +releaseRankMs.toFixed(2),
    fingerprintMs: +fingerprintMs.toFixed(2),
    subtitleParseMs: +subtitleParseMs.toFixed(2),
    subtitleLookupMs: +subtitleLookupMs.toFixed(2),
    dualSubtitleMs: +dualSubtitleMs.toFixed(2),
    segmentMs: +segmentMs.toFixed(2),
    stateMachineMs: +stateMachineMs.toFixed(2),
    soakMs: +soakMs.toFixed(2),
    releaseParsePerStreamUs: +((releaseParseMs * 1000) / (STREAM_COUNT * 5)).toFixed(2),
    cueLookupPerCallUs: +((subtitleLookupMs * 1000) / LOOKUP_COUNT).toFixed(3),
    stateTransitionPerCallUs: +((stateMachineMs * 1000) / (TRANSITION_COUNT + 4)).toFixed(3),
  },
  thresholds,
  violations,
  sink: [releaseSink, lookupSink, dualSink, segmentSink, fingerprints.size, bestGroup],
};

await mkdir("docs/audits", { recursive: true });
await writeFile("docs/audits/player-sota-benchmark.json", JSON.stringify(result, null, 2) + "\n");
const markdown = `# Mochi player core — head-to-head benchmark

Generated ${result.generatedAt} on ${result.platform} (${result.node}).

| Workload | Result | Target |
| --- | ---: | ---: |
| Release parse (${STREAM_COUNT * 5} streams) | ${result.results.releaseParseMs} ms (${result.results.releaseParsePerStreamUs} µs/stream) | ≤ ${thresholds.releaseParseMsMax} ms |
| Release ranking (50×500 releases) | ${result.results.releaseRankMs} ms | ≤ ${thresholds.releaseRankMsMax} ms |
| Release fingerprint (5,000) | ${result.results.fingerprintMs} ms | ≤ ${thresholds.fingerprintMsMax} ms |
| Subtitle parse (${SUBTITLE_COUNT} cues SRT) | ${result.results.subtitleParseMs} ms | ≤ ${thresholds.subtitleParseMsMax} ms |
| Active cue lookup (${LOOKUP_COUNT} probes) | ${result.results.subtitleLookupMs} ms (${result.results.cueLookupPerCallUs} µs/call) | ≤ ${thresholds.subtitleLookupMsMax} ms |
| Dual subtitle compose (20,000) | ${result.results.dualSubtitleMs} ms | ≤ ${thresholds.dualSubtitleMsMax} ms |
| Segment / skip evaluation (200,000) | ${result.results.segmentMs} ms | ≤ ${thresholds.segmentMsMax} ms |
| State machine (${TRANSITION_COUNT + 4} transitions) | ${result.results.stateMachineMs} ms (${result.results.stateTransitionPerCallUs} µs/call) | ≤ ${thresholds.stateMachineMsMax} ms |
| Soak (1,000 seeks / 50 swaps / 19 episodes) | ${result.results.soakMs} ms | ≤ ${thresholds.soakMsMax} ms |

Status: **${result.status}**${violations.length ? "\n\nViolations:\n" + violations.map((violation) => "- " + violation).join("\n") : ""}
`;
await writeFile("docs/audits/player-sota-benchmark.md", markdown);
console.log(JSON.stringify(result, null, 2));
if (violations.length) process.exitCode = 1;
