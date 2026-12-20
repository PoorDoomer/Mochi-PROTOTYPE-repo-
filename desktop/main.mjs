import { app, BrowserWindow, ipcMain, shell, session, dialog } from "electron";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { mkdir, writeFile, rm, access, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { startLocal } from "./server/local/index.mjs";
import { desktopMedia } from "./server/native/media.mjs";
import { torrentBridge } from "./server/native/torrent.mjs";
import { safeUrl } from "./server/security.mjs";
const root = path.dirname(fileURLToPath(import.meta.url));
let window, server;
const temporary = [];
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
      const dataDir =
        process.env.MOCHI_DESKTOP_TEST === "true"
          ? process.env.MOCHI_DATA_DIR
          : app.getPath("userData");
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
      ipcMain.handle("mochi:open-torrent", async (event, hash) => {
        if (
          !trusted(event) ||
          typeof hash !== "string" ||
          !/^[a-f0-9]{40}$/i.test(hash)
        )
          throw new Error("Invalid torrent identifier.");
        await shell.openExternal("magnet:?xt=urn:btih:" + hash);
      });
      await window.loadURL(server.url);
      app.on("window-all-closed", () => app.quit());
      app.on("before-quit", () => {
        media.stop();
        torrents.stop();
        void server?.close();
          for (const file of temporary) rm(file, { force: true }).catch(() => {});
      });
    })
    .catch((error) => {
      dialog.showErrorBox(
        "Mochi could not start",
        error.code === "EADDRINUSE"
          ? "Your library port is in use. Close the other application and reopen Mochi. Your saved files have not been changed."
          : error.message,
      );
      app.quit();
    });
}
