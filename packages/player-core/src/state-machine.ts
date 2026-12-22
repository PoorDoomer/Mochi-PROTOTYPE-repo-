/** Pure playback state machine, policy and recovery budgets. */

export type PlaybackQuality =
  | "auto"
  | "data-saver"
  | "stable"
  | "720p"
  | "1080p";

export type PlaybackPhase =
  | "idle"
  | "loading"
  | "ready"
  | "playing"
  | "paused"
  | "seeking"
  | "buffering"
  | "recovering"
  | "ended"
  | "error";

export interface PlaybackProfile {
  forward: number;
  maximum: number;
  behind: number;
  bytes: number;
  height: number;
}

export function playbackProfile(quality: PlaybackQuality): PlaybackProfile {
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
        height: quality === "720p" ? 720 : quality === "1080p" ? 1080 : Infinity,
      };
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

export function networkRetryDelay(attempt: number) {
  return 500 * 3 ** Math.max(0, Math.floor(attempt));
}

export interface PlaybackCheckpoint {
  seconds: number;
  duration: number;
}

export interface PlaybackMachineState {
  phase: PlaybackPhase;
  intendedPlaying: boolean;
  time: number;
  duration: number;
  buffered: number;
  retries: number;
  mediaRetries: number;
  recoveries: number;
  seeks: number;
  message: string;
  error: string;
  checkpoint: PlaybackCheckpoint | null;
  firstFrameAt: number | null;
  startedAt: number | null;
  ended: boolean;
}

export type PlaybackEvent =
  | { type: "load"; at?: number }
  | { type: "play" }
  | { type: "pause" }
  | { type: "playing"; at?: number }
  | { type: "waiting"; seeking?: boolean; readyState?: number }
  | { type: "time"; time: number; duration: number; readyState?: number }
  | { type: "seeking"; time: number; duration?: number }
  | { type: "seeked"; time: number; duration?: number }
  | { type: "ended"; time?: number; duration?: number }
  | { type: "error"; message?: string }
  | { type: "recover"; delayMs?: number }
  | { type: "retry" }
  | { type: "media-recover" }
  | { type: "buffered"; seconds: number }
  | { type: "dispose" };

export function createPlaybackMachine(
  initial: Partial<PlaybackMachineState> = {},
): PlaybackMachineState {
  return {
    phase: "idle",
    intendedPlaying: false,
    time: 0,
    duration: 0,
    buffered: 0,
    retries: 0,
    mediaRetries: 0,
    recoveries: 0,
    seeks: 0,
    message: "",
    error: "",
    checkpoint: null,
    firstFrameAt: null,
    startedAt: null,
    ended: false,
    ...initial,
  };
}

function updateCheckpoint(
  state: PlaybackMachineState,
  time: number,
  duration: number,
): PlaybackCheckpoint | null {
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0)
    return state.checkpoint;
  const seconds = Math.max(0, Math.min(duration, time));
  return { seconds, duration };
}

export function transitionPlayback(
  state: PlaybackMachineState,
  event: PlaybackEvent,
): PlaybackMachineState {
  switch (event.type) {
    case "load":
      return {
        ...state,
        phase: "loading",
        time: 0,
        buffered: 0,
        seeks: 0,
        recoveries: 0,
        message: "",
        error: "",
        ended: false,
        startedAt: event.at ?? state.startedAt,
        firstFrameAt: null,
      };
    case "play":
      return {
        ...state,
        intendedPlaying: true,
        ended: false,
        error: "",
        phase:
          state.phase === "ready" || state.phase === "paused" || state.phase === "ended"
            ? "playing"
            : state.phase,
      };
    case "pause":
      return {
        ...state,
        intendedPlaying: false,
        phase:
          state.phase === "error" || state.phase === "ended"
            ? state.phase
            : "paused",
      };
    case "playing":
      return {
        ...state,
        phase: "playing",
        message: "",
        firstFrameAt: state.firstFrameAt ?? event.at ?? null,
      };
    case "waiting":
      return {
        ...state,
        phase: event.seeking
          ? "seeking"
          : state.firstFrameAt === null
            ? "loading"
            : "buffering",
      };
    case "time":
      return {
        ...state,
        time: Number.isFinite(event.time) ? event.time : state.time,
        duration:
          Number.isFinite(event.duration) && event.duration > 0
            ? event.duration
            : state.duration,
        checkpoint: updateCheckpoint(
          state,
          event.time,
          Number.isFinite(event.duration) && event.duration > 0
            ? event.duration
            : state.duration,
        ),
      };
    case "seeking":
      return {
        ...state,
        phase: "seeking",
        seeks: state.seeks + 1,
        time: Number.isFinite(event.time) ? event.time : state.time,
        checkpoint: updateCheckpoint(
          state,
          event.time,
          event.duration && event.duration > 0 ? event.duration : state.duration,
        ),
      };
    case "seeked":
      return {
        ...state,
        phase: state.intendedPlaying ? "playing" : "paused",
        time: Number.isFinite(event.time) ? event.time : state.time,
        checkpoint: updateCheckpoint(
          state,
          event.time,
          event.duration && event.duration > 0 ? event.duration : state.duration,
        ),
      };
    case "buffered":
      return {
        ...state,
        buffered: Math.max(0, Number.isFinite(event.seconds) ? event.seconds : 0),
      };
    case "ended":
      return {
        ...state,
        phase: "ended",
        intendedPlaying: false,
        ended: true,
        time:
          Number.isFinite(event.time) && event.time !== undefined
            ? event.time
            : state.duration || state.time,
        duration: event.duration && event.duration > 0 ? event.duration : state.duration,
        checkpoint: updateCheckpoint(
          state,
          Number.isFinite(event.duration) && event.duration ? event.duration : state.duration,
          event.duration && event.duration > 0 ? event.duration : state.duration,
        ),
      };
    case "error":
      return {
        ...state,
        phase: "error",
        message: event.message || "Playback failed.",
      };
    case "recover":
      return {
        ...state,
        phase: "recovering",
        retries: state.retries + 1,
        recoveries: state.recoveries + 1,
        message: event.delayMs
          ? `Retrying connection (${state.retries + 1}/2)…`
          : state.message,
      };
    case "media-recover":
      return {
        ...state,
        phase: "recovering",
        mediaRetries: state.mediaRetries + 1,
        recoveries: state.recoveries + 1,
        message: "Recovering the decoder…",
      };
    case "retry":
      return {
        ...state,
        phase: "loading",
        error: "",
        message: "",
        retries: 0,
        recoveries: 0,
        ended: false,
      };
    case "dispose":
      return { ...state, phase: "idle", intendedPlaying: false };
    default:
      return state;
  }
}

/** Does the session still have network recovery budget? */
export function canRecover(
  state: PlaybackMachineState,
  status: number,
): boolean {
  return mayRetryNetwork(status, state.retries);
}

/** Safe ratio for a progress bar; 0 for unready or unknown durations. */
export function playbackRatio(state: Pick<PlaybackMachineState, "time" | "duration">) {
  if (!Number.isFinite(state.duration) || state.duration <= 0) return 0;
  return Math.max(0, Math.min(1, state.time / state.duration));
}

export interface PlaybackQueueItem {
  id: string;
  title?: string;
  fingerprint?: string;
}

/**
 * Maintain a bounded, loop-free binge queue. Returns the next item after the
 * current id (wrapping only when requested) so episode switching is O(1).
 */
export function nextQueueItem<T extends PlaybackQueueItem>(
  queue: T[],
  currentId: string | null,
  options: { wrap?: boolean } = {},
): T | null {
  if (!queue.length) return null;
  const index = queue.findIndex((item) => item.id === currentId);
  if (index < 0) return queue[0];
  if (index + 1 < queue.length) return queue[index + 1];
  return options.wrap ? queue[0] : null;
}
