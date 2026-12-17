import { build } from "esbuild";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";
const phase = process.argv.includes("--before")
  ? "before"
  : process.argv.includes("--reference")
    ? "reference"
    : "after";
const baseline = path.resolve(
  process.env.MOCHI_PLAYER_BASELINE ||
    "tests/benchmarks/baseline-video-player.tsx",
);
const player =
  phase === "before" ? baseline : path.resolve("src/features/VideoPlayer.tsx");
const out = path.resolve(".player-bench", phase);
await mkdir(out, { recursive: true });
const entry = path.join(out, "entry.tsx");
await writeFile(
  entry,
  phase === "reference"
    ? `
const params=new URLSearchParams(location.search),protocol=params.get('protocol');const v=document.createElement('video');v.className='video-reader';v.playsInline=true;v.preload='metadata';document.getElementById('app').append(v);const b=document.createElement('button');b.textContent='Play video';let want=false;const play=()=>v.play().catch(e=>window.__errors.push(e.name));b.onclick=()=>{want=true;if(v.readyState>=2)play();};v.addEventListener('canplay',()=>{if(want&&v.paused)play();});document.getElementById('app').append(b);window.__errors=[];window.__positions=[];const src='/fixtures/'+(protocol==='hls'?'master.m3u8':protocol==='dash'?'manifest.mpd':'direct.mp4');
if(protocol==='hls'){const{default:Hls}=await import('hls.js');const h=new Hls();h.attachMedia(v);h.loadSource(src);h.on(Hls.Events.ERROR,(_,e)=>{if(e.fatal)window.__errors.push(e.details);});}else if(protocol==='dash'){const{default:shaka}=await import('shaka-player');shaka.polyfill.installAll();const p=new shaka.Player();await p.attach(v);await p.load(src);}else v.src=src;`
    : `import React,{useRef} from 'react';import{createRoot}from'react-dom/client';import{VideoPlayer}from ${JSON.stringify(player)};
const params=new URLSearchParams(location.search);const source='/fixtures/'+(params.get('protocol')==='hls'?'master.m3u8':params.get('protocol')==='dash'?'manifest.mpd':'direct.mp4');window.__errors=[];window.__positions=[];
function App(){const ref=useRef(null);return <VideoPlayer source={source} subtitle="" resume={0} videoRef={ref} onProgress={()=>{}} onPosition={(seconds,duration)=>window.__positions.push({seconds,duration})} onError={e=>window.__errors.push(e)}/>;}createRoot(document.getElementById('app')).render(<App/>);`,
);
await build({
  entryPoints: [entry],
  outdir: out,
  bundle: true,
  jsx: "automatic",
  format: "esm",
  splitting: true,
  minify: true,
  target: "es2022",
  nodePaths: [path.resolve("node_modules")],
  plugins: [
    {
      name: "benchmark-store",
      setup(b) {
        b.onResolve({ filter: /core\/Store$/ }, () => ({
          path: "store",
          namespace: "bench",
        }));
        b.onLoad({ filter: /.*/, namespace: "bench" }, () => ({
          contents: `import {useState}from'react';export function useApp(){const[prefs,set]=useState({player:'mochi',videoVolume:1,videoSpeed:1,subtitleOffset:0,videoQuality:new URLSearchParams(location.search).get('quality')||'auto',reducedMotion:true});return {prefs,setPrefs:value=>set(p=>({...p,...value})),toast:()=>{}}}`,
          loader: "js",
          resolveDir: process.cwd(),
        }));
      },
    },
  ],
});
await writeFile(
  path.join(out, "index.html"),
  '<html><head><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/style.css"></head><body style="margin:0"><div id="app"></div><script type="module" src="/entry.js"></script></body></html>',
);
const files = path.resolve("tests/fixtures/player-generated");
const mime = (p) =>
  p.endsWith(".js")
    ? "text/javascript"
    : p.endsWith(".css")
      ? "text/css"
      : p.endsWith(".m3u8")
        ? "application/vnd.apple.mpegurl"
        : p.endsWith(".mpd")
          ? "application/dash+xml"
          : p.endsWith(".ts")
            ? "video/mp2t"
            : p.endsWith(".html")
              ? "text/html"
              : "video/mp4";
let failures = 0,
  bytes = 0,
  requests = 0;
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://local");
    const fixture = url.pathname.startsWith("/fixtures/");
    const root = fixture ? files : out;
    let file = fixture
      ? path.resolve(files, "." + url.pathname.slice("/fixtures".length))
      : url.pathname === "/style.css"
        ? path.resolve("src/styles.css")
        : path.resolve(
            out,
            "." + (url.pathname === "/" ? "/index.html" : url.pathname),
          );
    if (
      file !== path.resolve("src/styles.css") &&
      !file.startsWith(root + path.sep)
    )
      throw Error("Path");
    if (fixture) {
      requests++;
      if (failures > 0 && url.pathname.endsWith(".ts")) {
        failures--;
        res.writeHead(503).end();
        return;
      }
    }
    const body = await readFile(file);
    let start = 0,
      end = body.length - 1,
      status = 200;
    if (req.headers.range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
      if (match) {
        start = Number(match[1]);
        end = match[2] ? Math.min(Number(match[2]), end) : end;
        status = 206;
      }
    }
    if (start > end || start >= body.length) {
      res.writeHead(416).end();
      return;
    }
    res.writeHead(status, {
      "Content-Type": mime(file),
      "Content-Length": end - start + 1,
      "Cache-Control": "no-store",
      ...(status === 206
        ? {
            "Content-Range": `bytes ${start}-${end}/${body.length}`,
            "Accept-Ranges": "bytes",
          }
        : {}),
    });
    if (fixture) bytes += end - start + 1;
    res.end(body.subarray(start, end + 1));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({ headless: true });
const samples = [];
try {
  for (const protocol of process.env.MOCHI_BENCH_PROTOCOLS?.split(",") || [
    "direct",
    "hls",
    ...(phase !== "before" ? ["dash"] : []),
  ])
    for (const quality of protocol === "hls" && phase !== "reference"
      ? ["auto", "data-saver"]
      : ["auto"])
      for (const network of process.env.MOCHI_BENCH_NETWORKS?.split(",") ||
        (protocol === "direct" ? ["fast"] : ["fast", "limited"]))
        for (
          let run = 0;
          run < Number(process.env.MOCHI_BENCH_RUNS || 3);
          run++
        ) {
          const context = await browser.newContext({
            viewport: { width: 1280, height: 900 },
            serviceWorkers: "block",
          });
          const page = await context.newPage();
          page.on("pageerror", (e) =>
            console.error("Benchmark page:", e.message),
          );
          const cdp = await context.newCDPSession(page);
          await cdp.send("Performance.enable");
          await cdp.send("Network.enable");
          await cdp.send("Network.emulateNetworkConditions", {
            offline: false,
            latency: network === "limited" ? 70 : 0,
            downloadThroughput: network === "limited" ? 125000 : 12500000,
            uploadThroughput: 1000000,
          });
          bytes = 0;
          requests = 0;
          const initial = (await cdp.send("Performance.getMetrics")).metrics;
          await page.goto(
            base + "/?protocol=" + protocol + "&quality=" + quality,
          );
          await page
            .getByRole("button", { name: "Play video", exact: true })
            .waitFor();
          await page.evaluate(() => {
            const v = document.querySelector("video");
            const data = {
              start: performance.now(),
              firstFrame: null,
              stalls: 0,
              stallMs: 0,
              playingMs: 0,
              lastPlaying: null,
              waitingAt: null,
            };
            window.__bench = data;
            v.addEventListener("waiting", () => {
              if (data.lastPlaying !== null) {
                data.playingMs += performance.now() - data.lastPlaying;
                data.lastPlaying = null;
              }
              if (
                data.firstFrame !== null &&
                !v.seeking &&
                !v.paused &&
                data.waitingAt === null
              ) {
                data.stalls++;
                data.waitingAt = performance.now();
              }
            });
            const stopPlaying = () => {
              if (data.lastPlaying !== null) {
                data.playingMs += performance.now() - data.lastPlaying;
                data.lastPlaying = null;
              }
            };
            v.addEventListener("seeking", () => {
              stopPlaying();
              if (data.waitingAt !== null) {
                data.stallMs += performance.now() - data.waitingAt;
                data.waitingAt = null;
              }
            });
            v.addEventListener("playing", () => {
              stopPlaying();
              if (data.waitingAt !== null) {
                data.stallMs += performance.now() - data.waitingAt;
                data.waitingAt = null;
              }
              data.lastPlaying = performance.now();
            });
            v.addEventListener("pause", () => {
              if (data.lastPlaying !== null) {
                data.playingMs += performance.now() - data.lastPlaying;
                data.lastPlaying = null;
              }
            });
            if (v.requestVideoFrameCallback)
              v.requestVideoFrameCallback(() => {
                data.firstFrame = performance.now() - data.start;
              });
            return data.start;
          });
          let error = null;
          try {
            await page
              .getByRole("button", { name: "Play video", exact: true })
              .click();
            await page.waitForFunction(
              () => window.__bench.firstFrame !== null,
              { timeout: 20000 },
            );
            await page.waitForFunction(
              () => document.querySelector("video").currentTime > 2,
              { timeout: 20000 },
            );
            const steady = await page.locator("video").evaluate((v) => {
              const q = v.getVideoPlaybackQuality?.();
              return q
                ? {
                    droppedVideoFrames: q.droppedVideoFrames,
                    totalVideoFrames: q.totalVideoFrames,
                  }
                : null;
            });
            const seeks = [];
            for (const target of [1.25, 12.25, 3.25, 22.25, 7.25]) {
              const ms = await page.evaluate(
                (target) =>
                  new Promise((resolve, reject) => {
                    const v = document.querySelector("video");
                    const born = performance.now();
                    let id,
                      lastFrame = null,
                      timer = setTimeout(() => {
                        v.cancelVideoFrameCallback?.(id);
                        reject(
                          Error(
                            "Seek timeout " +
                              JSON.stringify({
                                target,
                                time: v.currentTime,
                                paused: v.paused,
                                seeking: v.seeking,
                                ready: v.readyState,
                                lastFrame,
                                buffered: Array.from(
                                  { length: v.buffered.length },
                                  (_, i) => [
                                    v.buffered.start(i),
                                    v.buffered.end(i),
                                  ],
                                ),
                              }),
                          ),
                        );
                      }, 15000);
                    const frame = (_, info) => {
                      lastFrame = info.mediaTime;
                      if (Math.abs(info.mediaTime - target) < 0.5) {
                        clearTimeout(timer);
                        resolve(performance.now() - born);
                      } else id = v.requestVideoFrameCallback(frame);
                    };
                    id = v.requestVideoFrameCallback(frame);
                    v.currentTime = target;
                  }),
                target,
              );
              seeks.push(ms);
            }
            await page.evaluate(() => document.querySelector("video").pause());
            const end = (await cdp.send("Performance.getMetrics")).metrics;
            const metric = (name) => end.find((x) => x.name === name)?.value;
            const baselineMetric = (name) =>
              initial.find((x) => x.name === name)?.value || 0;
            const data = await page.evaluate(() => {
              const v = document.querySelector("video");
              return {
                ...window.__bench,
                droppedFrames:
                  v.getVideoPlaybackQuality?.().droppedVideoFrames ?? null,
                totalFrames:
                  v.getVideoPlaybackQuality?.().totalVideoFrames ?? null,
                width: v.videoWidth,
                height: v.videoHeight,
                errors: window.__errors,
              };
            });
            samples.push({
              phase,
              protocol,
              quality,
              network,
              run,
              ttffMs: data.firstFrame,
              seekMs: seeks,
              stalls: data.stalls,
              stallMs: data.stallMs,
              playingMs: data.playingMs,
              droppedFrames: data.droppedFrames,
              totalFrames: data.totalFrames,
              decodedHeight: data.height,
              steadyDroppedFrames: steady?.droppedVideoFrames ?? null,
              steadyTotalFrames: steady?.totalVideoFrames ?? null,
              requestedBytes: bytes,
              mediaRequests: requests,
              mainThreadTaskMs:
                (metric("TaskDuration") - baselineMetric("TaskDuration")) *
                1000,
              jsHeapBytes: metric("JSHeapUsedSize"),
              errors: data.errors,
              success: true,
            });
          } catch (e) {
            samples.push({
              phase,
              protocol,
              quality,
              network,
              run,
              success: false,
              error: e.message,
              errors: await page.evaluate(() => window.__errors),
            });
          }
          await context.close();
          console.log(JSON.stringify(samples.at(-1)));
        }
  await mkdir("audit-reports", { recursive: true });
  await writeFile(
    "audit-reports/player-" +
      (process.env.MOCHI_BENCH_LABEL || phase) +
      ".json",
    JSON.stringify(
      {
        conditions: {
          browser: browser.version(),
          viewport: "1280x900",
          runsPerCase: Number(process.env.MOCHI_BENCH_RUNS || 3),
          fixture:
            "Original 40s/24fps H.264; 180/360/720 HLS ladder; 360p MP4/DASH",
          limited:
            "1 Mbps / 70ms RTT via CDP; shaping enabled before navigation; TTFF clock starts at Play (source may preload while UI mounts); requested bytes include media preloads",
          limits:
            "Headless Chromium, software/runner-specific decode; JS heap is not total memory, TaskDuration is not GPU/decoder CPU. Bytes count requested response lengths, not guaranteed delivered bytes after cancellation.",
        },
        samples,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
