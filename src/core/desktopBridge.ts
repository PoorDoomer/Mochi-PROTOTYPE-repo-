export interface DesktopUpdateInfo {
  available: boolean;
  currentVersion?: string;
  latestVersion?: string;
  tagName?: string;
  releaseName?: string;
  notes?: string;
  publishedAt?: string;
  prerelease?: boolean;
  pageUrl?: string;
  downloadUrl?: string;
  assetName?: string;
  error?: string;
}

export type SubtitleSyncStage =
  | "preparing"
  | "listening"
  | "uploading"
  | "matching"
  | "finishing";

export interface SubtitleSyncProgress {
  requestId: string;
  stage: SubtitleSyncStage;
  progress?: number;
  detail?: string;
}

export interface SubtitleSyncTransform {
  type: string;
  offset_ms: number;
  scale: number;
  anchors: [number, number][] | null;
  confidence: number;
}

export interface SubtitleSyncWarning {
  code: string;
  message: string;
}

export interface SubtitleSyncResult {
  requestId?: string;
  text: string;
  format: string;
  transform: SubtitleSyncTransform;
  confidence: number;
  shiftMs: number;
  engine?: string;
  warnings?: SubtitleSyncWarning[];
  cachedAlignment?: boolean;
  speechRatio?: number;
  sampledMs?: number;
}

export interface NativeBridge {
  platform: string;
  prepareMedia?: (options: {
    url: string;
    audioId?: number;
    seconds: number;
    preferredLanguage?: string;
  }) => Promise<import("../features/useDesktopMedia").DesktopMediaInfo>;
  stopMedia?: () => Promise<void>;
  playExternal: (options: {
    player: "mpv" | "vlc";
    url?: string;
    data?: Uint8Array;
    extension?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  startMpv?: (options: {
    url: string;
    startSeconds?: number;
    title?: string;
    subtitleFiles?: string[];
    audioLanguage?: string;
    fullscreen?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  stopMpv?: () => Promise<{ ok: boolean }>;
  onMpvProgress?: (callback: (update: { name: string; data?: unknown }) => void) => void;
  streamTorrent?: (hash: string) => Promise<{
    base: string;
    token: string;
    files: { index: number; name: string; size: number }[];
  }>;
  stopTorrent?: () => Promise<void>;
  torrentStats?: () => Promise<{
    peers?: number;
    seeders?: number;
    pieces?: number;
    residentBytes?: number;
    cacheCapacity?: number;
    receivedBytes?: number;
    downBps?: number;
    upBps?: number;
    pieceCount?: number;
    pieceLength?: number;
    headTailReady?: boolean;
    bitmap?: number[];
  } | null>;
  playTorrent?: (options: {
    index: number;
    token: string;
    title: string;
    resume: number;
    logo?: string;
    background?: string;
    subtitles?: { url: string; lang?: string; label?: string }[];
    positionKey?: string;
  }) => Promise<{ seconds?: number; duration?: number; error?: string }>;
  openTorrent: (hash: string) => Promise<void>;
  checkUpdate?: (options?: { force?: boolean }) => Promise<DesktopUpdateInfo>;
  openUpdate?: (url: string) => Promise<{ ok: boolean; error?: string }>;
  syncSubtitles?: (options: {
    requestId: string;
    source?: string;
    uploadId?: string;
    subtitleText: string;
  }) => Promise<SubtitleSyncResult>;
  cancelSubtitleSync?: (requestId: string) => Promise<{ ok: boolean }>;
  beginSubtitleMedia?: () => Promise<{ uploadId: string }>;
  writeSubtitleMedia?: (
    uploadId: string,
    chunkBase64: string,
  ) => Promise<{ ok: boolean }>;
  endSubtitleMedia?: (
    uploadId: string,
  ) => Promise<{ uploadId: string; bytes?: number }>;
  cancelSubtitleMedia?: (uploadId: string) => Promise<{ ok: boolean }>;
  onSubtitleSyncProgress?: (
    callback: (update: SubtitleSyncProgress) => void,
  ) => void;
}

declare global {
  interface Window {
    mochiDesktop?: NativeBridge;
  }
}

export const desktopBridge = () =>
  typeof window === "undefined" ? undefined : window.mochiDesktop;

const syncProgressListeners = new Set<(update: SubtitleSyncProgress) => void>();
let progressBridgeBound = false;

/** One IPC listener fans progress events out to the active player request. */
export function subscribeSubtitleSyncProgress(
  listener: (update: SubtitleSyncProgress) => void,
) {
  syncProgressListeners.add(listener);
  const bridge = desktopBridge();
  if (!progressBridgeBound && bridge?.onSubtitleSyncProgress) {
    progressBridgeBound = true;
    bridge.onSubtitleSyncProgress((update) => {
      for (const current of [...syncProgressListeners]) {
        try {
          current(update);
        } catch {}
      }
    });
  }
  return () => {
    syncProgressListeners.delete(listener);
  };
}

/** Encode bytes for contextBridge IPC without relying on typed-array cloning. */
export function encodeBase64Chunk(bytes: Uint8Array) {
  let binary = "";
  const step = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += step) {
    const slice = bytes.subarray(offset, offset + step);
    let part = "";
    for (let i = 0; i < slice.length; i++) part += String.fromCharCode(slice[i]);
    binary += part;
  }
  return btoa(binary);
}

export function newSubtitleSyncRequestId() {
  try {
    return crypto.randomUUID();
  } catch {
    return (
      "sync-" +
      Date.now().toString(36) +
      "-" +
      Math.random().toString(36).slice(2, 10)
    );
  }
}

export function subtitleSyncStageLabel(
  update: SubtitleSyncProgress | null,
): string {
  if (!update) return "Preparing subtitle sync…";
  const percent =
    typeof update.progress === "number" && Number.isFinite(update.progress)
      ? " " + Math.round(Math.max(0, Math.min(1, update.progress)) * 100) + "%"
      : "";
  switch (update.stage) {
    case "preparing":
      return (update.detail || "Preparing video") + "…" + percent;
    case "listening":
      return "Listening for speech…" + percent;
    case "uploading":
      return "Sending to OpenSubtitles…";
    case "matching":
      return "Matching subtitle timing…" + percent;
    case "finishing":
      return "Finishing synced subtitle…";
    default:
      return "Syncing subtitles…";
  }
}

export function describeSubtitleSync(result: SubtitleSyncResult) {
  const confidence = Math.round(
    Math.max(0, Math.min(1, Number(result.confidence) || 0)) * 100,
  );
  const shiftMs = Math.round(Number(result.shiftMs) || 0);
  const seconds = (Math.abs(shiftMs) / 1000).toFixed(
    Math.abs(shiftMs) < 10000 ? 1 : 0,
  );
  const scale = Number(result.transform?.scale ?? 1) || 1;
  const stretch =
    Math.abs(scale - 1) > 0.001
      ? `, ${scale.toFixed(3)}× timing rate`
      : "";
  const shiftLabel =
    Math.abs(shiftMs) < 50
      ? "Timing already aligned"
      : `${shiftMs > 0 ? "+" : "−"}${seconds}s shift` + stretch;
  return {
    confidence,
    shiftLabel,
    quality:
      confidence >= 85
        ? ("good" as const)
        : confidence >= 60
          ? ("ok" as const)
          : ("low" as const),
  };
}
