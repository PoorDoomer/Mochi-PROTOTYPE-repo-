import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  SubtitleSyncError,
  buildEnergyFingerprint,
  firstCueStartMs,
  normalizeSyncedSubtitle,
  sparseWindowCandidates,
  speechDecisions,
  subtitleShiftMs,
  subtitleSync,
  syncSubtitleWithOpenSubtitles,
  windowChunkDecibels,
} from "../server/native/subtitles.mjs";

const decodeMaskBit = (base64, frame) => {
  const bytes = Buffer.from(base64, "base64");
  return (bytes[frame >> 3] >> (7 - (frame & 7))) & 1;
};

test("sparse window candidates are non-overlapping and cover the target", () => {
  const windows = sparseWindowCandidates(3600000);
  assert.ok(windows.length >= 12);
  let covered = 0;
  for (const window of windows) {
    assert.equal(window.startMs % 10, 0);
    assert.equal(window.endMs % 10, 0);
    assert.ok(window.startMs >= 0);
    assert.ok(window.endMs <= 3600000);
    assert.ok(window.endMs - window.startMs >= 60000);
    covered += window.endMs - window.startMs;
  }
  for (let i = 0; i < windows.length; i++)
    for (let j = i + 1; j < windows.length; j++)
      assert.ok(
        windows[i].endMs <= windows[j].startMs ||
          windows[j].endMs <= windows[i].startMs,
        "windows must not overlap",
      );
  assert.ok(covered >= 3600000 * 0.2);
  assert.deepEqual(sparseWindowCandidates(60000), [
    { startMs: 0, endMs: 60000 },
  ]);
  assert.equal(sparseWindowCandidates(0).length, 0);
});

test("energy VAD drops lone hits and bridges gaps of up to eight chunks", () => {
  const noise = Array.from({ length: 40 }, () => -60);
  noise[4] = -10; // isolated single chunk: removed
  for (let i = 10; i < 14; i++) noise[i] = -20;
  for (let i = 14; i < 22; i++) noise[i] = -60; // gap of eight: bridged
  for (let i = 22; i < 26; i++) noise[i] = -20;
  for (let i = 26; i < 36; i++) noise[i] = -60; // gap of ten: stays silent
  for (let i = 36; i < 39; i++) noise[i] = -20;
  const decisions = speechDecisions(Float32Array.from(noise));
  assert.equal(decisions[4], 0);
  for (let i = 10; i < 26; i++) assert.equal(decisions[i], 1, "frame " + i);
  for (let i = 26; i < 36; i++) assert.equal(decisions[i], 0, "frame " + i);
  for (let i = 36; i < 39; i++) assert.equal(decisions[i], 1, "frame " + i);
  const decibels = windowChunkDecibels(
    Int16Array.from({ length: 1024 }, (_, i) => (i % 2 ? 16000 : -16000)),
  );
  assert.equal(decibels.length, 2);
  assert.ok(Math.abs(decibels[0] - decibels[1]) < 0.001);
  assert.ok(decibels[0] < -6 && decibels[0] > -7);
});

test("fingerprint envelope packs frames inside sparse windows only", () => {
  const durationMs = 180000;
  const windows = [
    {
      startMs: 30000,
      endMs: 90000,
      chunkDb: Float32Array.from({ length: 1875 }, (_, i) =>
        // 12 speech chunks followed by 28 silent chunks: an isolated pattern
        // that survives opening/closing and keeps the speech ratio moderate.
        i % 40 < 12 ? -20 : -60,
      ),
    },
  ];
  const { envelope, stats } = buildEnergyFingerprint({ durationMs, windows });
  assert.equal(envelope.v, 1);
  assert.equal(envelope.frame_ms, 10);
  assert.equal(envelope.duration_ms, durationMs);
  assert.equal(envelope.vad, "energy-v1");
  assert.equal(envelope.sample_rate, 16000);
  assert.equal(envelope.threshold, 0.5);
  assert.deepEqual(envelope.windows, [[30000, 90000]]);
  const bytes = Buffer.from(envelope.mask_b64, "base64");
  assert.equal(bytes.length, Math.ceil(Math.ceil(durationMs / 10) / 8));
  // Outside the window every bit is zero.
  for (let frame = 0; frame < 3000; frame++) {
    assert.equal(decodeMaskBit(envelope.mask_b64, frame), 0);
    if (frame < 30) assert.equal(decodeMaskBit(envelope.mask_b64, frame), 0);
  }
  for (let frame = 9000; frame < 18000; frame += 97)
    assert.equal(decodeMaskBit(envelope.mask_b64, frame), 0);
  assert.ok(stats.speechFrames > 0);
  assert.ok(stats.speechRatio > 0.005 && stats.speechRatio < 0.95);
  let counted = 0;
  for (let frame = 0; frame < Math.ceil(durationMs / 10); frame++)
    counted += decodeMaskBit(envelope.mask_b64, frame);
  assert.equal(counted, stats.speechFrames);
});

test("subtitle timestamp helpers cover SRT, WebVTT, ASS and shifts", () => {
  assert.equal(
    firstCueStartMs("1\n00:00:02,500 --> 00:00:04,000\nHello\n"),
    2500,
  );
  assert.equal(
    firstCueStartMs("WEBVTT\n\n00:01.250 --> 00:02.000\nHi\n"),
    1250,
  );
  assert.equal(
    firstCueStartMs(
      "[Script Info]\nScriptType: v4.00+\n[Events]\nDialogue: 0,0:01:02.30,0:01:04.00,Default,,0,0,0,,Hi\n",
    ),
    62300,
  );
  assert.equal(firstCueStartMs("no cues"), 0);
  assert.equal(subtitleShiftMs({ offset_ms: -2340, scale: 1 }, 5000), -2340);
  assert.equal(
    subtitleShiftMs({ offset_ms: 500, scale: 1.043 }, 60000),
    3080,
  );
  const vtt = normalizeSyncedSubtitle(
    "\uFEFFWEBVTT\r\n\r\n00:00:01.000 --> 00:00:02.000\r\nHi\r\n",
  );
  assert.ok(vtt.startsWith("WEBVTT\n"));
  assert.ok(!vtt.includes("\r"));
  const converted = normalizeSyncedSubtitle(
    "1\n00:00:01,250 --> 00:00:02,500\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n",
  );
  assert.ok(converted.startsWith("WEBVTT\n\n"));
  assert.ok(converted.includes("00:00:01.250 --> 00:00:02.500"));
  assert.ok(!/\n1\n00:00/.test(converted));
  assert.throws(
    () =>
      normalizeSyncedSubtitle(
        "[Script Info]\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,Hi",
        "vtt",
      ),
    (error) =>
      error instanceof SubtitleSyncError && error.code === "subtitle_format",
  );
});

test("OpenSubtitles sync client submits fingerprint, polls and returns VTT", async () => {
  const requests = [];
  let polls = 0;
  const fetchImpl = async (url, options = {}) => {
    const target = String(url);
    requests.push({ url: target, options });
    if (target === "https://sync.example/v1/jobs" && options.method === "POST") {
      assert.ok(options.body instanceof FormData);
      assert.equal(options.headers["Idempotency-Key"], "qa-key");
      assert.match(options.headers["User-Agent"], /^Mochi-Desktop\/test$/);
      assert.equal(
        options.body.get("subtitle_text"),
        "1\n00:00:05,000 --> 00:00:07,000\nHello\n",
      );
      const fingerprint = JSON.parse(await options.body.get("fingerprint").text());
      assert.equal(fingerprint.v, 1);
      assert.equal(fingerprint.vad, "energy-v1");
      const syncOptions = JSON.parse(options.body.get("options"));
      assert.equal(syncOptions.return_format, "vtt");
      return Response.json(
        {
          job_id: "j_qa1",
          status_url: "/v1/jobs/j_qa1",
          accepted_tier: "fingerprint",
        },
        { status: 202 },
      );
    }
    if (target === "https://sync.example/v1/jobs/j_qa1") {
      polls++;
      if (polls === 1)
        return Response.json({ status: "processing", progress: 0.5, stage: "correlate" });
      return Response.json({
        status: "done",
        progress: 1,
        result: {
          transform: {
            type: "linear",
            offset_ms: -2000,
            scale: 1.01,
            anchors: null,
            confidence: 0.93,
          },
          engine_used: "correlate",
          subtitle_url: "/v1/jobs/j_qa1/subtitle",
          cached_alignment: true,
          warnings: [
            { code: "low_confidence", message: "Double-check the timing." },
          ],
        },
      });
    }
    if (target === "https://sync.example/v1/jobs/j_qa1/subtitle")
      return new Response(
        "WEBVTT\n\n00:00:03.000 --> 00:00:05.000\nHello\n",
        { status: 200, headers: { "content-type": "text/vtt" } },
      );
    if (target === "https://sync.example/v1/jobs/j_qa1" && options.method === "DELETE")
      return new Response(null, { status: 204 });
    throw Error("Unexpected request " + target);
  };
  const stages = [];
  const result = await syncSubtitleWithOpenSubtitles({
    subtitleText: "1\n00:00:05,000 --> 00:00:07,000\nHello\n",
    fingerprint: {
      v: 1,
      frame_ms: 10,
      vad: "energy-v1",
      mask_b64: "AA==",
    },
    baseUrl: "https://sync.example/v1",
    fetchImpl,
    pollMs: 0,
    idempotencyKey: "qa-key",
    userAgent: "Mochi-Desktop/test",
    onProgress: (progress) => stages.push(progress.stage),
  });
  assert.ok(result.text.startsWith("WEBVTT\n\n00:00:03.000 --> 00:00:05.000"));
  assert.equal(result.format, "vtt");
  assert.equal(result.transform.type, "linear");
  assert.equal(result.transform.offset_ms, -2000);
  assert.equal(result.transform.scale, 1.01);
  assert.equal(result.confidence, 0.93);
  assert.equal(result.shiftMs, -2000 + 5000 * 0.01);
  assert.equal(result.engine, "correlate");
  assert.equal(result.cachedAlignment, true);
  assert.equal(result.warnings[0].code, "low_confidence");
  assert.deepEqual(stages, [
    "uploading",
    "matching",
    "matching",
    "finishing",
  ]);
  assert.ok(requests.some((r) => r.options.method === "DELETE"));
});

test("OpenSubtitles sync client maps rate limits, failures and bad responses", async () => {
  const fingerprint = { v: 1, frame_ms: 10, mask_b64: "AA==" };
  const subtitleText = "1\n00:00:05,000 --> 00:00:07,000\nHello\n";
  await assert.rejects(
    syncSubtitleWithOpenSubtitles({
      subtitleText,
      fingerprint,
      baseUrl: "https://sync.example/v1",
      fetchImpl: async () =>
        Response.json({ error: { code: "rate_limited", message: "slow down" } }, { status: 429 }),
      pollMs: 0,
    }),
    (error) =>
      error instanceof SubtitleSyncError &&
      error.code === "rate_limited" &&
      error.status === 429 &&
      /busy right now/.test(error.message),
  );
  await assert.rejects(
    syncSubtitleWithOpenSubtitles({
      subtitleText,
      fingerprint,
      baseUrl: "https://sync.example/v1",
      pollMs: 0,
      fetchImpl: async (url, options = {}) => {
        if (options.method === "POST")
          return Response.json({ job_id: "j_bad", status_url: "/v1/jobs/j_bad" }, { status: 202 });
        if (options.method === "DELETE") return new Response(null, { status: 204 });
        return Response.json({
          status: "failed",
          error: { code: "fingerprint_degenerate", message: "no speech" },
        });
      },
    }),
    (error) =>
      error instanceof SubtitleSyncError &&
      error.code === "fingerprint_degenerate" &&
      /not have enough clear speech/.test(error.message),
  );
  await assert.rejects(
    syncSubtitleWithOpenSubtitles({
      subtitleText,
      fingerprint,
      baseUrl: "https://sync.example/v1",
      pollMs: 0,
      fetchImpl: async () =>
        Response.json({ job_id: "j_x", status_url: "https://evil.example/v1/jobs/j_x" }, { status: 202 }),
    }),
    (error) =>
      error instanceof SubtitleSyncError &&
      error.code === "unexpected_response",
  );
  await assert.rejects(
    syncSubtitleWithOpenSubtitles({
      subtitleText: "too short",
      fingerprint,
      baseUrl: "https://sync.example/v1",
      fetchImpl: async () => {
        throw Error("network should not be called");
      },
    }),
    (error) => error instanceof SubtitleSyncError,
  );
});

test("local video staging writes chunks and cleans up", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "mochi-sync-test-"));
  const sync = subtitleSync({ tempDir: dir });
  try {
    const { uploadId } = await sync.beginUpload();
    await sync.appendUpload(uploadId, new Uint8Array([1, 2, 3]));
    await sync.appendUpload(uploadId, new Uint8Array([4, 5]));
    const finished = await sync.finishUpload(uploadId);
    assert.equal(finished.bytes, 5);
    const file = path.join(dir, uploadId + ".media");
    assert.deepEqual([...await readFile(file)], [1, 2, 3, 4, 5]);
    await sync.cancelUpload(uploadId);
    await assert.rejects(readFile(file), { code: "ENOENT" });
  } finally {
    sync.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
