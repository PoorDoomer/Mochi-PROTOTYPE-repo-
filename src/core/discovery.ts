import type { Entry, Media } from "./types";
import type { HistoryItem } from "./history";
import {
  discussionWork,
  normalizedTitle,
} from "../../shared/media-identity.ts";
import {
  VIBE_AXES,
  cosine,
  entrySignal,
  historySignal,
  mediaFromHistory,
  moodLabel,
  moodScore,
  qualityPrior,
  vibeVector,
} from "./taste-engine.ts";

export const inApp = (m: Media) =>
  !!(
    m.localFile ||
    m.textUrl ||
    (m.mangaSource && m.sourceId) ||
    m.addonId === "org.mochi.open-cinema"
  );
const topics = (m: Media) =>
  [
    ...new Set(
      m.tags
        .filter(
          (t) =>
            typeof t === "string" &&
            t.length <= 72 &&
            !/^(read in mochi|books|open film|public domain in the usa)$/i.test(
              t,
            ),
        )
        .map((t) => t.toLowerCase()),
    ),
  ].slice(0, 10);
const author = (m: Media) =>
  m.creator &&
  m.creator !== m.source &&
  !/^(manga source|mangadex community|unknown author)$/i.test(m.creator)
    ? normalizedTitle(m.creator)
    : "";
function variation(id: string, seed: string) {
  let v = 2166136261;
  for (const c of seed + ":" + id) v = Math.imul(v ^ c.charCodeAt(0), 16777619);
  return (v >>> 0) / 4294967296;
}
function normalize(values: number[]) {
  let norm = 0;
  for (const value of values) norm += value * value;
  norm = Math.sqrt(norm);
  return {
    values: norm > 1e-9 ? values.map((v) => v / norm) : values.map(() => 0),
    norm,
  };
}
export type PickReason = { media: Media; reason: string };
export interface RecommendationOptions {
  /** Device-local visit history for recency and negative ratings. */
  history?: HistoryItem[];
  /** One of MOOD_LENSES ids; empty means no mood filter. */
  mood?: string;
  /** Works dismissed with "Not for me". */
  rejected?: string[];
  /** Seed for "More like this". */
  seedMedia?: Media | null;
  now?: number;
}
interface Candidate {
  key: string;
  media: Media;
  reason: string;
  score: number;
  vec: number[];
  tagAffinity: number;
  creatorAffinity: number;
  kindAffinity: number;
  vibeAffinity: number;
  seedSimilarity: number;
  quality: number;
  baseReason: string;
}

// Scores are local to one shelf. No upstream receives history or favorites.
// Deterministic and input-order independent: catalogs can append progressively
// without moving already published rows.
export function recommendations(
  pool: Media[],
  library: Entry[],
  seed: string,
  query = "",
  options: RecommendationOptions = {},
): PickReason[] {
  const now = options.now ?? Date.now();
  const term = normalizedTitle(query);
  const rejected = new Set(options.rejected || []);
  const seen = new Set<string>();
  const tagWeights = new Map<string, number>();
  const creatorWeights = new Map<string, number>();
  const kindWeights = new Map<string, number>();
  const pref = new Array(VIBE_AXES.length).fill(0) as number[];
  const negPref = new Array(VIBE_AXES.length).fill(0) as number[];
  const liked: { key: string; title: string; vec: number[]; weight: number }[] =
    [];
  const add = (map: Map<string, number>, key: string, n: number) =>
    map.set(key, (map.get(key) || 0) + n);
  const applySignal = (m: Media, signal: number, key: string) => {
    if (!Number.isFinite(signal) || Math.abs(signal) < 0.01) return;
    add(kindWeights, m.kind, signal);
    const a = author(m);
    if (a) add(creatorWeights, a, signal);
    for (const t of topics(m)) add(tagWeights, t, signal);
    const vec = vibeVector(m);
    if (signal > 0) {
      for (let i = 0; i < pref.length; i++) pref[i] += vec[i] * signal;
      if (signal >= 0.8)
        liked.push({ key, title: m.title, vec, weight: signal });
    } else {
      for (let i = 0; i < negPref.length; i++)
        negPref[i] += vec[i] * -signal;
    }
  };
  for (const entry of library) {
    const m = entry.media;
    const key = discussionWork(m);
    seen.add(key);
    const signal = entrySignal(entry, now);
    applySignal(m, signal, key);
  }
  const libIds = new Set(library.map((e) => e.media.id));
  for (const item of options.history || []) {
    if (libIds.has(item.mediaId)) continue;
    const m = mediaFromHistory(item);
    const key = discussionWork(m);
    seen.add(key);
    applySignal(m, historySignal(item, now), key);
  }
  const prefNorm = normalize(pref).values;
  const negNorm = normalize(negPref).values;
  const hasProfile = prefNorm.some((v) => v !== 0);
  const hasNegative = negNorm.some((v) => v !== 0);
  const seedVec = options.seedMedia ? vibeVector(options.seedMedia) : null;
  const seedKey = options.seedMedia ? discussionWork(options.seedMedia) : "";
  liked.sort((a, b) => b.weight - a.weight);

  const documentFrequency = new Map<string, number>();
  for (const m of pool) {
    if (!m?.id || !m.title) continue;
    for (const t of new Set(topics(m)))
      documentFrequency.set(t, (documentFrequency.get(t) || 0) + 1);
  }
  const idf = (tag: string) =>
    Math.min(
      3.2,
      1 +
        Math.log(
          (pool.length + 1) / ((documentFrequency.get(tag) || 0) + 1),
        ),
    );

  const ranked = new Map<string, Candidate>();
  for (const m of pool) {
    if (!m?.id || !m.title) continue;
    const key = discussionWork(m);
    if (!term && rejected.has(key)) continue;
    if (!term && seedKey && key === seedKey) continue;
    const vec = vibeVector(m);
    const names = [m.title, ...(m.alternateTitles || [])].map(normalizedTitle);
    const exact = term && names.includes(term);
    const relevance = !term
      ? 0
      : exact
        ? 100
        : names.some((t) => t.startsWith(term))
          ? 50
          : names.some((t) => t.includes(term))
            ? 30
            : 0;
    let positiveTags = 0;
    let negativeTags = 0;
    let topTag = "";
    let topTagWeight = 0;
    for (const t of topics(m)) {
      const weight = tagWeights.get(t) || 0;
      if (weight > 0) {
        const contribution = weight * idf(t);
        positiveTags += contribution;
        if (contribution > topTagWeight) {
          topTagWeight = contribution;
          topTag = t;
        }
      } else if (weight < 0) {
        negativeTags += -weight * idf(t);
      }
    }
    const tagAffinity = Math.tanh(positiveTags / 2.4);
    const negTagAffinity = Math.tanh(negativeTags / 2.4);
    const creatorWeight = creatorWeights.get(author(m)) || 0;
    const creatorAffinity = Math.tanh(creatorWeight / 3.6);
    const kindWeight = kindWeights.get(m.kind) || 0;
    const kindAffinity = Math.tanh(kindWeight / 4);
    const vibeAffinity = hasProfile ? cosine(vec, prefNorm) : 0;
    const negVibe = hasNegative ? cosine(vec, negNorm) : 0;
    const seedSimilarity = seedVec ? cosine(vec, seedVec) : 0;
    const mood = options.mood || "";
    const moodVal = mood ? moodScore(vec, mood) : 0;
    let nearestLiked: { title: string; similarity: number; weight: number } | null =
      null;
    for (const item of liked.slice(0, 40)) {
      if (item.key === key) continue;
      const similarity = cosine(vec, item.vec);
      if (
        !nearestLiked ||
        similarity * item.weight >
          nearestLiked.similarity * nearestLiked.weight
      )
        nearestLiked = {
          title: item.title,
          similarity,
          weight: item.weight,
        };
    }
    const quality = qualityPrior(m);
    const score =
      relevance +
      4.2 * tagAffinity -
      3.0 * negTagAffinity +
      2.4 * creatorAffinity +
      1.5 * kindAffinity +
      3.2 * vibeAffinity -
      3.4 * negVibe +
      quality * 1.45 +
      4.0 * moodVal +
      4.6 * seedSimilarity +
      Number(inApp(m)) * 1.35 +
      Number(!!m.cover) * 0.25 +
      variation(key, seed) * 0.95 -
      (seen.has(key) && !term ? 12 : 0);
    let reason = exact
      ? "Exact match"
      : options.seedMedia && seedSimilarity > 0.24
        ? "More like " + options.seedMedia.title
        : mood && moodVal > 0.16
          ? "Mood · " + moodLabel(mood)
          : creatorAffinity > 0.16 && creatorWeight > 0
            ? "More from " + m.creator
            : topTag && tagAffinity > 0.12
              ? "You like " + topTag
              : vibeAffinity > 0.34 &&
                  nearestLiked &&
                  nearestLiked.similarity > 0.42
                ? "For fans of " + nearestLiked.title
                : Number(mediaScore(m)) >= 8.4
                  ? "Critically loved · " + m.score
                  : m.addonId === "org.mochi.open-cinema"
                    ? "Open film"
                    : m.mangaSource === "mochi" ||
                        m.textUrl?.startsWith("/assets/")
                      ? "Included in Mochi"
                      : kindAffinity > 0.12
                        ? "From a favorite format"
                        : "Discover something new";
    const candidate: Candidate = {
      key,
      media: m,
      reason,
      baseReason: reason,
      score,
      vec,
      tagAffinity,
      creatorAffinity,
      kindAffinity,
      vibeAffinity,
      seedSimilarity,
      quality,
    };
    const previous = ranked.get(key);
    if (!previous || score > previous.score) ranked.set(key, candidate);
  }
  const sorted = [...ranked.values()].sort(
    (a, b) => b.score - a.score || a.key.localeCompare(b.key),
  );
  if (term) return sorted.map(({ media, reason }) => ({ media, reason }));

  // MMR reranking keeps recommendations fresh: relevance minus similarity to
  // already-picked rows, plus 70/20/10 core / cross-format / wildcard lanes.
  const picked: Candidate[] = [];
  const working = sorted.slice(0, 240);
  const rest = sorted.slice(240);
  let lastKind = "";
  let sameKindRun = 0;
  let lastCreator = "";
  while (working.length) {
    const slot = picked.length;
    let lane: "core" | "bridge" | "wildcard" = "core";
    if (working.length >= 4 && slot >= 4) {
      if (slot % 10 === 4 || slot % 10 === 5) lane = "bridge";
      else if (slot % 10 === 9) lane = "wildcard";
    }
    let pool = working;
    if (lane === "bridge") {
      const bridged = working.filter(
        (candidate) =>
          candidate.media.kind !== lastKind &&
          (seedVec
            ? candidate.seedSimilarity > 0.08
            : hasProfile
              ? candidate.vibeAffinity > 0.1
              : true),
      );
      if (bridged.length) pool = bridged;
      else lane = "core";
    }
    if (lane === "wildcard") {
      const strong = working.filter((candidate) => candidate.score > 0);
      if (strong.length > 2) pool = strong;
    }
    let bestIndex = 0;
    let bestValue = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const candidate = pool[i];
      let maxSimilarity = 0;
      for (const chosen of picked.slice(-24))
        maxSimilarity = Math.max(
          maxSimilarity,
          cosine(candidate.vec, chosen.vec),
        );
      let value: number;
      if (lane === "wildcard") {
        value =
          candidate.score * 0.55 -
          maxSimilarity * 3.2 +
          (candidate.quality || 0) * 0.35;
      } else {
        value = candidate.score - maxSimilarity * 1.75;
        if (sameKindRun >= 2 && candidate.media.kind === lastKind)
          value -= 0.45;
        if (lastKind && candidate.media.kind !== lastKind) value += 0.16;
        if (author(candidate.media) && author(candidate.media) === lastCreator)
          value -= 0.3;
      }
      if (value > bestValue) {
        bestValue = value;
        bestIndex = i;
      }
    }
    const selected = working.splice(working.indexOf(pool[bestIndex]), 1)[0];
    const reason =
      lane === "bridge"
        ? "Cross-format pick · " + selected.baseReason
        : lane === "wildcard"
          ? "Wildcard gem · " + selected.baseReason
          : selected.reason;
    picked.push({ ...selected, reason });
    if (selected.media.kind === lastKind) sameKindRun++;
    else {
      lastKind = selected.media.kind;
      sameKindRun = 1;
    }
    lastCreator = author(selected.media);
  }
  return [...picked, ...rest].map(({ media, reason }) => ({ media, reason }));
}

function mediaScore(media: Media) {
  const score = Number.parseFloat(String(media.score || ""));
  return Number.isFinite(score) ? score : 0;
}

// Stable prefix for progressive results. Keep current metadata and remove
// withdrawn picks, then append unseen works in their new ranking order.
export function appendRecommendations(
  previous: PickReason[],
  ranked: PickReason[],
) {
  const waiting = new Map(
    ranked.map((pick) => [discussionWork(pick.media), pick]),
  );
  const result: PickReason[] = [];
  for (const { media } of previous) {
    const key = discussionWork(media);
    const current = waiting.get(key);
    if (current) {
      result.push(current);
      waiting.delete(key);
    }
  }
  return result.concat([...waiting.values()]);
}
