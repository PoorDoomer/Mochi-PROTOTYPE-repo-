import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { readFile, stat, mkdir, writeFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import os from "node:os";
import { probeMedia, segmentArguments } from "../server/media/transcode.mjs";

const source = path.resolve(
  process.env.MOCHI_MEDIA_BENCH_SOURCE ||
    "tests/fixtures/player-generated/mochi-service-original.mkv",
);
const directory = path.resolve("audit-reports/media-benchmark");
await mkdir(directory, { recursive: true });
const size = (await stat(source)).size;
let readBytes = 0;
const server = createServer((req, res) => {
  const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
  const start = match ? Number(match[1]) : 0,
    end = match?.[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  res.writeHead(match ? 206 : 200, {
    "Content-Length": end - start + 1,
    "Accept-Ranges": "bytes",
    ...(match ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
  });
  const stream = createReadStream(source, { start, end });
  stream.on("data", (bytes) => (readBytes += bytes.length));
  stream.pipe(res);
  res.on("close", () => stream.destroy());
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const input = { url: "http://127.0.0.1:" + server.address().port, headers: "" };
try {
  const info = await probeMedia(input),
    samples = [];
  for (let run = 0; run < 3; run++)
    for (const variant of ["whole-file", "on-demand"]) {
      const output = path.join(directory, variant + "-" + run + ".ts"),
        measure = output + ".time";
      const index =
        variant === "whole-file"
          ? 0
          : Math.max(0, Math.floor(info.duration / 4) - 2);
      const args = segmentArguments(input, info, {
        index,
        height: 720,
        bitrate: 2600000,
        audioIndex: info.audio[0]?.index,
        output,
      });
      if (variant === "whole-file")
        args[args.indexOf("-t") + 1] = String(info.duration);
      readBytes = 0;
      const born = performance.now();
      await new Promise((resolve, reject) => {
        const child = spawn(
          process.env.MOCHI_BENCH_TIME || "/usr/bin/time",
          ["-o", measure, "-f", "%e %U %S %M", "ffmpeg", ...args],
          { stdio: "ignore" },
        );
        const timer = setTimeout(() => child.kill("SIGKILL"), 60000);
        child.on("error", reject);
        child.on("close", (code) => {
          clearTimeout(timer);
          code === 0 ? resolve() : reject(Error("Media benchmark failed."));
        });
      });
      const [elapsed, user, system, rss] = (await readFile(measure, "utf8"))
        .trim()
        .split(/\s+/)
        .map(Number);
      samples.push({
        variant,
        run,
        wallMs: performance.now() - born,
        childElapsedSeconds: elapsed,
        childCpuSeconds: user + system,
        childPeakRssBytes: rss * 1024,
        outputBytes: (await stat(output)).size,
        sourceReadBytes: readBytes,
        preparedSeconds: variant === "whole-file" ? info.duration : 4,
      });
      await rm(output);
      await rm(measure);
      console.log(JSON.stringify(samples.at(-1)));
    }
  await writeFile(
    "audit-reports/media-service-benchmarks.json",
    JSON.stringify(
      {
        conditions: {
          node: process.version,
          cpu: os.cpus()[0]?.model,
          sourceSeconds: info.duration,
          sourceBytes: size,
          source:
            "Original generated 720p/30fps MKV with two AAC audio tracks; only first audio encoded",
          output:
            "Same FFmpeg veryfast H.264 Main/720p, 2.6Mbps cap, 128kbps AAC, two encoder/decoder threads",
          runs: 3,
          limits:
            "Whole-file preparation versus one late requested four-second segment; different work completed, not a codec quality or frontend player superiority comparison. HTTP localhost, OS cache not flushed. I/O bytes count file reads, not verified delivered network bytes. RSS/CPU are measured for the FFmpeg child, not the whole service.",
        },
        samples,
      },
      null,
      2,
    ),
  );
} finally {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
