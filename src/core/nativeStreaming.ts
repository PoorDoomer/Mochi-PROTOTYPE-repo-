import type { Media } from "./types";
import { Capacitor, registerPlugin } from "@capacitor/core";

type TorrentSession = {
  base: string;
  token: string;
  files: { index: number; name: string; size: number }[];
};
interface MobileStream {
  streamTorrent(options: { hash: string }): Promise<TorrentSession>;
  stopTorrent(): Promise<void>;
  playTorrent(options: {
    index: number;
    token: string;
    title: string;
    resume: number;
    logo?: string;
    background?: string;
    subtitles?: { url: string; lang?: string; label?: string }[];
    positionKey?: string;
  }): Promise<{ seconds?: number; duration?: number; error?: string }>;
}
const plugin = registerPlugin<MobileStream>("MochiStream");
const mobile = {
  streamTorrent: (hash: string) => plugin.streamTorrent({ hash }),
  stopTorrent: () => plugin.stopTorrent(),
  playTorrent: (options: Parameters<MobileStream["playTorrent"]>[0]) =>
    plugin.playTorrent(options),
};
export function nativeTorrentBridge() {
  if (typeof window === "undefined") return undefined;
  if (window.mochiDesktop?.streamTorrent) return window.mochiDesktop;
  if (
    Capacitor.isNativePlatform() &&
    Capacitor.isPluginAvailable("MochiStream")
  )
    return mobile;
  return undefined;
}
export function canWatchVideo(): boolean {
  return !!nativeTorrentBridge();
}

export const videoKinds = ["movie", "series", "anime"] as const;
export const isVideoKind = (kind: unknown): kind is (typeof videoKinds)[number] =>
  typeof kind === "string" && (videoKinds as readonly string[]).includes(kind);
/** Movies and anime are native desktop/mobile features, never web pages. */
export const videoFeaturesEnabled = () => canWatchVideo();

export const isRemoteVideo = (media: Media) =>
  !media.localFile && isVideoKind(media.kind);

export const requiresNativePlayback = (media: Media) =>
  isRemoteVideo(media) && !canWatchVideo();
