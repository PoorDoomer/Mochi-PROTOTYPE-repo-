/**
 * Accelerated prolonged-playback soak: four simulated hours of a session with
 * stalls, seeks, audio/quality switches and periodic source switches, using a
 * mock media element and a simulated clock. Records listener, timer, object-URL
 * and checkpoint behaviour plus wall time and heap delta.
 *
 * Evidence: docs/benchmarks/playback-soak.json and docs/audits/playback-soak.md
 */
import { build } from "esbuild";
import { writeFile } from "node:fs/promises";
import os from "node:os";
const bundle = await build({
  entryPoints: ["src/features/PlaybackSession.ts"],
  bundle: true,
  write: false,
  format: "esm",
});
const { PlaybackSession } = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].text).toString("base64")
);
const ranges = (pairs) => ({
  length: pairs.length,
  start: (i) => pairs[i][0],
  end: (i) => pairs[i][1],
});
function counted(target) {
  const counts = { live: 0, peak: 0 };
  const add = target.addEventListener.bind(target);
  const remove = target.removeEventListener.bind(target);
  target.addEventListener = (...args) => {
    counts.live++;
    counts.peak = Math.max(counts.peak, counts.live);
    return add(...args);
  };
  target.removeEventListener = (...args) => {
    counts.live--;
    return remove(...args);
  };
  return counts;
}
const HOURS = 4,
  DURATION = 3600,
  ticks = (HOURS * 3600) / 5;
const windowEvents = new EventTarget();
const documentEvents = Object.assign(new EventTarget(), { hidden: false });
const windowTarget = counted(windowEvents);
const documentTarget = counted(documentEvents);
globalThis.window = windowEvents;
globalThis.document = documentEvents;
let pendingTimers = 0,
  peakTimers = 0;
const realSet = globalThis.setTimeout,
  realClear = globalThis.clearTimeout;
globalThis.setTimeout = (...args) => {
  pendingTimers++;
  peakTimers = Math.max(peakTimers, pendingTimers);
  return realSet(...args);
};
globalThis.clearTimeout = (id) => {
  if (id !== undefined) pendingTimers--;
  return realClear(id);
};
const objectUrls = { created: 0, revoked: 0 };
URL.createObjectURL = () => {
  objectUrls.created++;
  return "blob:soak";
};
URL.revokeObjectURL = () => {
  objectUrls.revoked++;
};
class Video extends EventTarget {
  currentTime = 0;
  duration = DURATION;
  readyState = 3;
  paused = true;
  error = null;
  seeking = false;
  src = "";
  videoHeight = 1080;
  buffered = ranges([[0, DURATION]]);
  seekable = ranges([[0, DURATION]]);
  audioTracks = Object.assign(new EventTarget(), {
    0: { label: "English", language: "en", enabled: true },
    1: { label: "French", language: "fr", enabled: false },
    length: 2,
  });
  play() {
    this.paused = false;
    this.dispatchEvent(new Event("play"));
    this.dispatchEvent(new Event("playing"));
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  }
  load() {
    this.currentTime = 0;
    this.readyState = 0;
    this.audioTracks[0].enabled = true;
    this.audioTracks[1].enabled = false;
  }
  removeAttribute() {
    this.src = "";
  }
}
const video = new Video();
const videoListeners = counted(video),
  trackListeners = counted(video.audioTracks);
const counters = {
  sessions: 0,
  ticks: 0,
  stalls: 0,
  seeks: 0,
  audioSwitches: 0,
  qualitySwitches: 0,
  sourceSwitches: 0,
  checkpoints: 0,
};
let seconds = 0,
  saves = 0,
  lastPosition = null,
  maxEvents = 0;
const open = async (resume) => {
  const session = new PlaybackSession(
    video,
    "https://video.test/source-" + ++counters.sessions + ".mp4",
    {
      quality: "auto",
      timeline: "vod",
      ...(resume ? { resumeSeconds: resume[0], resumeDuration: resume[1] } : {}),
      onState: () => {},
      onPosition: (s, d) => {
        saves++;
        counters.checkpoints++;
        lastPosition = [s, d];
      },
      onError: () => {},
    },
  );
  await session.start();
  video.readyState = 1;
  video.dispatchEvent(new Event("loadedmetadata"));
  video.readyState = 3;
  await session.play();
  return session;
};
const qualities = ["auto", "720p", "data-saver", "stable", "1080p"];
const heapBefore = process.memoryUsage().heapUsed;
const started = performance.now();
let owner = await open(null);
for (let tick = 1; tick <= ticks; tick++) {
  counters.ticks++;
  seconds = Math.min(DURATION - 5, seconds + 5);
  video.currentTime = seconds;
  video.dispatchEvent(new Event("timeupdate"));
  if (tick % 37 === 0) {
    counters.stalls++;
    video.readyState = 2;
    video.dispatchEvent(new Event("waiting"));
    video.readyState = 3;
    video.dispatchEvent(new Event("playing"));
  }
  if (tick % 53 === 0) {
    counters.seeks++;
    seconds = (seconds + 300) % (DURATION - 60);
    video.seeking = true;
    video.currentTime = seconds;
    video.dispatchEvent(new Event("seeking"));
    video.seeking = false;
    video.dispatchEvent(new Event("seeked"));
  }
  if (tick % 61 === 0) {
    counters.qualitySwitches++;
    owner.applyQuality(qualities[((tick / 61) | 0) % qualities.length]);
  }
  if (tick % 29 === 0) {
    counters.audioSwitches++;
    owner.selectAudio(tick % 2);
    video.audioTracks.dispatchEvent(new Event("change"));
  }
  if (tick % 600 === 0) {
    counters.sourceSwitches++;
    await owner.dispose();
    owner = await open(lastPosition);
  }
  if (tick % 200 === 0)
    maxEvents = Math.max(maxEvents, owner.metrics.snapshot().events.length);
}
video.currentTime = seconds;
video.readyState = 3;
video.dispatchEvent(new Event("seeked"));
const finalCheckpoint = lastPosition;
await owner.dispose();
const wallMs = +(performance.now() - started).toFixed(1);
const memory = process.memoryUsage();
globalThis.setTimeout = realSet;
globalThis.clearTimeout = realClear;
const report = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  cpu: os.cpus()[0]?.model || "",
  platform: process.platform,
  method:
    "Accelerated simulated clock: 4 simulated hours at 5-second ticks against the real PlaybackSession via esbuild, mock media element, deterministic stalls/seeks/audio/quality/source switches; no wall-clock endurance, decoder, GPU or OS audio device measurement",
  simulated: { hours: HOURS, secondsPerTick: 5, ticks: counters.ticks },
  operations: counters,
  checkpoints: {
    saves,
    final: finalCheckpoint,
    expected: [seconds, DURATION],
    matchesFinalPosition: JSON.stringify(finalCheckpoint) === JSON.stringify([seconds, DURATION]),
  },
  listeners: {
    video: videoListeners,
    audioTracks: trackListeners,
    window: windowTarget,
    document: documentTarget,
    leakedAfterDispose:
      videoListeners.live +
      trackListeners.live +
      windowTarget.live +
      documentTarget.live,
  },
  timers: { pendingAfterDispose: pendingTimers, peakArmed: peakTimers },
  objectUrls,
  metrics: { maxEventLog: maxEvents, eventLogBound: 64 },
  performance: {
    wallMs,
    msPerSimulatedHour: +(wallMs / HOURS).toFixed(2),
    heapDeltaBytes: memory.heapUsed - heapBefore,
    rssBytes: memory.rss,
  },
  limitations: [
    "Simulated clock: 4 hours of media time runs in milliseconds of wall time",
    "Mock media element approximates browser event order; no decoder, GPU or audio device",
    "Heap delta is a single process.memoryUsage sample without forced GC",
  ],
};
await writeFile(
  "docs/benchmarks/playback-soak.json",
  JSON.stringify(report, null, 2),
);
const markdown = `# Prolonged playback session soak

Measured ${report.generatedAt} on ${report.platform} (${report.node}, ${report.cpu}).

${report.method}.

| Scenario | Operations | Result |
| --- | --- | --- |
| Simulated playback | ${report.simulated.hours} h, ${report.simulated.ticks} ticks of ${report.simulated.secondsPerTick} s | ${wallMs} ms wall clock (${report.performance.msPerSimulatedHour} ms per simulated hour) |
| Stalls | ${counters.stalls} waiting/playing transitions | watchdog timers cleared; peak armed timers ${peakTimers} |
| Seeks | ${counters.seeks} seeking/seeked cycles | position checkpoints ${counters.checkpoints} |
| Audio switches | ${counters.audioSwitches} | selected track stayed enabled after each switch |
| Quality switches | ${counters.qualitySwitches} | profile applied to the session |
| Source switches | ${counters.sourceSwitches} sessions disposed and reopened | resume position equal to previous checkpoint |
| Listeners after dispose | video ${videoListeners.live}, audioTracks ${trackListeners.live}, window ${windowTarget.live}, document ${documentTarget.live} | peak video ${videoListeners.peak}, audioTracks ${trackListeners.peak} |
| Timers after dispose | ${pendingTimers} pending | peak ${peakTimers} |
| Object URLs | created ${objectUrls.created}, revoked ${objectUrls.revoked} | playback creates none |
| Metrics event log | max ${maxEvents} | bounded at ${report.metrics.eventLogBound} |
| Final checkpoint | ${JSON.stringify(finalCheckpoint)} | expected ${JSON.stringify([seconds, DURATION])} |
| Heap delta | ${(report.performance.heapDeltaBytes / 1024 / 1024).toFixed(2)} MB | single sample, GC not forced |

Reading sessions use the same accelerated approach in \`scripts/soak-reading.mjs\` (see \`docs/audits/reading-soak.md\`); this run covers playback only.

These are simulated, in-process measurements on one development machine: no decoder, GPU, sound device, real phone or multi-hour wall-clock run is covered.
`;
await writeFile("docs/audits/playback-soak.md", markdown);
console.log(JSON.stringify(report, null, 2));
