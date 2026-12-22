/**
 * Optional Web Audio mastering chain: dialogue-boosting night mode, loudness
 * boost with safety limiting, and a neutral bypass. Pure config stays testable
 * in Node; the graph is only created when the user enables an enhancement.
 */

export type AudioEnhancement = "off" | "night" | "boost";

export interface AudioCompressorSettings {
  threshold: number;
  knee: number;
  ratio: number;
  attack: number;
  release: number;
}

export interface AudioEnhancementPreset {
  label: string;
  description: string;
  inputGain: number;
  outputGain: number;
  dialogueGain: number;
  bassGain: number;
  compressor: AudioCompressorSettings;
}

export const AUDIO_ENHANCEMENTS: Record<
  AudioEnhancement,
  AudioEnhancementPreset
> = {
  off: {
    label: "Off",
    description: "Original audio mix.",
    inputGain: 1,
    outputGain: 1,
    dialogueGain: 0,
    bassGain: 0,
    compressor: { threshold: 0, knee: 0, ratio: 1, attack: 0.003, release: 0.25 },
  },
  night: {
    label: "Night mode · clear dialogue",
    description: "Tames explosions and raises quiet dialogue.",
    inputGain: 1.3,
    outputGain: 1,
    dialogueGain: 5,
    bassGain: -3,
    compressor: {
      threshold: -28,
      knee: 18,
      ratio: 3.5,
      attack: 0.008,
      release: 0.3,
    },
  },
  boost: {
    label: "Loudness boost",
    description: "Up to 2× louder with a safety limiter.",
    inputGain: 1.8,
    outputGain: 1,
    dialogueGain: 2,
    bassGain: 0,
    compressor: {
      threshold: -10,
      knee: 6,
      ratio: 8,
      attack: 0.003,
      release: 0.2,
    },
  },
};

const STORAGE_KEY = "mochi.player.audioEnhancement";

export function normalizeAudioEnhancement(value: unknown): AudioEnhancement {
  return value === "night" || value === "boost" ? value : "off";
}

export function loadAudioEnhancement(): AudioEnhancement {
  try {
    if (typeof localStorage === "undefined") return "off";
    return normalizeAudioEnhancement(localStorage.getItem(STORAGE_KEY));
  } catch {
    return "off";
  }
}

export function saveAudioEnhancement(value: AudioEnhancement) {
  try {
    localStorage.setItem(STORAGE_KEY, normalizeAudioEnhancement(value));
  } catch {}
}

export interface AudioMasterGraph {
  setPreset(preset: AudioEnhancement): void;
  resume(): void;
  contextState(): string;
}

const graphs = new WeakMap<HTMLMediaElement, AudioMasterGraph>();

/** Return whether an audio element's current source can safely use Web Audio. */
export function canProcessAudio(
  video: Pick<HTMLMediaElement, "currentSrc" | "src">,
  locationHref = typeof location !== "undefined" ? location.href : "",
): boolean {
  try {
    const value = video.currentSrc || video.src || "";
    if (!value) return true;
    if (/^(?:blob:|data:)/i.test(value)) return true;
    return new URL(value, locationHref || "http://localhost").origin === new URL(locationHref || "http://localhost").origin;
  } catch {
    return false;
  }
}

export function createAudioMaster(video: HTMLVideoElement): AudioMasterGraph {
  const existing = graphs.get(video);
  if (existing) return existing;
  let context: AudioContext | null = null;
  let source: MediaElementAudioSourceNode | null = null;
  let input: GainNode | null = null;
  let compressor: DynamicsCompressorNode | null = null;
  let bass: BiquadFilterNode | null = null;
  let dialogue: BiquadFilterNode | null = null;
  let gain: GainNode | null = null;
  let preset: AudioEnhancement = "off";

  const apply = (value: AudioEnhancement) => {
    preset = value;
    if (!context || !input || !compressor || !bass || !dialogue || !gain) return;
    const config = AUDIO_ENHANCEMENTS[preset];
    input.gain.value = config.inputGain;
    compressor.threshold.value = config.compressor.threshold;
    compressor.knee.value = config.compressor.knee;
    compressor.ratio.value = config.compressor.ratio;
    compressor.attack.value = config.compressor.attack;
    compressor.release.value = config.compressor.release;
    bass.gain.value = config.bassGain;
    dialogue.gain.value = config.dialogueGain;
    gain.gain.value = config.outputGain;
  };

  const ensure = () => {
    if (context) return true;
    const Coder =
      typeof window !== "undefined"
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext
        : undefined;
    if (!Coder) return false;
    try {
      context = new Coder();
      source = context.createMediaElementSource(video);
      input = context.createGain();
      compressor = context.createDynamicsCompressor();
      bass = context.createBiquadFilter();
      bass.type = "lowshelf";
      bass.frequency.value = 110;
      dialogue = context.createBiquadFilter();
      dialogue.type = "peaking";
      dialogue.frequency.value = 2400;
      dialogue.Q.value = 0.8;
      gain = context.createGain();
      // source -> input trim -> compressor -> bass shelf -> dialogue EQ -> output.
      source.connect(input);
      input.connect(compressor);
      compressor.connect(bass);
      bass.connect(dialogue);
      dialogue.connect(gain);
      gain.connect(context.destination);
      return true;
    } catch {
      context = null;
      source = input = null;
      compressor = null;
      bass = dialogue = null;
      gain = null;
      return false;
    }
  };

  const graph: AudioMasterGraph = {
    setPreset(next) {
      const normalized = normalizeAudioEnhancement(next);
      if (normalized !== "off" && !ensure()) return;
      if (!context) {
        preset = "off";
        return;
      }
      apply(normalized);
      if (source && context.state === "suspended" && normalized !== "off")
        void context.resume().catch(() => {});
    },
    resume() {
      if (context && context.state === "suspended")
        void context.resume().catch(() => {});
    },
    contextState() {
      return context?.state || "uninitialized";
    },
  };
  graphs.set(video, graph);
  graph.setPreset(preset);
  return graph;
}
