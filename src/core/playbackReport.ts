export const buildInfo = {
  version: import.meta.env?.VITE_MOCHI_VERSION || "development",
  revision: import.meta.env?.VITE_MOCHI_REVISION || "local",
};

export interface PlaybackFailure {
  stage:
    | "torrent-metadata"
    | "file-selection"
    | "native-player"
    | "media-inspection"
    | "playback";
  code: string;
  elapsed?: number;
  fileCount?: number;
}

export function playbackFailureCode(
  error: unknown,
  stage: PlaybackFailure["stage"],
) {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  if (/timeout|timed out|deadline exceeded/i.test(message)) return "timeout";
  if (/metadata.*(?:limit|exceed)/i.test(message)) return "metadata-limit";
  if (/codec|unsupported|decod/i.test(message)) return "codec-unsupported";
  if (/no (?:playable )?video files/i.test(message)) return "no-video-files";
  if (
    stage === "file-selection" &&
    /selected episode|file index/i.test(message)
  )
    return "selected-file-unavailable";
  return stage + "-failed";
}

export async function copyPlaybackReport({
  stage,
  code,
  elapsed,
  fileCount,
}: PlaybackFailure) {
  const { Capacitor } = window as Window & {
    Capacitor?: { getPlatform(): string };
  };
  const platform =
    window.mochiDesktop?.platform || Capacitor?.getPlatform?.() || "web";
  await navigator.clipboard.writeText(
    JSON.stringify(
      {
        ...buildInfo,
        platform,
        stage,
        code,
        elapsedMs: elapsed,
        fileCount,
      },
      null,
      2,
    ),
  );
}
