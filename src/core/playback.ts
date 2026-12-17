export type PlaybackQuality =
  "auto" | "data-saver" | "stable" | "720p" | "1080p";
export type PlaybackPhase =
  | "loading"
  | "ready"
  | "playing"
  | "paused"
  | "seeking"
  | "buffering"
  | "recovering"
  | "ended"
  | "error";
export function playbackProfile(quality: PlaybackQuality) {
  return quality === "data-saver"
    ? {
        forward: 10,
        maximum: 15,
        behind: 30,
        bytes: 16 * 1024 * 1024,
        height: 360,
      }
    : {
        forward: quality === "stable" ? 30 : 20,
        maximum: quality === "stable" ? 45 : 30,
        behind: 30,
        bytes: 32 * 1024 * 1024,
        height:
          quality === "720p" ? 720 : quality === "1080p" ? 1080 : Infinity,
      };
}
export function protocolFor(source: string, mime = "") {
  if (/\.mpd(?:[?#]|$)/i.test(source) || mime.includes("dash")) return "dash";
  if (/\.m3u8(?:[?#]|$)/i.test(source) || /mpegurl/i.test(mime)) return "hls";
  return "direct";
}
export function clampSeek(
  video: Pick<HTMLVideoElement, "duration" | "seekable">,
  target: number,
  timeline: "vod" | "live" | "unknown" = "unknown",
) {
  if (!Number.isFinite(target)) return null;
  if (
    timeline === "vod" &&
    Number.isFinite(video.duration) &&
    video.duration > 0
  )
    return Math.max(0, Math.min(video.duration - 0.01, target));
  if (video.seekable.length) {
    for (let i = 0; i < video.seekable.length; i++)
      if (target >= video.seekable.start(i) && target <= video.seekable.end(i))
        return target;
    // Prefer the closest available boundary; do not seek into a known gap.
    let nearest = video.seekable.start(0);
    for (let i = 0; i < video.seekable.length; i++)
      for (const edge of [
        video.seekable.start(i),
        Math.max(video.seekable.start(i), video.seekable.end(i) - 0.01),
      ])
        if (Math.abs(edge - target) < Math.abs(nearest - target))
          nearest = edge;
    return nearest;
  }
  return Number.isFinite(video.duration) && video.duration > 0
    ? Math.max(0, Math.min(video.duration - 0.01, target))
    : null;
}
export function mayRetryNetwork(status: number, attempts: number) {
  return (
    Number.isInteger(attempts) &&
    attempts >= 0 &&
    attempts < 2 &&
    (status === 0 ||
      status === 408 ||
      status === 429 ||
      (status >= 500 && status <= 599))
  );
}
export interface PlaybackMetrics {
  protocol: string;
  startupMs: number | null;
  seeks: number;
  lastSeekMs: number | null;
  rebufferCount: number;
  rebufferMs: number;
  playedMs: number;
  recoveries: number;
  droppedFrames: number | null;
  totalFrames: number | null;
  events: { atMs: number; event: string }[];
}
/** Local, bounded, deliberately URL/title/token-free presentation diagnostics. */
export class PlaybackMetricsTracker {
  readonly metrics: PlaybackMetrics;
  private born: number;
  private start: number | null = null;
  private seekAt: number | null = null;
  private seekTarget: number | null = null;
  private playingAt: number | null = null;
  private waitingAt: number | null = null;
  private first = false;
  constructor(
    protocol: string,
    private now = () => performance.now(),
  ) {
    this.born = now();
    this.metrics = {
      protocol,
      startupMs: null,
      seeks: 0,
      lastSeekMs: null,
      rebufferCount: 0,
      rebufferMs: 0,
      playedMs: 0,
      recoveries: 0,
      droppedFrames: null,
      totalFrames: null,
      events: [],
    };
  }
  event(event: string) {
    if (!/^[a-z-]{1,40}$/.test(event)) return;
    this.metrics.events.push({
      atMs: Math.round(this.now() - this.born),
      event,
    });
    if (this.metrics.events.length > 64) this.metrics.events.shift();
  }
  play() {
    if (this.start === null) this.start = this.now();
    this.event("play-request");
  }
  private stopPlaying() {
    if (this.playingAt !== null)
      this.metrics.playedMs += this.now() - this.playingAt;
    this.playingAt = null;
  }
  private finishWaiting() {
    if (this.waitingAt !== null)
      this.metrics.rebufferMs += this.now() - this.waitingAt;
    this.waitingAt = null;
  }
  playing() {
    this.finishWaiting();
    if (this.playingAt === null) this.playingAt = this.now();
    this.event("playing");
  }
  pause() {
    this.stopPlaying();
    this.finishWaiting();
    this.event("paused");
  }
  waiting(paused: boolean, seeking: boolean, hidden: boolean) {
    this.stopPlaying();
    if (
      this.first &&
      !paused &&
      !seeking &&
      !hidden &&
      this.seekAt === null &&
      this.waitingAt === null
    ) {
      this.waitingAt = this.now();
      this.metrics.rebufferCount++;
      this.event("rebuffer");
    }
  }
  abandonSeek() {
    this.seekAt = this.seekTarget = null;
  }
  get awaitingSeekFrame() {
    return this.seekAt !== null;
  }
  seek(target: number) {
    this.stopPlaying();
    this.finishWaiting();
    this.seekAt = this.now();
    this.seekTarget = target;
    this.metrics.seeks++;
    this.event("seek-request");
  }
  frame(mediaTime: number) {
    if (!this.first && this.start !== null) {
      this.first = true;
      this.metrics.startupMs = this.now() - this.start;
      this.event("first-frame");
    }
    if (
      this.seekAt !== null &&
      this.seekTarget !== null &&
      Math.abs(mediaTime - this.seekTarget) < 0.5
    ) {
      this.metrics.lastSeekMs = this.now() - this.seekAt;
      this.seekAt = this.seekTarget = null;
      this.event("seek-presented");
    }
  }
  recovery() {
    this.metrics.recoveries++;
    this.event("recovery");
  }
  snapshot(video?: HTMLVideoElement) {
    const frame = video?.getVideoPlaybackQuality?.();
    return {
      ...this.metrics,
      playedMs:
        this.metrics.playedMs +
        (this.playingAt === null ? 0 : this.now() - this.playingAt),
      rebufferMs:
        this.metrics.rebufferMs +
        (this.waitingAt === null ? 0 : this.now() - this.waitingAt),
      droppedFrames: frame?.droppedVideoFrames ?? null,
      totalFrames: frame?.totalVideoFrames ?? null,
      events: [...this.metrics.events],
    };
  }
}
