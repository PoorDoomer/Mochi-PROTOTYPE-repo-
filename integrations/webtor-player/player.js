// This document must have a different origin from Mochi. The official SDK's
// provider verification evaluates code here, never in the library/account origin.
const nonce = location.hash.slice(1);
const status = document.getElementById("status");
if (!/^[a-f0-9]{32}$/.test(nonce))
  status.textContent = "Open this player from Mochi.";
let parentOrigin,
  configured = false,
  timer;
const allowedParent = (origin) => {
  if (origin === location.origin) return false;
  if (origin === "https://mochi-media-garden.poordoomer.chatgpt.site")
    return true;
  try {
    const u = new URL(origin);
    return u.protocol === "http:" && u.hostname === "127.0.0.1";
  } catch {
    return false;
  }
};
function report(state) {
  if (!parentOrigin) return;
  parent.postMessage(
    { type: "mochi.webtor.status", nonce, state },
    parentOrigin,
  );
  if (["ready", "playing"].includes(state)) {
    clearTimeout(timer);
    status.hidden = true;
  }
}
function fail() {
  clearTimeout(timer);
  document.getElementById("player").replaceChildren();
  status.hidden = false;
  status.textContent =
    "The browser service could not start this stream. Return to Mochi to retry or choose another service.";
  report("error");
}
function deadline(ms) {
  clearTimeout(timer);
  timer = setTimeout(fail, ms);
}
window.addEventListener(
  "message",
  (event) => {
    // The upstream SDK accepts injection events. Only its actual Webtor frame may
    // reach that listener; other windows, origins and superseded frames are blocked.
    const provider = document.querySelector("#player iframe");
    if (event.source !== parent) {
      if (
        event.origin !== "https://webtor.io" ||
        event.source !== provider?.contentWindow
      )
        event.stopImmediatePropagation();
      else if (event.data?.name === "play_clicked") {
        report("preparing");
        deadline(90000);
      }
      return;
    }
    event.stopImmediatePropagation();
    const p = event.data;
    if (
      !allowedParent(event.origin) ||
      !p ||
      p.type !== "mochi.webtor.configure" ||
      p.nonce !== nonce ||
      !/^[a-f0-9]{32}$/.test(nonce) ||
      configured ||
      typeof p.infoHash !== "string" ||
      !/^[a-f0-9]{40}$/.test(p.infoHash) ||
      typeof p.path !== "string" ||
      !p.path ||
      !p.path.split("/").at(-1) ||
      p.path.length > 2048 ||
      /[\u0000-\u001f\\]/.test(p.path) ||
      p.path.split("/").some((v) => v === "." || v === "..")
    )
      return;
    parentOrigin = event.origin;
    configured = true;
    report("loading");
    deadline(20000);
    window.webtor = [
      {
        id: "player",
        magnet: "magnet:?xt=urn:btih:" + p.infoHash,
        path: p.path,
        width: "100%",
        height: "100%",
        lang: "en",
        header: false,
        features: { embed: false, chromecast: false },
        on: (event) => {
          if (event.name === "inited") report("ready");
          else if (event.name === "play_clicked") {
            report("preparing");
            deadline(90000);
          } else if (event.name === "torrent error") fail();
          else if (
            (event.name === "current time" && Number(event.data) > 0) ||
            (event.name === "player status" &&
              (event.data === "playing" || event.data?.state === "playing"))
          )
            report("playing");
        },
      },
    ];
    const script = document.createElement("script");
    script.src =
      "https://cdn.jsdelivr.net/npm/@webtor/embed-sdk-js@0.2.19/dist/index.min.js";
    script.integrity =
      "sha384-fT93IihHLfqyxkbyEznAQX6/Rd/vgXAVemfjJBzlYQKHkbxa2x6N6Yvr/Hm8b8r5";
    script.crossOrigin = "anonymous";
    script.referrerPolicy = "no-referrer";
    script.onerror = fail;
    // A load event also fires for Webtor's CSRF/403 page. Only a verified
    // playback event may clear the post-Play deadline, never iframe navigation.
    document.head.append(script);
  },
  true,
);
window.addEventListener("pagehide", () => clearTimeout(timer));
