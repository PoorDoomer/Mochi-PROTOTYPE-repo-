import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, RefreshCw, Settings2 } from "lucide-react";
import { api } from "../providers";
import {
  detectPlatform,
  playbackPlan,
} from "../providers/playbackCapability";
import { Mascot } from "../components/Mascot";
import { useApp } from "../core/Store";

export type BrowserTorrent = {
  infoHash: string;
  fileIdx?: number;
  filename?: string;
  name: string;
};
const PLAYER_ORIGIN = "https://mochi-browser-player.poordoomer.chatgpt.site";
const validPath = (path: unknown): path is string =>
  typeof path === "string" &&
  !!path &&
  !!path.split("/").at(-1) &&
  path.length <= 2048 &&
  !/[\u0000-\u001f\\]/.test(path) &&
  !path.split("/").some((v) => v === "." || v === "..");
type Phase = "loading" | "ready" | "preparing" | "playing" | "error";

export function BrowserTorrentPlayer({
  torrent,
  onClose,
  direct,
}: {
  torrent: BrowserTorrent;
  onClose: () => void;
  direct?: { name: string; play: () => void };
}) {
  const app = useApp();
  const devicePlatform = detectPlatform({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
  });
  const safari = devicePlatform !== "desktop-browser";
  const ios = devicePlatform === "ios-safari";
  const plan = playbackPlan({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    infoHash: torrent.infoHash,
  });
  const [tryEmbed, setTryEmbed] = useState(false);
  const [target, setTarget] = useState<{
    url: string;
    selectedPath?: string;
    hash: string;
    embedAvailable?: boolean;
  } | null>(null);
  const [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const [phase, setPhase] = useState<Phase>("loading");
  const [chosenPath, setChosenPath] = useState("");
  const [draftPath, setDraftPath] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const nonce = useMemo(
    () =>
      Array.from(crypto.getRandomValues(new Uint8Array(16)))
        .map((v) => v.toString(16).padStart(2, "0"))
        .join(""),
    [torrent.infoHash, torrent.filename, torrent.fileIdx, retry, chosenPath],
  );
  const current =
    target?.hash === torrent.infoHash.toLowerCase() ? target : null;
  const path = chosenPath || current?.selectedPath || torrent.filename || "";
  // An ordinary user-initiated link works even if the metadata relay times out.
  // Build the destination locally so a relay cannot supply extra URL parameters.
  const firstPartyUrl = /^[0-9a-f]{40}$/i.test(torrent.infoHash)
    ? new URL("https://webtor.io/" + torrent.infoHash.toLowerCase())
    : null;
  if (firstPartyUrl && validPath(path)) {
    const fullPath = path.startsWith("/") ? path : "/" + path;
    firstPartyUrl.searchParams.set("file", fullPath);
    firstPartyUrl.searchParams.set(
      "pwd",
      fullPath.slice(0, fullPath.lastIndexOf("/")) || "/",
    );
  }
  const canEmbed =
    !!current?.embedAvailable &&
    !ios &&
    (!safari || tryEmbed) &&
    validPath(path);
  useEffect(() => {
    const request = new AbortController();
    setTarget(null);
    setError("");
    setPhase("loading");
    void api<{ url: string; selectedPath?: string; embedAvailable?: boolean }>(
      "/torrent/browser",
      {
        method: "POST",
        signal: request.signal,
        body: JSON.stringify({
          infoHash: torrent.infoHash,
          fileIdx: torrent.fileIdx,
          filename: torrent.filename,
        }),
      },
    )
      .then((result) => {
        if (request.signal.aborted) return;
        const url = new URL(result.url);
        if (
          url.origin !== "https://webtor.io" ||
          url.pathname !== "/" + torrent.infoHash.toLowerCase() ||
          url.username ||
          url.password ||
          (result.selectedPath !== undefined && !validPath(result.selectedPath))
        )
          throw Error("Invalid browser player response.");
        setTarget({ ...result, hash: torrent.infoHash.toLowerCase() });
      })
      .catch(() => {
        if (!request.signal.aborted)
          setError(
            "The browser service could not be prepared. Retry or configure a direct HTTPS service.",
          );
      });
    return () => request.abort();
  }, [torrent.infoHash, torrent.filename, torrent.fileIdx, retry]);
  const configure = () => {
    if (!canEmbed) return;
    frame.current?.contentWindow?.postMessage(
      {
        type: "mochi.webtor.configure",
        nonce,
        infoHash: torrent.infoHash.toLowerCase(),
        path,
      },
      PLAYER_ORIGIN,
    );
  };
  useEffect(() => {
    if (!canEmbed) return;
    setPhase("loading");
    let timer: ReturnType<typeof setTimeout>;
    let preparing = false;
    const fail = () => {
      setPhase("error");
      setError(
        "The browser player did not respond. Webtor may have refused the embedded session or could not find peers. Open Webtor in its own tab, retry here, or choose another stream.",
      );
    };
    const deadline = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(fail, ms);
    };
    deadline(25000);
    const receive = (event: MessageEvent) => {
      if (
        event.origin !== PLAYER_ORIGIN ||
        event.source !== frame.current?.contentWindow ||
        !event.data ||
        event.data.type !== "mochi.webtor.status" ||
        event.data.nonce !== nonce ||
        !["loading", "ready", "preparing", "playing", "error"].includes(
          event.data.state,
        )
      )
        return;
      const state = event.data.state as Phase;
      setPhase(state);
      if (state === "error") {
        clearTimeout(timer);
        fail();
      } else if (["ready", "playing"].includes(state)) clearTimeout(timer);
      else if (state === "preparing" && !preparing) {
        preparing = true;
        deadline(95000);
      }
    };
    window.addEventListener("message", receive);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
    };
  }, [canEmbed, nonce]);
  const reset = () => setRetry((v) => v + 1);
  const failed = !!error;
  return (
    <section
      className="browser-torrent-player"
      aria-label="Browser torrent player"
    >
      <div className="browser-torrent-heading">
        <div>
          <strong>Watch in your browser · Webtor</strong>
          <p>{torrent.name}</p>
        </div>
        <button className="button" onClick={onClose}>
          Change stream
        </button>
      </div>
      <p className="small-note">
        Webtor handles this torrent over HTTPS. Only the chosen torrent and
        filename are sent to its player; service availability and peers still
        apply.
      </p>
      {direct && (
        <div className="playback-escape">
          <div>
            <strong>Play here instead</strong>
            <p>Direct stream for this title · {direct.name}</p>
          </div>
          <button className="button primary" onClick={direct.play}>
            Play direct stream
          </button>
        </div>
      )}
      <div className="browser-torrent-actions">
        <button className="button" onClick={reset}>
          <RefreshCw size={15} />
          Retry browser player
        </button>
        <button
          className="button"
          onClick={() => app.navigate("/sources?configure=torrentio")}
        >
          <Settings2 size={15} />
          Configure HTTPS playback
        </button>
        {firstPartyUrl && (
          <a
            className={
              safari || failed || !canEmbed ? "button primary" : "button"
            }
            href={firstPartyUrl.href}
            target="_blank"
            rel="noopener noreferrer"
          >
            Continue with Webtor in a tab <ExternalLink size={15} />
          </a>
        )}
      </div>
      {failed ? (
        <p className="error-box" role="alert">
          {error}
        </p>
      ) : ios ? (
        <div className="error-box" role="status">
            <strong>iPhone and iPad Safari cannot play a torrent in Mochi</strong>
          <p>{plan.message}</p>
        </div>
      ) : !current ? (
        <p role="status">Preparing the browser player…</p>
      ) : !current.embedAvailable || (safari && !tryEmbed) ? (
        <div className="error-box" role="status">
          <strong>
            {safari
              ? "Safari: continue in Webtor’s own tab"
              : "Browser streaming is not connected yet"}
          </strong>
          <p>
            {safari
              ? "Open the selected file in a new tab so Safari can verify the Webtor session. For playback inside Mochi, choose a direct HTTPS stream."
              : "Open Webtor in a tab for this torrent, or choose a direct HTTPS stream to watch here."}
          </p>
          {safari && current.embedAvailable && (
            <button className="button" onClick={() => setTryEmbed(true)}>
              Try embedded player
            </button>
          )}
        </div>
      ) : !validPath(path) ? (
        <form
          className="stream-note"
          onSubmit={(e) => {
            e.preventDefault();
            if (validPath(draftPath)) {
              setChosenPath(draftPath);
              setError("");
            }
          }}
        >
          <p role="status">
            Select the intended video by its exact filename or path. The addon’s
            file index cannot safely identify a file in this browser service.
          </p>
          <label className="field-label">
            Torrent file path
            <input
              aria-label="Torrent file path"
              value={draftPath}
              onChange={(e) => setDraftPath(e.target.value)}
              placeholder="Season 1/episode.mkv"
              maxLength={2048}
            />
          </label>
          <button
            className="button"
            type="submit"
            disabled={!validPath(draftPath)}
          >
            Use this file
          </button>
        </form>
      ) : (
        <>
          <p
            className="small-note"
            role={phase === "loading" ? undefined : "status"}
          >
            {phase === "ready"
              ? "Press Play below to start the selected file."
              : phase === "playing"
                ? "Browser playback connected."
                : phase === "preparing"
                  ? "Webtor is finding peers and preparing the selected file…"
                  : "Connecting the browser player…"}
          </p>
          <div className="browser-torrent-stage">
            <iframe
              key={nonce}
              ref={frame}
              title="Webtor browser video player"
              src={PLAYER_ORIGIN + "/#" + nonce}
              sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
              referrerPolicy="no-referrer"
              onLoad={configure}
            />
            {phase === "loading" && (
              <div className="browser-torrent-loading" role="status">
                <Mascot />
                <span>Connecting your browser player…</span>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
