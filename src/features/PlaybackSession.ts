import { attachFragmentStream } from "./FragmentStream";
import type Hls from "hls.js";
import type shaka from "shaka-player/dist/shaka-player.dash.js";
import {
  clampSeek,
  mayRetryNetwork,
  playbackProfile,
  protocolFor,
  PlaybackMetricsTracker,
  type PlaybackPhase,
  type PlaybackQuality,
} from "../core/playback";
export interface PlaybackState {
  phase: PlaybackPhase;
  intendedPlaying: boolean;
  time: number;
  duration: number;
  buffered: number;
  engine: string;
  levels: { height: number; bitrate: number }[];
  audio: { id: number; name: string; language: string }[];
  audioId: number;
  resolution: string;
  bandwidth: number | null;
  message: string;
}
export const emptyPlayback = (): PlaybackState => ({
  phase: "loading",
  intendedPlaying: false,
  time: 0,
  duration: 0,
  buffered: 0,
  engine: "Browser",
  levels: [],
  audio: [],
  audioId: -1,
  resolution: "",
  bandwidth: null,
  message: "",
});
type AudioVideo = HTMLVideoElement & {
  audioTracks?: EventTarget & {
    length: number;
    [index: number]: { label: string; language: string; enabled: boolean };
  };
};
/** Owns one captured media element; asynchronous engines never touch a successor. */
export class PlaybackSession {
  readonly metrics: PlaybackMetricsTracker;
  state = emptyPlayback();
  private fragmentAbort = new AbortController();
  private hls: Hls | null = null;
  private dash: shaka.Player | null = null;
  private disposed = false;
  private wantPlay = false;
  private intentVersion = 0;
  private networkAttempts = 0;
  private mediaAttempts = 0;
  private recoveryTimer?: ReturnType<typeof setTimeout>;
  private watchdog?: ReturnType<typeof setTimeout>;
  private frameId?: number;
  private seekingFrame = false;
  private frameDeadline = 0;
  private checkpoint: { seconds: number; duration: number } | null = null;
  private resumed = false;
  private resumeTarget: number | undefined;
  private removers: (() => void)[] = [];
  private lastSave = -1;
  private quality: PlaybackQuality;
  private timeline: "vod" | "live" | "unknown" = "unknown";
  private audioPreference: number | null = null;
  constructor(
    readonly video: AudioVideo,
    readonly source: string,
    private options: {
      quality: PlaybackQuality;
      resumeSeconds?: number;
      resumeDuration?: number;
      resumeRatio?: number;
      reportedDuration?: number;
      forwardOnly?: boolean;
      fragmentMime?: string;
      mime?: string;
      timeline?: "vod" | "live";
      onState: (state: PlaybackState) => void;
      onPosition: (seconds: number, duration: number) => void;
      onError: (message: string) => void;
    },
  ) {
    this.quality = options.quality;
    this.timeline = options.timeline || "unknown";
    this.resumeTarget = options.resumeSeconds;
    if (
      options.resumeSeconds !== undefined &&
      options.resumeDuration &&
      options.resumeDuration > 0
    )
      this.checkpoint = {
        seconds: options.resumeSeconds,
        duration: options.resumeDuration,
      };
    this.metrics = new PlaybackMetricsTracker(
      protocolFor(source, options.mime),
    );
    const listen = (event: string, action: () => void) => {
      const guarded = () => {
        if (!this.disposed) action();
      };
      video.addEventListener(event, guarded);
      this.removers.push(() => video.removeEventListener(event, guarded));
    };
    listen("play", () => {
      if (video.paused) return;
      this.wantPlay = true;
      this.intentVersion++;
      this.metrics.play();
      this.watchFrame();
      this.set({});
    });
    listen("playing", () => {
      if (video.paused) return;
      this.clearWatchdog();
      if (document.hidden) this.metrics.pause();
      else this.metrics.playing();
      this.set({ phase: "playing", message: "" });
      this.watchFrame();
    });
    listen("pause", () => {
      if (!video.paused) return;
      if (this.state.phase !== "recovering" && !video.error)
        this.wantPlay = false;
      this.metrics.pause();
      this.save();
      if (this.state.phase !== "error" && this.state.phase !== "recovering")
        this.set({ phase: "paused" });
    });
    listen("waiting", () => {
      this.metrics.waiting(video.paused, video.seeking, document.hidden);
      if (!video.paused || this.wantPlay) {
        this.set({
          phase: video.seeking
            ? "seeking"
            : this.metrics.metrics.startupMs === null
              ? "loading"
              : "buffering",
        });
        this.armWatchdog();
      }
    });
    listen("seeking", () => {
      if (!video.seeking) return;
      if (
        video.readyState >= 1 &&
        Number.isFinite(video.duration) &&
        video.duration > 0 &&
        Number.isFinite(video.currentTime)
      ) {
        this.checkpoint = {
          seconds: Math.max(0, Math.min(video.duration, video.currentTime)),
          duration: video.duration,
        };
        this.options.onPosition(
          this.checkpoint.seconds,
          this.checkpoint.duration,
        );
      }
      this.seekingFrame = true;
      this.frameDeadline = performance.now() + 10000;
      this.metrics.seek(video.currentTime);
      this.set({ phase: "seeking", time: video.currentTime });
      this.watchFrame();
      this.armWatchdog();
    });
    listen("seeked", () => {
      this.clearWatchdog();
      this.save();
      this.set({
        phase: video.paused ? "paused" : "playing",
        time: video.currentTime,
      });
      this.watchFrame();
    });
    listen("loadedmetadata", () => {
      if (video.readyState < 1) return;
      this.applyResume();
      this.readNativeAudio();
      this.set({ duration: video.duration });
    });
    listen("progress", () => this.applyResume());
    listen("loadeddata", () => {
      this.applyResume();
      if (video.readyState < 2) return;
      this.clearWatchdog();
      this.set({ phase: video.paused ? "ready" : "playing" });
    });
    listen("canplay", () => {
      this.applyResume();
      if (video.readyState < 3) return;
      this.clearWatchdog();
      if (this.wantPlay && video.paused)
        void video
          .play()
          .catch(() =>
            this.set({ phase: "paused", message: "Press Play to continue." }),
          );
      else if (video.paused && this.state.phase !== "error")
        this.set({ phase: "ready" });
    });
    listen("timeupdate", () => {
      const second = Math.floor(video.currentTime);
      if (Math.abs(second - this.lastSave) >= 5) {
        this.lastSave = second;
        this.save();
      }
      this.set({ time: video.currentTime, duration: video.duration });
    });
    listen("durationchange", () => this.set({ duration: video.duration }));
    listen("ended", () => {
      this.wantPlay = false;
      this.metrics.pause();
      this.save();
      this.set({ phase: "ended" });
    });
    listen("error", () => this.mediaError());
    const pagehide = () => this.save();
    window.addEventListener("pagehide", pagehide);
    this.removers.push(() => window.removeEventListener("pagehide", pagehide));
    const visibility = () => {
      if (document.hidden) {
        this.metrics.pause();
        this.save();
        this.clearWatchdog();
      } else if (!video.paused) {
        if (video.readyState < 3) {
          this.metrics.waiting(false, video.seeking, false);
          this.armWatchdog();
        } else this.metrics.playing();
      } else if (
        ["loading", "recovering", "seeking"].includes(this.state.phase)
      )
        this.armWatchdog();
    };
    document.addEventListener("visibilitychange", visibility);
    this.removers.push(() =>
      document.removeEventListener("visibilitychange", visibility),
    );
  }
  private applyResume() {
    const video = this.video;
    if (!this.resumed) {
      const target =
        this.resumeTarget ??
        ((this.options.resumeRatio || 0) > 0 &&
        (this.options.resumeRatio || 0) < 1 &&
        Number.isFinite(video.duration)
          ? this.options.resumeRatio! * video.duration
          : undefined);
      if (target !== undefined && this.options.forwardOnly && target <= 0.01) {
        this.resumed = true;
        return;
      }
      if (target !== undefined) {
        const value = clampSeek(
          video,
          target,
          this.timeline === "unknown"
            ? this.dash
              ? this.dash.isLive()
                ? "live"
                : "vod"
              : protocolFor(this.source, this.options.mime) === "direct"
                ? "vod"
                : "unknown"
            : this.timeline,
        );
        const buffered =
          !this.options.forwardOnly ||
          (value !== null &&
            Array.from({ length: video.buffered.length }, (_, i) => i).some(
              (i) =>
                value >= video.buffered.start(i) &&
                value < video.buffered.end(i),
            ));
        if (
          value !== null &&
          buffered &&
          (!this.options.forwardOnly || Math.abs(value - target) < 0.1)
        ) {
          video.currentTime = value;
          this.resumed = true;
        }
      } else this.resumed = true;
    }
  }
  private set(update: Partial<PlaybackState>) {
    if (this.disposed) return;
    if (
      this.state.phase === "error" &&
      update.phase &&
      update.phase !== "error"
    )
      return;
    let buffered = 0;
    for (let i = 0; i < this.video.buffered.length; i++)
      if (
        this.video.currentTime >= this.video.buffered.start(i) &&
        this.video.currentTime <= this.video.buffered.end(i)
      )
        buffered = this.video.buffered.end(i) - this.video.currentTime;
    this.state = {
      ...this.state,
      ...update,
      intendedPlaying: this.wantPlay,
      buffered,
      resolution: this.video.videoHeight
        ? `${this.video.videoWidth} × ${this.video.videoHeight}`
        : this.state.resolution,
      bandwidth: this.hls?.bandwidthEstimate || null,
    };
    this.options.onState(this.state);
  }
  private clearWatchdog() {
    clearTimeout(this.watchdog);
    this.watchdog = undefined;
  }
  private armWatchdog() {
    if (this.watchdog || this.disposed || document.hidden) return;
    this.watchdog = setTimeout(() => {
      this.watchdog = undefined;
      this.fail(
        "Playback did not become ready. Retry playback, refresh streams, or choose another source.",
      );
    }, 25000);
  }
  private fail(message: string) {
    if (this.disposed) return;
    this.save();
    clearTimeout(this.recoveryTimer);
    this.clearWatchdog();
    if (this.frameId !== undefined)
      this.video.cancelVideoFrameCallback?.(this.frameId);
    this.frameId = undefined;
    this.seekingFrame = false;
    this.metrics.abandonSeek();
    this.fragmentAbort.abort();
    this.hls?.stopLoad();
    this.set({ phase: "error", message });
    this.video.pause();
    if (!this.hls && !this.dash) {
      this.video.removeAttribute("src");
      this.video.load();
    }
    this.options.onError(message);
  }
  private recover(status: number, action: () => void) {
    if (this.state.phase === "recovering") return true;
    if (!mayRetryNetwork(status, this.networkAttempts)) return false;
    const delay = 500 * 3 ** this.networkAttempts++;
    this.metrics.recovery();
    this.set({
      phase: "recovering",
      message: `Retrying connection (${this.networkAttempts}/2)…`,
    });
    clearTimeout(this.recoveryTimer);
    this.recoveryTimer = setTimeout(() => {
      if (!this.disposed) {
        this.set({ phase: "loading" });
        action();
        this.armWatchdog();
      }
    }, delay);
    return true;
  }
  private mediaError() {
    const code = this.video.error?.code;
    if (
      !code ||
      code === 1 ||
      this.disposed ||
      this.state.phase === "recovering"
    )
      return;
    if (this.options.fragmentMime) {
      this.fail(
        code === 2
          ? "The stream connection was interrupted. Retry playback to reconnect at your saved position."
          : "This video could not be decoded. Retry playback or open VLC/mpv.",
      );
      return;
    }
    if (code === 2 && this.recover(0, () => this.reloadNative())) return;
    if (code === 3 && this.mediaAttempts++ < 1) {
      this.metrics.recovery();
      this.set({ phase: "recovering", message: "Recovering the decoder…" });
      this.resumeTarget = this.video.currentTime;
      this.resumed = false;
      this.hls ? this.hls.recoverMediaError() : this.reloadNative();
      this.armWatchdog();
      return;
    }
    this.fail(
      code === 4
        ? "This stream is unavailable or its container/codec is unsupported in this browser. Refresh streams, choose another stream or an installed desktop player."
        : "The stream could not be decoded. Retry playback or choose another source.",
    );
  }
  private reloadNative() {
    this.save();
    this.resumeTarget = this.checkpoint?.seconds ?? this.video.currentTime;
    this.resumed = false;
    this.set({ phase: "recovering" });
    this.video.load();
  }
  private save() {
    const total = this.options.reportedDuration ?? this.video.duration;
    if (
      this.video.readyState >= 2 &&
      !["loading", "recovering", "error"].includes(this.state.phase) &&
      Number.isFinite(total) &&
      total > 0 &&
      Number.isFinite(this.video.currentTime)
    )
      this.checkpoint = {
        seconds: Math.min(total, Math.max(0, this.video.currentTime)),
        duration: total,
      };
    if (this.checkpoint)
      this.options.onPosition(
        this.checkpoint.seconds,
        this.checkpoint.duration,
      );
  }
  private watchFrame() {
    if (this.frameId !== undefined || !this.video.requestVideoFrameCallback)
      return;
    this.frameId = this.video.requestVideoFrameCallback((_now, metadata) => {
      this.frameId = undefined;
      if (this.disposed) return;
      this.metrics.frame(metadata.mediaTime);
      if (
        this.seekingFrame &&
        this.metrics.awaitingSeekFrame &&
        performance.now() < this.frameDeadline
      )
        this.watchFrame();
      else {
        this.seekingFrame = false;
        this.metrics.abandonSeek();
        if (!this.video.paused && !document.hidden) this.metrics.playing();
      }
    });
  }
  private attachNative(engine: string) {
    this.set({ engine });
    const tracks = this.video.audioTracks;
    if (tracks)
      for (const event of ["change", "addtrack", "removetrack"]) {
        tracks.addEventListener(event, this.nativeAudioChange);
        this.removers.push(() =>
          tracks.removeEventListener(event, this.nativeAudioChange),
        );
      }
    this.video.src = this.source;
  }
    private readNativeAudio() {
        if (this.hls || this.dash || this.options.fragmentMime) return;
        const tracks = this.video.audioTracks;
        if (!tracks) return;
        // A chosen track survives reloadNative(): load() resets enabled flags.
        const preferred =
          this.audioPreference !== null && this.audioPreference < tracks.length
            ? this.audioPreference
            : -1;
        if (preferred >= 0 && !tracks[preferred].enabled)
          for (let i = 0; i < tracks.length; i++)
            tracks[i].enabled = i === preferred;
        this.set({
          audio: Array.from({ length: tracks.length }, (_, id) => ({
            id,
            name:
              tracks[id].label ||
              tracks[id].language ||
              (tracks.length === 1 ? "Original audio" : `Track ${id + 1}`),
            language: tracks[id].language,
          })),
          audioId:
            preferred >= 0
              ? preferred
              : (Array.from({ length: tracks.length }, (_, id) => id).find(
                  (id) => tracks[id].enabled,
                ) ?? -1),
        });
      }
  async start() {
    if (this.disposed) return;
    this.armWatchdog();
    const protocol = protocolFor(this.source, this.options.mime);
    try {
      if (this.options.fragmentMime) {
        this.set({ engine: "Mochi · local audio" });
        void attachFragmentStream(
          this.video,
          this.source,
          this.options.fragmentMime,
          this.options.reportedDuration!,
          this.fragmentAbort.signal,
        ).catch((error) => {
          if (!this.disposed && !this.fragmentAbort.signal.aborted) {
            this.fragmentAbort.abort();
            this.fail(
              error instanceof Error
                ? error.message
                : "Audio stream failed. Retry playback.",
            );
          }
        });
        return;
      }
      if (protocol === "direct") {
        this.attachNative("Browser");
        return;
      }
      if (protocol === "hls") {
        const Hls = (await import("hls.js")).default;
        if (this.disposed) return;
        if (!Hls.isSupported()) {
          if (this.video.canPlayType("application/vnd.apple.mpegurl")) {
            this.attachNative("Native HLS");
            return;
          }
          throw Error("Adaptive HLS playback is unavailable in this browser.");
        }
        const profile = playbackProfile(this.quality);
        const retry = {
          maxNumRetry: 2,
          retryDelayMs: 500,
          maxRetryDelayMs: 2000,
        };
        const loadPolicy = {
          default: {
            maxTimeToFirstByteMs: 10000,
            maxLoadTimeMs: 15000,
            timeoutRetry: retry,
            errorRetry: retry,
          },
        };
        const hls = (this.hls = new Hls({
          startPosition: Number.isFinite(this.resumeTarget)
            ? this.resumeTarget
            : -1,
          maxBufferLength: profile.forward,
          maxMaxBufferLength: profile.maximum,
          backBufferLength: profile.behind,
          maxBufferSize: profile.bytes,
          enableWorker: true,
          capLevelToPlayerSize: true,
          maxDevicePixelRatio: 2,
          capLevelOnFPSDrop: true,
          useMediaCapabilities: true,
          lowLatencyMode: false,
          fragLoadPolicy: loadPolicy,
          manifestLoadPolicy: loadPolicy,
          playlistLoadPolicy: loadPolicy,
        }));
        this.set({ engine: "hls.js" });
        hls.on(Hls.Events.LEVEL_LOADED, (_event, data) => {
          if (!this.disposed)
            this.timeline = data.details.live ? "live" : "vod";
        });
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (this.disposed) return;
          this.set({
            levels: hls.levels.map((l) => ({
              height: l.height,
              bitrate: l.bitrate,
            })),
          });
          this.applyQuality(this.quality);
        });
        hls.on(Hls.Events.LEVEL_SWITCHED, () => {
          if (!this.disposed) this.set({});
        });
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
          if (!this.disposed)
            this.set({
              audio: hls.audioTracks.map((t, id) => ({
                id,
                name: t.name || t.lang || `Track ${id + 1}`,
                language: t.lang || "",
              })),
              audioId: hls.audioTrack,
            });
        });
        hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, () => {
          if (!this.disposed) this.set({ audioId: hls.audioTrack });
        });
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal || this.disposed) return;
          const status = data.response?.code || 0;
          if (
            data.type === Hls.ErrorTypes.NETWORK_ERROR &&
            /load(error|timeout)/i.test(data.details) &&
            this.recover(status, () => hls.startLoad(this.video.currentTime))
          )
            return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && this.video.error) {
            this.mediaError();
            return;
          }
          this.fail(
            status === 401 || status === 403
              ? "The stream URL has expired or access was denied. Refresh streams or reconnect its service."
              : status === 404
                ? "This stream is no longer available. Refresh streams or choose another source."
                : "The adaptive stream could not recover. Retry playback or choose another source.",
          );
        });
        hls.attachMedia(this.video);
        hls.loadSource(this.source);
        return;
      }
      const Shaka = (await import("shaka-player/dist/shaka-player.dash.js"))
        .default;
      if (this.disposed) return;
      Shaka.polyfill.installAll();
      if (!Shaka.Player.isBrowserSupported())
        throw Error("DASH playback is unavailable in this browser.");
      const dash = (this.dash = new Shaka.Player());
      this.set({ engine: "Shaka DASH" });
      const profile = playbackProfile(this.quality);
      const retry = {
        maxAttempts: 3,
        baseDelay: 500,
        backoffFactor: 2,
        timeout: 15000,
      };
      dash.configure({
        abr: { restrictToElementSize: true },
        streaming: {
          bufferingGoal: profile.forward,
          bufferBehind: profile.behind,
          rebufferingGoal: 2,
          retryParameters: retry,
        },
        manifest: { retryParameters: retry },
      });
      dash.addEventListener("error", (event) => {
        if (this.disposed) return;
        const detail = (event as Event & { detail: shaka.util.Error }).detail;
        if (detail.severity !== Shaka.util.Error.Severity.CRITICAL) return;
        if (
          detail.category === Shaka.util.Error.Category.NETWORK &&
          this.recover(
            typeof detail.data?.[1] === "number" ? detail.data[1] : 0,
            () => {
              dash.retryStreaming();
            },
          )
        )
          return;
        this.fail(
          detail.category === Shaka.util.Error.Category.DRM
            ? "This stream requires an authorized DRM/license integration, which is not connected here."
            : "The DASH stream could not recover. Retry playback or choose another source.",
        );
      });
      const read = () => {
        if (this.disposed) return;
        const tracks = dash.getVariantTracks();
        const audio = dash.getAudioTracks();
        this.set({
          levels: tracks.map((t) => ({
            height: t.height || 0,
            bitrate: t.bandwidth || 0,
          })),
          audio: audio.map((t, id) => ({
            id,
            name: t.label || t.language || "Default",
            language: t.language || "",
          })),
          audioId: audio.findIndex((t) => t.active),
        });
      };
      dash.addEventListener("trackschanged", read);
      dash.addEventListener("variantchanged", read);
      await dash.attach(this.video);
      if (this.disposed) return;
      await dash.load(this.source, this.resumeTarget);
      if (this.disposed) return;
      this.timeline = dash.isLive() ? "live" : "vod";
      read();
      this.applyQuality(this.quality);
    } catch (e) {
      if (!this.disposed) {
        const code = (e as { code?: unknown })?.code;
        this.fail(
          code === 4032
            ? "The DASH container/codec is unsupported in this browser. Choose an HLS/direct stream or an installed desktop player."
            : e instanceof Error &&
                [
                  "DASH playback is unavailable in this browser.",
                  "Adaptive HLS playback is unavailable in this browser.",
                ].includes(e.message)
              ? e.message +
                " Choose another stream or an installed desktop player."
              : "The playback engine could not attach or load this stream" +
                (typeof code === "number" ? ` (engine error ${code})` : "") +
                ". Retry playback or choose another source.",
        );
      }
    }
  }
  private nativeAudioChange = () => this.readNativeAudio();
  applyQuality(quality: PlaybackQuality) {
    this.quality = quality;
    const profile = playbackProfile(quality);
    if (this.hls) {
      this.hls.capLevelToPlayerSize = !Number.isFinite(profile.height);
      Object.assign(this.hls.config, {
        maxBufferLength: profile.forward,
        maxMaxBufferLength: profile.maximum,
        backBufferLength: profile.behind,
        maxBufferSize: profile.bytes,
      });
      const eligible = this.hls.levels
        .map((level, id) => ({ level, id }))
        .filter(({ level }) => !level.height || level.height <= profile.height);
      this.hls.autoLevelCapping = Number.isFinite(profile.height)
        ? (eligible.at(-1)?.id ?? 0)
        : -1;
    }
    this.dash?.configure({
      abr: {
        restrictions: { maxHeight: profile.height },
        restrictToElementSize: true,
      },
      streaming: {
        bufferingGoal: profile.forward,
        bufferBehind: profile.behind,
      },
    });
    this.metrics.event("quality-preference");
  }
    selectAudio(id: number) {
        if (!Number.isInteger(id) || id < 0) return;
        if (this.hls) {
          if (id >= this.hls.audioTracks.length) return;
          this.hls.audioTrack = id;
        } else if (this.dash) {
          const track = this.dash.getAudioTracks()[id];
          if (!track) return;
          this.dash.selectAudioTrack(track);
        } else if (this.video.audioTracks) {
          const tracks = this.video.audioTracks;
          if (id >= tracks.length) return;
          for (let i = 0; i < tracks.length; i++) tracks[i].enabled = i === id;
        } else return;
        this.audioPreference = id;
        this.metrics.event("audio-preference");
        this.set({ audioId: id });
      }
  seek(target: number) {
    const timeline =
      this.timeline === "unknown" &&
      (this.dash
        ? !this.dash.isLive()
        : protocolFor(this.source, this.options.mime) === "direct")
        ? "vod"
        : this.timeline;
    const value = clampSeek(this.video, target, timeline);
    if (value !== null) {
      // A user seek supersedes a pending saved-position restoration.
      this.resumed = true;
      this.resumeTarget = value;
      // A deliberate seek is user context even before its requested data arrives.
      // Do not confuse it with an unready load/reset that happens to report zero.
      if (Number.isFinite(this.video.duration) && this.video.duration > 0) {
        this.checkpoint = { seconds: value, duration: this.video.duration };
        this.options.onPosition(value, this.video.duration);
      }
      if (Math.abs(this.video.currentTime - value) > 0.000001)
        this.video.currentTime = value;
    }
  }
  play() {
    if (this.disposed)
      return Promise.reject(
        new DOMException("Playback session was disposed.", "AbortError"),
      );
    const intent = ++this.intentVersion;
    this.wantPlay = true;
    this.set({});
    this.metrics.play();
    this.watchFrame();
    return this.video.play().catch((error) => {
      if (!this.disposed && this.intentVersion === intent) {
        this.wantPlay = false;
        this.set({ phase: "paused", message: "Press Play to continue." });
      }
      throw error;
    });
  }
  get intendedPlaying() {
    return this.wantPlay;
  }
  pause() {
    this.intentVersion++;
    this.wantPlay = false;
    this.video.pause();
    this.set({});
  }
  async dispose() {
    if (this.disposed) return;
    this.save();
    this.metrics.pause();
    this.disposed = true;
    this.fragmentAbort.abort();
    clearTimeout(this.recoveryTimer);
    this.clearWatchdog();
    if (this.frameId !== undefined)
      this.video.cancelVideoFrameCallback?.(this.frameId);
    this.removers.forEach((remove) => remove());
    this.video.pause();
    this.hls?.destroy();
    try {
      await this.dash?.destroy();
    } finally {
      this.video.removeAttribute("src");
      this.video.load();
    }
  }
}
