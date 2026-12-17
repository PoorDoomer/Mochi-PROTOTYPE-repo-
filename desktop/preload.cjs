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
    streamTorrent: (hash) => ipcRenderer.invoke("mochi:stream-torrent", hash),
    stopTorrent: () => ipcRenderer.invoke("mochi:stop-torrent"),
    openTorrent: (hash) => ipcRenderer.invoke("mochi:open-torrent", hash),
  }),
);
