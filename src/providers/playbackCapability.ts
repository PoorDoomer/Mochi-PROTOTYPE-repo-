/**
 * What can genuinely play a chosen stream on this device.
 *
 * Torrentio returns `infoHash` + `fileIdx` unless the user configured a debrid
 * service, and a plain browser cannot play a magnet link with `<video>`. So the
 * available path is a decision, not a hope:
 *   - a direct HTTPS `url` (debrid-configured manifest) plays in `<video>`
 *     everywhere, including iOS Safari;
 *   - the on-device engine (Mochi Desktop / the mobile shell) plays raw
 *     torrents;
 *   - the hosted media service plays raw torrents through Mochi's player when
 *     an operator connected one;
 *   - otherwise only an external browser service (Webtor) remains, and Safari
 *     has to open it in its own tab.
 */
export type PlaybackPlatform =
  | "ios-safari"
  | "desktop-safari"
  | "desktop-browser"
  | "native";

export interface PlaybackSignals {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  nativeEngine?: boolean;
  mediaService?: boolean;
  directUrl?: boolean | string;
  infoHash?: boolean | string;
}

export interface PlaybackPlan {
  platform: PlaybackPlatform;
  /** Direct HTTPS stream plays in Mochi's own player. */
  direct: boolean;
  /** An in-page torrent player is offered (never on iOS Safari). */
  embeddedTorrent: boolean;
  /** A separate tab on the external browser service is offered. */
  externalTab: boolean;
  /** The on-device torrent engine is available. */
  native: boolean;
  /** Actionable explanation when nothing can play this stream here. */
  message: string;
}

export function detectPlatform(
  signals: Pick<PlaybackSignals, "userAgent" | "platform" | "maxTouchPoints">,
): PlaybackPlatform {
  const ua = signals.userAgent || "";
  const touch = (signals.maxTouchPoints || 0) > 1;
  if (/iPad|iPhone|iPod/.test(ua) || (signals.platform === "MacIntel" && touch))
    return "ios-safari";
  if (
    /Safari/.test(ua) &&
    !/Chrome|Chromium|Android|Edg|Firefox/.test(ua)
  )
    return "desktop-safari";
  return "desktop-browser";
}

export function playbackPlan(signals: PlaybackSignals): PlaybackPlan {
  const platform = signals.nativeEngine
    ? "native"
    : detectPlatform(signals);
  const direct = !!signals.directUrl;
  const remoteTorrent = !direct && !!signals.infoHash;
  const native = !!signals.nativeEngine && remoteTorrent;
  const mediaService = !!signals.mediaService && remoteTorrent;
  const ios = platform === "ios-safari";
  const embeddedTorrent = remoteTorrent && !ios && !native;
  const externalTab = remoteTorrent;
  const base = {
    platform,
    direct,
    embeddedTorrent,
    externalTab,
    native,
  };
  if (direct)
    return {
      ...base,
      message: "Direct HTTPS stream: plays in Mochi’s player on every platform.",
    };
  if (native)
    return {
      ...base,
      message: "Mochi’s on-device torrent engine plays this stream.",
    };
  if (mediaService)
    return {
      ...base,
      message:
        "Mochi’s media service plays this torrent inside Mochi’s player.",
    };
  if (ios)
    return {
      ...base,
      message:
        "iPhone and iPad Safari cannot stream a torrent in the browser. Configure a debrid service in Torrentio so it returns a direct HTTPS link, or copy the magnet to a desktop app.",
    };
  if (platform === "desktop-safari")
    return {
      ...base,
      message:
        "This stream is a torrent, not a video URL. Safari can only open it in Webtor’s own tab; for playback inside Mochi, configure a debrid service in Torrentio.",
    };
  return {
    ...base,
    message:
      "This stream is a torrent, not a video URL. Webtor can try to play it in this browser; for playback inside Mochi, configure a debrid service in Torrentio.",
  };
}
