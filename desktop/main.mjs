import { app, BrowserWindow, ipcMain, shell, session, dialog } from "electron";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { mkdir, writeFile, rm, access, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { startLocal } from "./server/local/index.mjs";
import { desktopMedia } from "./server/native/media.mjs";
import { torrentBridge } from "./server/native/torrent.mjs";
import { subtitleSync } from "./server/native/subtitles.mjs";
import { checkForDesktopUpdate, isOfficialReleaseUrl } from "./server/update.mjs";
import { safeUrl } from "./server/security.mjs";
import { MpvSession, buildMpvArgs, mpvPipePath } from "./mpv.mjs";
const root = path.dirname(fileURLToPath(import.meta.url));
let window, server, splash, mpvSession;
const temporary = [];
function stopMpvSession() {
  if (!mpvSession) return;
  const session = mpvSession;
  mpvSession = null;
  session.dispose();
}

function splashDocument(iconBase64) {
  const icon = iconBase64
    ? `<img class="logo" src="data:image/png;base64,${iconBase64}" alt="Mochi" />`
    : `<div class="logo fallback">mochi</div>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}
    html,body{margin:0;width:100%;height:100%;background:transparent;overflow:hidden;font-family:"Segoe UI",system-ui,sans-serif}
    body{display:grid;place-items:center;padding:18px}
    .card{width:100%;height:100%;border-radius:38px;position:relative;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:linear-gradient(155deg,#fff8fc 0%,#ffe8f3 55%,#f4e6ff 100%);border:1px solid rgba(255,255,255,.9);box-shadow:0 22px 70px rgba(153,88,122,.28);animation:cardIn .45s cubic-bezier(.2,.8,.2,1) both}
    .blob{position:absolute;border-radius:50%;filter:blur(4px);opacity:.55;pointer-events:none}
    .b1{width:180px;height:180px;left:-60px;top:-50px;background:#ffd3e6}
    .b2{width:200px;height:200px;right:-80px;bottom:-70px;background:#e4d4ff}
    .b3{width:100px;height:100px;right:12px;top:28px;background:#fff0d8}
    .spark{position:absolute;color:#fff;font-size:22px;text-shadow:0 2px 8px rgba(222,145,180,.45);animation:twinkle 1.6s ease-in-out infinite}
    .s1{left:40px;top:44px;animation-delay:.1s}.s2{right:46px;top:78px;font-size:16px;animation-delay:.5s}.s3{left:58px;bottom:74px;font-size:15px;animation-delay:.9s}
    .heart{position:absolute;color:#f3a6c9;font-size:19px;animation:float 2.3s ease-in-out infinite}
    .h1{right:58px;bottom:82px;animation-delay:.3s}.h2{left:48px;top:112px;font-size:14px;animation-delay:.7s}
    .logo{width:164px;height:164px;border-radius:42px;object-fit:cover;box-shadow:0 14px 34px rgba(167,96,132,.28),0 0 0 6px rgba(255,255,255,.65);position:relative;z-index:1;opacity:0;animation:logoPop .95s cubic-bezier(.2,.85,.3,1.25) .18s both}
    .logo.fallback{display:grid;place-items:center;background:#f4c9de;color:#6b3f54;font-size:36px;font-weight:800}
    .word{position:relative;z-index:1;margin-top:6px;font-size:38px;line-height:1;font-weight:800;letter-spacing:-.04em;color:#6b3f54;opacity:0;animation:rise .7s cubic-bezier(.2,.8,.2,1) .7s both}
    .tag{position:relative;z-index:1;margin-top:2px;font-size:13px;font-weight:600;color:#8c6176;opacity:0;animation:rise .7s cubic-bezier(.2,.8,.2,1) .9s both}
    .dots{display:flex;gap:7px;margin-top:12px;position:relative;z-index:1}
    .dots i{width:7px;height:7px;border-radius:50%;background:#e7a6c5;animation:bounce 1s ease-in-out infinite}
    .dots i:nth-child(2){animation-delay:.15s;background:#d5b4ec}.dots i:nth-child(3){animation-delay:.3s;background:#f4c3a9}
    html.leaving .card{animation:cardOut .3s cubic-bezier(.4,0,.6,1) forwards}
    @keyframes cardIn{from{opacity:0;transform:scale(.94)}to{opacity:1;transform:scale(1)}}
    @keyframes cardOut{to{opacity:0;transform:scale(.96) translateY(-6px)}}
    @keyframes logoPop{0%{opacity:0;transform:scale(.55) rotate(-7deg)}55%{opacity:1;transform:scale(1.08) rotate(2deg)}100%{opacity:1;transform:scale(1) rotate(0)}}
    @keyframes rise{from{opacity:0;transform:translateY(9px)}to{opacity:1;transform:translateY(0)}}
    @keyframes twinkle{0%,100%{opacity:.35;transform:scale(.8) rotate(0)}50%{opacity:1;transform:scale(1.15) rotate(18deg)}}
    @keyframes float{0%,100%{transform:translateY(0) rotate(-4deg)}50%{transform:translateY(-7px) rotate(5deg)}}
    @keyframes bounce{0%,100%{transform:translateY(0);opacity:.55}50%{transform:translateY(-5px);opacity:1}}
  </style></head><body><div class="card">
    <span class="blob b1"></span><span class="blob b2"></span><span class="blob b3"></span>
    <span class="spark s1">✦</span><span class="spark s2">✧</span><span class="spark s3">✦</span>
    <span class="heart h1">♡</span><span class="heart h2">♡</span>
    ${icon}
    <div class="word">mochi</div>
    <div class="tag">a cozy little home for your media</div>
    <div class="dots"><i></i><i></i><i></i></div>
  </div></body></html>`;
}

async function showSplash() {
  try {
    const iconBase64 = await readFile(path.join(root, "icon.png"))
      .then((data) => data.toString("base64"))
      .catch(() => "");
    const win = new BrowserWindow({
      width: 430,
      height: 446,
      frame: false,
      transparent: true,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false,
      hasShadow: false,
      backgroundColor: "#00000000",
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    await win.loadURL(
      "data:text/html;charset=UTF-8," + encodeURIComponent(splashDocument(iconBase64)),
    );
    win.show();
    return win;
  } catch {
    return undefined;
  }
}

function fadeWindow(win, from, to, duration) {
  if (process.platform === "linux") return;
  try {
    win.setOpacity(from);
    const steps = Math.max(1, Math.round(duration / 30));
    let step = 0;
    const timer = setInterval(() => {
      step++;
      try {
        const t = Math.min(1, step / steps);
        const eased = 1 - Math.pow(1 - t, 2);
        win.setOpacity(from + (to - from) * eased);
      } catch {}
      if (step >= steps) {
        clearInterval(timer);
        try {
          win.setOpacity(to);
        } catch {}
      }
    }, 30);
  } catch {}
}

async function dismissSplash(win) {
  if (!win || win.isDestroyed()) return;
  try {
    await win.webContents.executeJavaScript(
      "document.documentElement.classList.add('leaving')",
    );
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 300));
  try {
    win.destroy();
  } catch {}
}
const nativeRoot = app.isPackaged
  ? path.join(process.resourcesPath, "native")
  : path.join(
      root,
      "native",
      { win32: "win", darwin: "mac", linux: "linux" }[process.platform],
      process.arch,
    );
const torrents = torrentBridge({
  engineBinary: path.join(
    nativeRoot,
    process.platform === "win32" ? "mochi-stream.exe" : "mochi-stream",
  ),
});
const mediaTool = (name) => {
  const bundled = path.join(
    nativeRoot,
    "ffmpeg",
    "bin",
    name + (process.platform === "win32" ? ".exe" : ""),
  );
  return existsSync(bundled) || app.isPackaged ? bundled : name;
};
const media = desktopMedia({
  ffmpeg: mediaTool("ffmpeg"),
  ffprobe: mediaTool("ffprobe"),
  resolveInput: (url) => torrents.resolveInput(url),
});
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    window?.restore();
    window?.focus();
  });
  app
    .whenReady()
    .then(async () => {
      const testMode = process.env.MOCHI_DESKTOP_TEST === "true";
      if (!testMode) {
        splash = await showSplash();
      }
      const dataDir =
        testMode
          ? process.env.MOCHI_DATA_DIR
          : app.getPath("userData");
      const subtitles = subtitleSync({
        ffmpeg: mediaTool("ffmpeg"),
        ffprobe: mediaTool("ffprobe"),
        resolveInput: (url) => torrents.resolveInput(url),
        tempDir: path.join(
          testMode ? dataDir : app.getPath("temp"),
          "mochi-subtitle-sync",
        ),
        userAgent: `Mochi-Desktop/${app.getVersion()}`,
      });
      let updateCache;
      const cachedUpdate = (force) => {
        if (force || !updateCache) return undefined;
        const age = Date.now() - updateCache.at;
        return age < (updateCache.value?.error ? 120000 : 15 * 60 * 1000)
          ? updateCache.value
          : undefined;
      };
      // Chromium partitions localStorage and IndexedDB by origin, including the port.
      // Keep one assigned port per profile. Switching silently would look like data loss.
      const portFile = path.join(dataDir, "library-port");
      let port = 0;
      try {
        const raw = (await readFile(portFile, "utf8")).trim();
        const parsed = Number(raw);
          if (Number.isInteger(parsed) && parsed >= 1024 && parsed <= 65535)
            port = parsed;
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
      }
      server = await startLocal({
        dataDir,
        port,
        nativeHandler: async (r) =>
          (await media.handle(r)) || (await torrents.handle(r)),
        assetsDir: path.join(root, "dist/client"),
        migrationsDir: path.join(root, "drizzle"),
      });
      if (!port)
        await writeFile(portFile, new URL(server.url).port, { mode: 0o600 });
      window = new BrowserWindow({
        width: 1440,
        height: 1000,
        minWidth: 360,
        minHeight: 600,
        title: "Mochi",
        backgroundColor: "#faf7f5",
        icon: path.join(root, "icon.png"),
        ...(testMode ? {} : { show: false }),
        webPreferences: {
          preload: path.join(root, "preload.cjs"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          webSecurity: true,
        },
      });
      window.setMenuBarVisibility(false);
      const ownOrigin = (value) => {
        try {
          return new URL(value).origin === server.url;
        } catch {
          return false;
        }
      };
      session.defaultSession.setPermissionRequestHandler(
        (contents, permission, callback, details) =>
          callback(
            permission === "fullscreen" &&
              contents === window.webContents &&
              ownOrigin(details.requestingUrl || contents.getURL()),
          ),
      );
      session.defaultSession.setPermissionCheckHandler(
        (contents, permission, origin) =>
          permission === "fullscreen" &&
          contents === window.webContents &&
          ownOrigin(origin),
      );
      window.webContents.on("will-attach-webview", (event) =>
        event.preventDefault(),
      );
      window.webContents.on("will-navigate", (event, url) => {
        if (new URL(url).origin !== server.url) event.preventDefault();
      });
      window.webContents.setWindowOpenHandler(({ url }) => {
        try {
          const checked = safeUrl(url);
          shell.openExternal(checked.href);
        } catch {}
        return { action: "deny" };
      });
      const trusted = (event) =>
        event.sender === window.webContents &&
        event.senderFrame === window.webContents.mainFrame &&
        ownOrigin(event.senderFrame.url);
      ipcMain.handle("mochi:play-external", async (event, options) => {
        if (!trusted(event))
          return { ok: false, error: "Invalid player request." };
        try {
          if (!options || !["mpv", "vlc"].includes(options.player))
            throw new Error("Choose mpv or VLC.");
          let target;
          if (options.url) {
            const url = new URL(options.url);
            target =
              ownOrigin(url.href) &&
              url.pathname === "/api/native-torrent/stream"
                ? url.href
                : safeUrl(options.url).href;
          } else if (
            options.data instanceof Uint8Array &&
            options.data.byteLength <= 100 * 1024 * 1024
          ) {
            const dir = path.join(app.getPath("temp"), "mochi-player");
            await mkdir(dir, { recursive: true, mode: 0o700 });
            const filename = path.join(dir, crypto.randomUUID() + ".mp4");
            await writeFile(filename, options.data, { mode: 0o600 });
            temporary.push(filename);
            target = filename;
          } else
            throw new Error(
              "Choose a public HTTPS stream or a local video under 100 MB.",
            );
          let executable = options.player;
          if (process.platform === "win32") {
            const roots = [
              process.env.ProgramFiles,
              process.env["ProgramFiles(x86)"],
              process.env.LOCALAPPDATA,
            ].filter(Boolean);
            for (const directory of roots) {
              const candidate = path.join(
                directory,
                options.player === "vlc"
                  ? "VideoLAN/VLC/vlc.exe"
                  : "Programs/mpv/mpv.exe",
              );
              try {
                await access(candidate);
                executable = candidate;
                break;
              } catch {}
            }
          }
          return await new Promise((resolve) => {
            const child = spawn(
              executable,
              [
                ...(options.player === "mpv" ? ["--force-window=yes"] : []),
                "--",
                target,
              ],
              { shell: false, stdio: "ignore" },
            );
            child.once("error", () =>
              resolve({
                ok: false,
                error: `Install ${options.player} and make it available on your PATH.`,
              }),
            );
            child.once("spawn", () => resolve({ ok: true }));
          });
        } catch (e) {
          return { ok: false, error: e.message };
        }
      });
      ipcMain.handle("mochi:start-mpv", async (event, options) => {
        if (!trusted(event) || !options || typeof options !== "object")
          return { ok: false, error: "Invalid mpv request." };
        try {
          if (typeof options.url !== "string" || !options.url)
            throw new Error("mpv needs a public HTTPS or local torrent stream.");
          const url = new URL(options.url);
          const target =
            ownOrigin(url.href) &&
            url.pathname === "/api/native-torrent/stream"
              ? url.href
              : safeUrl(options.url).href;
          let executable = "mpv";
          if (process.platform === "win32") {
            const roots = [
              process.env.ProgramFiles,
              process.env["ProgramFiles(x86)"],
              process.env.LOCALAPPDATA,
            ].filter(Boolean);
            for (const directory of roots) {
              const candidate = path.join(directory, "Programs/mpv/mpv.exe");
              try {
                await access(candidate);
                executable = candidate;
                break;
              } catch {}
            }
          }
          const subtitleFiles = Array.isArray(options.subtitleFiles)
            ? options.subtitleFiles
                .filter(
                  (value) =>
                    typeof value === "string" &&
                    /^https:\/\//.test(value) &&
                    value.length <= 4000,
                )
                .slice(0, 8)
            : [];
          stopMpvSession();
          const ipcPath = mpvPipePath();
          const args = buildMpvArgs({
            url: target,
            ipcPath,
            startSeconds: Number.isFinite(Number(options.startSeconds))
              ? Math.max(0, Math.min(Number(options.startSeconds), 604800))
              : 0,
            title:
              typeof options.title === "string" ? options.title : "",
            subtitleFiles,
            audioLanguage:
              typeof options.audioLanguage === "string"
                ? options.audioLanguage
                : "",
            fullscreen: !!options.fullscreen,
          });
          const session = new MpvSession({ binary: executable, args, ipcPath });
          mpvSession = session;
          const send = (payload) => {
            if (window && !window.isDestroyed())
              window.webContents.send("mochi:mpv-progress", payload);
          };
          session.on("property-change", (message) => {
            if (message && typeof message.name === "string")
              send({ name: message.name, data: message.data });
          });
          session.on("eof-reached", (message) => {
            send({ name: "eof-reached", data: message?.data === true });
          });
          session.on("exit", () => {
            if (mpvSession === session) mpvSession = null;
            send({ name: "closed" });
          });
          session.on("error", () => {});
          await session.start();
          for (const property of [
            "time-pos",
            "duration",
            "pause",
            "track-list",
            "eof-reached",
          ]) {
            try {
              await session.observe(property);
            } catch {}
          }
          return { ok: true };
        } catch (error) {
          stopMpvSession();
          return {
            ok: false,
            error:
              "Install mpv and make it available on your PATH, then try again. " +
              (error?.message || ""),
          };
        }
      });
      ipcMain.handle("mochi:stop-mpv", async (event) => {
        if (!trusted(event)) throw Error("Untrusted frame.");
        stopMpvSession();
        return { ok: true };
      });
      ipcMain.handle("mochi:prepare-media", async (event, options) => {
        if (!trusted(event) || !options || !ownOrigin(options.url))
          throw Error("Invalid media request.");
        const result = await media.prepare(options);
        return { ...result, url: server.url + result.path };
      });
      ipcMain.handle("mochi:stop-media", async (event) => {
        if (!trusted(event)) throw Error("Untrusted frame.");
        media.stop();
      });
      ipcMain.handle("mochi:stream-torrent", async (event, hash) => {
        if (!trusted(event)) throw Error("Untrusted frame.");
        media.stop();
        const result = await torrents.start(
          hash,
          process.env.MOCHI_DESKTOP_TEST === "true"
            ? process.env.MOCHI_TORRENT_TEST_PEER
            : undefined,
        );
        return { ...result, base: server.url };
      });
      ipcMain.handle("mochi:stop-torrent", async (event) => {
        if (!trusted(event)) throw Error("Untrusted frame.");
        media.stop();
        torrents.stop();
      });
      ipcMain.handle("mochi:torrent-stats", async (event) => {
        if (!trusted(event)) throw Error("Untrusted frame.");
        return await torrents.stats();
      });
      ipcMain.handle("mochi:open-torrent", async (event, hash) => {
        if (
          !trusted(event) ||
          typeof hash !== "string" ||
          !/^[a-f0-9]{40}$/i.test(hash)
        )
          throw new Error("Invalid torrent identifier.");
        await shell.openExternal("magnet:?xt=urn:btih:" + hash);
      });
      ipcMain.handle("mochi:check-update", async (event, options) => {
        if (!trusted(event)) throw Error("Untrusted frame.");
        const force = !!options?.force;
        const currentVersion = app.getVersion();
        if (testMode) {
          if (process.env.MOCHI_UPDATE_MOCK) {
            try {
              return JSON.parse(process.env.MOCHI_UPDATE_MOCK);
            } catch {}
          }
          return { available: false, currentVersion };
        }
        const cached = cachedUpdate(force);
        if (cached) return cached;
        let value;
        try {
          value = await checkForDesktopUpdate({
            currentVersion,
            platform: process.platform,
            arch: process.arch,
          });
        } catch (error) {
          value = {
            available: false,
            currentVersion,
            error: error?.message || "Update check failed.",
          };
        }
        updateCache = { at: Date.now(), value };
        return value;
      });
      ipcMain.handle("mochi:open-update", async (event, url) => {
        if (!trusted(event)) throw Error("Untrusted frame.");
        if (!isOfficialReleaseUrl(url)) throw Error("Invalid update link.");
        await shell.openExternal(url);
        return { ok: true };
      });
      ipcMain.handle("mochi:sync-subtitles", async (event, options) => {
        if (!trusted(event)) throw Error("Untrusted frame.");
        const requestId =
          typeof options?.requestId === "string" &&
          /^[A-Za-z0-9_-]{1,100}$/.test(options.requestId)
            ? options.requestId
            : "";
        if (!requestId) throw Error("Invalid subtitle sync request.");
        try {
          return await subtitles.sync({ ...options, requestId }, (progress) => {
            try {
              event.sender.send("mochi:subtitle-sync-progress", {
                requestId,
                ...progress,
              });
            } catch {}
          });
        } catch (error) {
          throw Error(error?.message || "Subtitle sync failed. Try again.");
        }
      });
      ipcMain.handle("mochi:subtitle-sync-cancel", async (event, requestId) => {
        if (!trusted(event)) throw Error("Untrusted frame.");
        if (typeof requestId === "string") subtitles.cancel(requestId);
        return { ok: true };
      });
      ipcMain.handle("mochi:subtitle-upload-begin", async (event) => {
        if (!trusted(event)) throw Error("Untrusted frame.");
        return subtitles.beginUpload();
      });
      ipcMain.handle(
        "mochi:subtitle-upload-chunk",
        async (event, uploadId, chunk) => {
          if (!trusted(event)) throw Error("Untrusted frame.");
          if (
            typeof uploadId !== "string" ||
            typeof chunk !== "string" ||
            chunk.length > 24 * 1024 * 1024 ||
            !/^[A-Za-z0-9+/]*={0,2}$/.test(chunk)
          )
            throw Error("Invalid video upload chunk.");
          await subtitles.appendUpload(
            uploadId,
            Buffer.from(chunk, "base64"),
          );
          return { ok: true };
        },
      );
      ipcMain.handle("mochi:subtitle-upload-end", async (event, uploadId) => {
        if (!trusted(event)) throw Error("Untrusted frame.");
        if (typeof uploadId !== "string") throw Error("Invalid video upload.");
        return subtitles.finishUpload(uploadId);
      });
      ipcMain.handle("mochi:subtitle-upload-cancel", async (event, uploadId) => {
        if (!trusted(event)) throw Error("Untrusted frame.");
        if (typeof uploadId === "string") await subtitles.cancelUpload(uploadId);
        return { ok: true };
      });
      await window.loadURL(server.url);
      if (!testMode) {
        // Wait for the renderer's first committed paint instead of a fixed
        // 1.6s timer so the splash never lingers or flashes a blank window.
        await window.webContents
          .executeJavaScript(
            "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))",
          )
          .catch(() => {});
        await dismissSplash(splash);
        splash = undefined;
        if (process.platform !== "linux") {
          try {
            window.setOpacity(0);
          } catch {}
        }
        window.show();
        fadeWindow(window, 0, 1, 480);
      }
      app.on("window-all-closed", () => app.quit());
      app.on("before-quit", () => {
        if (splash && !splash.isDestroyed()) splash.destroy();
        stopMpvSession();
        subtitles.stop();
        media.stop();
        torrents.stop();
        void server?.close();
          for (const file of temporary) rm(file, { force: true }).catch(() => {});
      });
    })
    .catch((error) => {
      if (splash && !splash.isDestroyed()) splash.destroy();
      dialog.showErrorBox(
        "Mochi could not start",
        error.code === "EADDRINUSE"
          ? "Your library port is in use. Close the other application and reopen Mochi. Your saved files have not been changed."
          : error.message,
      );
      app.quit();
    });
}
