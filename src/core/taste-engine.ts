import type { Entry, Media } from "./types";
import type { HistoryItem } from "./history";

export const VIBE_AXES = [
  "cozy-healing",
  "melancholic-poetic",
  "dark-visceral",
  "humorous-playful",
  "tense-thriller",
  "romantic-warm",
  "slow-burn-character",
  "high-stakes-action",
  "clever-strategic",
  "mind-bending-mystery",
  "epic-worldbuilding",
  "short-complete",
  "speculative-scifi",
  "folklore-fantasy",
  "slice-of-life",
  "artistic-experimental",
] as const;
export type VibeAxis = (typeof VIBE_AXES)[number];

const AXIS_KEYWORDS: Record<VibeAxis, string[]> = {
  "cozy-healing": [
    "cozy",
    "healing",
    "gentle",
    "comfort",
    "wholesome",
    "iyashikei",
    "slice of life",
    "friendship",
    "found family",
    "tea",
    "cafe",
    "garden",
    "warm",
  ],
  "melancholic-poetic": [
    "melancholic",
    "melancholy",
    "poetic",
    "bittersweet",
    "lonely",
    "quiet",
    "literary",
    "grief",
    "nostalgia",
    "nostalgic",
    "tragedy",
    "beautiful",
  ],
  "dark-visceral": [
    "dark",
    "horror",
    "gore",
    "psychological",
    "thriller",
    "crime",
    "revenge",
    "survival",
    "brutal",
    "haunting",
    "disturbing",
    "monster",
  ],
  "humorous-playful": [
    "comedy",
    "funny",
    "humor",
    "playful",
    "satire",
    "parody",
    "gag",
    "romcom",
    "whimsical",
    "lighthearted",
  ],
  "tense-thriller": [
    "thriller",
    "suspense",
    "mystery",
    "detective",
    "spy",
    "conspiracy",
    "tense",
    "political",
    "crime",
    "investigation",
  ],
  "romantic-warm": [
    "romance",
    "romantic",
    "love",
    "shoujo",
    "josei",
    "relationship",
    "dating",
    "drama",
    "heartfelt",
  ],
  "slow-burn-character": [
    "character",
    "coming of age",
    "slice of life",
    "drama",
    "slow",
    "journey",
    "family",
    "growth",
    "episodic",
    "everyday",
  ],
  "high-stakes-action": [
    "action",
    "battle",
    "fighting",
    "adventure",
    "shounen",
    "superhero",
    "war",
    "tournament",
    "martial arts",
    "epic",
    "hero",
  ],
  "clever-strategic": [
    "strategy",
    "mystery",
    "detective",
    "puzzle",
    "heist",
    "scheme",
    "political",
    "philosophical",
    "science",
    "research",
    "essay",
  ],
  "mind-bending-mystery": [
    "mind-bending",
    "psychological",
    "surreal",
    "time loop",
    "isekai",
    "mystery",
    "thriller",
    "twist",
    "space",
    "dream",
    "simulation",
  ],
  "epic-worldbuilding": [
    "fantasy",
    "epic",
    "worldbuilding",
    "adventure",
    "history",
    "historical",
    "kingdom",
    "magic",
    "mythology",
    "sci-fi",
    "space",
  ],
  "short-complete": [
    "short",
    "one-shot",
    "oneshot",
    "anthology",
    "novella",
    "essay",
    "film",
    "movie",
    "complete",
  ],
  "speculative-scifi": [
    "sci-fi",
    "scifi",
    "science fiction",
    "space",
    "cyberpunk",
    "robot",
    "ai",
    "future",
    "physics",
    "research",
    "technology",
  ],
  "folklore-fantasy": [
    "fantasy",
    "magic",
    "magical",
    "folklore",
    "fairy tale",
    "mythology",
    "witch",
    "dragon",
    "spirit",
    "fable",
    "supernatural",
  ],
  "slice-of-life": [
    "slice of life",
    "everyday",
    "school",
    "cooking",
    "food",
    "music",
    "travel",
    "daily",
    "family",
    "cozy",
    "garden",
  ],
  "artistic-experimental": [
    "artistic",
    "experimental",
    "avant-garde",
    "surreal",
    "poetry",
    "art",
    "animation",
    "open film",
    "short",
    "indie",
    "literary",
  ],
};

const vectorCache = new WeakMap<Media, number[]>();

function normalizeVector(values: number[]) {
  let norm = 0;
  for (const value of values) norm += value * value;
  norm = Math.sqrt(norm);
  if (norm <= 1e-9) return values.map(() => 0);
  return values.map((value) => value / norm);
}

export function vibeVector(media: Media): number[] {
  const cached = vectorCache.get(media);
  if (cached) return cached;
  const haystack = [
    media.title,
    media.creator,
    ...(media.tags || []),
    media.description || "",
  ]
    .join(" ")
    .toLowerCase();
  const vector = VIBE_AXES.map((axis) => {
    let score = 0;
    for (const keyword of AXIS_KEYWORDS[axis]) {
      if (haystack.includes(keyword)) score += 1;
    }
    return score;
  });
  // Subtle format priors make cold-start vectors useful even without tags.
  const kindIndex: Partial<Record<Media["kind"], VibeAxis[]>> = {
    manga: ["high-stakes-action", "epic-worldbuilding"],
    anime: ["epic-worldbuilding", "artistic-experimental"],
    book: ["slow-burn-character", "artistic-experimental"],
    paper: ["clever-strategic", "speculative-scifi"],
    movie: ["artistic-experimental", "epic-worldbuilding"],
    series: ["slow-burn-character", "tense-thriller"],
  };
  for (const axis of kindIndex[media.kind] || [])
    vector[VIBE_AXES.indexOf(axis)] += 0.35;
  const normalized = normalizeVector(vector);
  vectorCache.set(media, normalized);
  return normalized;
}

export function cosine(a: number[], b: number[]) {
  if (!a.length || !b.length) return 0;
  let dot = 0;
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) dot += a[i] * b[i];
  return Math.max(0, Math.min(1, dot));
}

export const MOOD_LENSES = [
  {
    id: "quiet",
    label: "Quiet & healing",
    emoji: "🌧️",
    hint: "Gentle, cozy and comforting",
    axes: {
      "cozy-healing": 1,
      "slice-of-life": 0.7,
      "slow-burn-character": 0.6,
      "melancholic-poetic": 0.25,
    },
  },
  {
    id: "thrill",
    label: "Can't put down",
    emoji: "🔥",
    hint: "Tense, fast and high-stakes",
    axes: {
      "high-stakes-action": 1,
      "tense-thriller": 0.9,
      "dark-visceral": 0.45,
      "epic-worldbuilding": 0.35,
    },
  },
  {
    id: "clever",
    label: "Clever & strategic",
    emoji: "🧠",
    hint: "Puzzles, schemes and big ideas",
    axes: {
      "clever-strategic": 1,
      "mind-bending-mystery": 0.8,
      "speculative-scifi": 0.4,
      "tense-thriller": 0.3,
    },
  },
  {
    id: "melancholy",
    label: "Beautiful & melancholic",
    emoji: "🌙",
    hint: "Poetic, bittersweet and atmospheric",
    axes: {
      "melancholic-poetic": 1,
      "artistic-experimental": 0.6,
      "slow-burn-character": 0.5,
      "folklore-fantasy": 0.3,
    },
  },
  {
    id: "weird",
    label: "Weird & unforgettable",
    emoji: "✨",
    hint: "Surreal, experimental and strange",
    axes: {
      "artistic-experimental": 1,
      "mind-bending-mystery": 0.7,
      "speculative-scifi": 0.6,
      "dark-visceral": 0.25,
    },
  },
  {
    id: "short",
    label: "Short & punchy",
    emoji: "⏱️",
    hint: "One-sitting films, essays and one-shots",
    axes: {
      "short-complete": 1,
      "humorous-playful": 0.4,
      "tense-thriller": 0.35,
    },
  },
] as const;
export type MoodLensId = (typeof MOOD_LENSES)[number]["id"];

const moodVectors = new Map<string, number[]>(
  MOOD_LENSES.map((lens) => {
    const values = VIBE_AXES.map((axis) => {
      const axes = lens.axes as Record<string, number>;
      return axes[axis] || 0;
    });
    return [lens.id, normalizeVector(values)];
  }),
);

export function moodScore(vector: number[], mood: string) {
  const target = moodVectors.get(mood);
  if (!target) return 0;
  return cosine(vector, target);
}

export function moodLabel(mood: string) {
  return MOOD_LENSES.find((lens) => lens.id === mood)?.label || "";
}

/** Signed local signal: favourites and 4-5 stars lift, 1-2 stars repel. */
export function entrySignal(entry: Entry, now = Date.now()) {
  const total = Math.max(1, entry.media.total || 1);
  const progressRatio = Math.max(0, Math.min(1, entry.progress / total));
  let signal = entry.favorite
    ? 5.5
    : entry.shelf === "Completed"
      ? 4.2
      : entry.shelf === "In progress" || entry.progress > 0
        ? 2.6
        : 0.85;
  if (entry.rating) signal += (entry.rating - 3) * 2.2;
  if (entry.rating && entry.rating <= 2) signal = Math.min(signal, -3.2);
  if (entry.shelf === "On hold" && progressRatio < 0.15)
    signal = entry.rating && entry.rating <= 2 ? signal : signal * 0.25;
  const opened = entry.lastOpenedAt
    ? Date.parse(entry.lastOpenedAt)
    : NaN;
  if (Number.isFinite(opened) && signal > 0) {
    const days = Math.max(0, (now - opened) / 86400000);
    signal += 0.85 * Math.exp(-days / 21);
  }
  return signal;
}

export function historySignal(item: HistoryItem, now = Date.now()) {
  let signal = 0.55;
  if (item.rating) signal += (item.rating - 3) * 1.8;
  if (item.rating && item.rating <= 2) signal = Math.min(signal, -2.2);
  if (item.shelf === "Completed") signal += 1.1;
  else if (item.shelf === "In progress" || (item.progress || 0) > 0)
    signal += 0.65;
  const stamp = Date.parse(item.lastOpenedAt);
  if (Number.isFinite(stamp)) {
    const days = Math.max(0, (now - stamp) / 86400000);
    signal *= 0.25 + 0.75 * Math.exp(-days / 21);
  }
  return signal;
}

export function mediaFromHistory(item: HistoryItem): Media {
  const m = item.media;
  return {
    id: m.id,
    title: m.title,
    kind: m.kind,
    creator: m.creator,
    cover: m.cover,
    year: m.year,
    score: m.score,
    description: m.description || "",
    tags: m.tags || [],
    source: m.source,
    total: m.total,
    unit: m.unit,
    sourceId: m.sourceId,
    mangaSource: m.mangaSource,
    addonId: m.addonId,
    textUrl: m.textUrl,
    localFile: m.localFile,
    fileType: m.fileType,
  };
}

export function qualityPrior(media: Media) {
  const score = Number.parseFloat(String(media.score || ""));
  const rated = Number.isFinite(score) ? Math.max(0, Math.min(10, score)) : 0;
  const scoreBoost =
    rated > 0 ? Math.max(-0.35, Math.min(1.15, (rated - 7) * 0.32)) : 0;
  return (
    scoreBoost +
    (media.cover ? 0.32 : 0) +
    ((media.description || "").length > 40 ? 0.24 : 0) +
    ((media.tags || []).length >= 2 ? 0.14 : 0)
  );
}
