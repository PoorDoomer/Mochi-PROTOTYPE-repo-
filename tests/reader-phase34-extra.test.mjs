import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_TTS_SETTINGS,
  loadTtsSettings,
  nextTtsRate,
  normalizeTtsSettings,
  pickTtsVoice,
  saveTtsSettings,
  splitTtsChunks,
  ttsAvailable,
  ttsVoices,
} from "../src/core/reader/tts.ts";
import {
  failureVerdict,
  recoverySuggestions,
  recoverySummary,
} from "../src/core/reader/source-recovery.ts";
import {
  loadPdfSettingsFrom,
  normalizePdfSettings,
  savePdfSettingsTo,
} from "../src/core/reader/pdf-settings.ts";
import {
  readerBarAppearance,
  readerRootSurface,
} from "../src/core/reader/appearance.ts";
import {
  atBookEnd,
  mergeReaderProgress,
} from "../src/core/progress.ts";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
}

test("TTS settings normalize, persist, select voices and chunk long text", () => {
  assert.deepEqual(normalizeTtsSettings({ rate: 99, autoAdvance: true }), {
    voiceURI: "",
    rate: 2.5,
    pitch: 1,
    autoAdvance: true,
  });
  assert.equal(normalizeTtsSettings({ rate: 0.1 }).rate, 0.5);
  assert.equal(normalizeTtsSettings(null).rate, DEFAULT_TTS_SETTINGS.rate);
  const storage = memoryStorage();
  saveTtsSettings({ voiceURI: "fr-voice", rate: 1.5, autoAdvance: true }, storage);
  const loaded = loadTtsSettings(storage);
  assert.equal(loaded.voiceURI, "fr-voice");
  assert.equal(loaded.rate, 1.5);
  assert.equal(loaded.autoAdvance, true);

  const voices = ttsVoices({
    getVoices: () => [
      { voiceURI: "en2", name: "English 2", lang: "en-GB", localService: false },
      { voiceURI: "fr1", name: "French 1", lang: "fr-FR", localService: true },
      { voiceURI: "en1", name: "English 1", lang: "en-US", localService: true },
    ],
  });
  assert.equal(voices[0].localService, true, "local voices sort first");
  assert.deepEqual(
    voices.map((voice) => voice.voiceURI),
    ["en1", "fr1", "en2"],
  );
  assert.equal(pickTtsVoice(voices, "en2", "fr")?.voiceURI, "en2");
  assert.equal(pickTtsVoice(voices, "missing", "en-US")?.voiceURI, "en1");
  assert.equal(pickTtsVoice([], "", "en"), undefined);

  const text = ("A quiet lantern waits beside the window. ").repeat(25);
  const chunks = splitTtsChunks(text, 120);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 120));
  assert.equal(chunks.join(" ").replace(/\s+/g, " ").trim(), text.trim());
  assert.deepEqual(splitTtsChunks("   "), []);
  assert.equal(nextTtsRate(1, 0.25), 1.25);
  assert.equal(nextTtsRate(2.5, 0.5), 2.5);
  assert.equal(ttsAvailable(null), false);
  assert.equal(ttsAvailable({ speechSynthesis: {}, SpeechSynthesisUtterance: {} }), false);
  assert.equal(
    ttsAvailable({ speechSynthesis: { speak() {} }, SpeechSynthesisUtterance: {} }),
    true,
  );
});

test("recovery suggestions classify health and propose batch retry, health and editions", () => {
  const timeout = failureVerdict("The operation was aborted due to timeout");
  assert.equal(timeout.state, "degraded");
  assert.equal(timeout.reason, "timeout");
  assert.equal(recoverySummary(timeout), "Source degraded (timeout)");

  const batch = recoverySuggestions({
    error: "The operation was aborted due to timeout",
    failedCount: 4,
    sourceName: "MangaDex",
    hasEditions: true,
    online: true,
  });
  const actions = batch.map((item) => item.action);
  assert.ok(actions.includes("batch-retry"));
  assert.ok(actions.includes("source-health"));
  assert.ok(actions.includes("healthy-edition"));
  assert.match(batch.find((item) => item.action === "batch-retry").label, /Retry all 4 failed pages/);

  const refused = failureVerdict({ message: "Source returned 403." });
  assert.equal(refused.state, "dead");
  assert.equal(refused.reason, "refused");
  const offline = recoverySuggestions({ error: "", online: false, hasEditions: true });
  assert.ok(offline.some((item) => item.action === "source-health"));
});

test("PDF settings normalize and persist", () => {
  const storage = memoryStorage();
  const defaults = loadPdfSettingsFrom(storage);
  assert.deepEqual(defaults, {
    fit: "page",
    layout: "single",
    zoom: 1,
    autoCrop: false,
    night: false,
  });
  savePdfSettingsTo(
    { fit: "width", layout: "continuous", zoom: 1.5, autoCrop: true, night: true },
    storage,
  );
  assert.deepEqual(loadPdfSettingsFrom(storage), {
    fit: "width",
    layout: "continuous",
    zoom: 1.5,
    autoCrop: true,
    night: true,
  });
  assert.equal(normalizePdfSettings({ zoom: 99, fit: "bogus" }).zoom, 1);
  assert.equal(normalizePdfSettings({ fit: "bogus" }).fit, "page");
});

test("theme-synced bars and monotonic file reader completion", () => {
  assert.deepEqual(readerBarAppearance({ surface: "theater" }), {
    lightBars: false,
    backgroundColor: "#0f0e13",
  });
  assert.deepEqual(readerBarAppearance({ surface: "ink" }), {
    lightBars: false,
    backgroundColor: "#0f0e13",
  });
  assert.deepEqual(readerBarAppearance({ surface: "paper", theme: "midnight" }), {
    lightBars: false,
    backgroundColor: "#1c1824",
  });
  assert.deepEqual(
    readerBarAppearance({ surface: "paper", theme: "midnight", explicitPaper: true }),
    { lightBars: true, backgroundColor: "#f2ede5" },
  );
  assert.equal(readerRootSurface({ isVideo: true }), "theater");
  assert.equal(readerRootSurface({ isVideo: false, mangaBackground: "ink" }), "ink");
  assert.equal(readerRootSurface({ isVideo: false }), "paper");

  // Re-reading earlier pages never lowers progress or drops Completed.
  const reread = mergeReaderProgress({
    previousProgress: 80,
    previousShelf: "In progress",
    nextProgress: 20,
    total: 100,
  });
  assert.equal(reread.progress, 80);
  assert.equal(reread.shelf, "In progress");
  const finished = mergeReaderProgress({
    previousProgress: 80,
    previousShelf: "In progress",
    nextProgress: 100,
    total: 100,
  });
  assert.equal(finished.progress, 100);
  assert.equal(finished.shelf, "Completed");
  const afterFinish = mergeReaderProgress({
    previousProgress: 100,
    previousShelf: "Completed",
    nextProgress: 10,
    total: 100,
  });
  assert.equal(afterFinish.progress, 100);
  assert.equal(afterFinish.shelf, "Completed");
  const explicit = mergeReaderProgress({
    previousProgress: 10,
    nextProgress: 10,
    total: 100,
    completed: true,
  });
  assert.equal(explicit.shelf, "Completed");
  assert.equal(atBookEnd({ page: 1, total: 2, step: 1 }), true);
  assert.equal(atBookEnd({ page: 0, total: 2, step: 1 }), false);
  assert.equal(atBookEnd({ page: 0, total: 0, step: 1 }), false);
});
