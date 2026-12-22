const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld(
  "mochiDesktop",
  Object.freeze({
    platform: process.platform,
    prepareMedia: (options) =>
      ipcRenderer.invoke("mochi:prepare-media", options),
    stopMedia: () => ipcRenderer.invoke("mochi:stop-media"),
    playExternal: (options) =>
      ipcRenderer.invoke("mochi:play-external", options),
    startMpv: (options) => ipcRenderer.invoke("mochi:start-mpv", options),
    stopMpv: () => ipcRenderer.invoke("mochi:stop-mpv"),
    onMpvProgress: (callback) => {
      ipcRenderer.on("mochi:mpv-progress", (_event, update) =>
        callback(update),
      );
    },
    streamTorrent: (hash) => ipcRenderer.invoke("mochi:stream-torrent", hash),
    stopTorrent: () => ipcRenderer.invoke("mochi:stop-torrent"),
    torrentStats: () => ipcRenderer.invoke("mochi:torrent-stats"),
    openTorrent: (hash) => ipcRenderer.invoke("mochi:open-torrent", hash),
    checkUpdate: (options) => ipcRenderer.invoke("mochi:check-update", options),
    openUpdate: (url) => ipcRenderer.invoke("mochi:open-update", url),
    syncSubtitles: (options) => ipcRenderer.invoke("mochi:sync-subtitles", options),
    cancelSubtitleSync: (requestId) =>
      ipcRenderer.invoke("mochi:subtitle-sync-cancel", requestId),
    beginSubtitleMedia: () =>
      ipcRenderer.invoke("mochi:subtitle-upload-begin"),
    writeSubtitleMedia: (uploadId, chunk) =>
      ipcRenderer.invoke("mochi:subtitle-upload-chunk", uploadId, chunk),
    endSubtitleMedia: (uploadId) =>
      ipcRenderer.invoke("mochi:subtitle-upload-end", uploadId),
    cancelSubtitleMedia: (uploadId) =>
      ipcRenderer.invoke("mochi:subtitle-upload-cancel", uploadId),
    onSubtitleSyncProgress: (callback) => {
      ipcRenderer.on("mochi:subtitle-sync-progress", (_event, update) =>
        callback(update),
      );
    },
  }),
);
