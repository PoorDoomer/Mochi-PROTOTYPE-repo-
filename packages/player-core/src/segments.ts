/** Timeline segments (chapters, intros, recaps, outros) and next-episode pacing. */

export interface TimelineChapter {
  start: number;
  end: number;
  title: string;
}

export type SegmentKind = "intro" | "recap" | "outro" | "preview" | "chapter";

export interface PlaybackSegment {
  start: number;
  end: number;
  label: string;
  kind: SegmentKind;
}

export interface PlaybackTimeline {
  duration: number;
  chapters: TimelineChapter[];
  segments: PlaybackSegment[];
}

export type SkipKind = "intro" | "outro" | "recap" | "preview";

export function classifyChapter(title: string): SkipKind | "chapter" {
  const value = String(title || "").toLowerCase();
  if (/\b(recap|previously|previously on)\b/.test(value)) return "recap";
  if (/\b(intro|opening|op\b|opening theme|アバン)\b/.test(value)) return "intro";
  if (/\b(ending|outro|ed\b|credits?|ending theme|エンディング)\b/.test(value))
    return "outro";
  if (/\b(preview|next episode|next time|次回予告|予告)\b/.test(value))
    return "preview";
  return "chapter";
}

export function normalizeChapters(
  chapters: TimelineChapter[],
  duration = 0,
): TimelineChapter[] {
  return chapters
    .map((chapter) => ({
      start: Math.max(0, Number.isFinite(chapter.start) ? chapter.start : 0),
      end: Math.max(0, Number.isFinite(chapter.end) ? chapter.end : 0),
      title: String(chapter.title || "").trim().slice(0, 200),
    }))
    .filter((chapter) => chapter.end > chapter.start)
    .sort((a, b) => a.start - b.start)
    .map((chapter, index, list) => ({
      ...chapter,
      end: Math.max(chapter.end, chapter.start + 0.001),
      title: chapter.title || `Chapter ${index + 1}`,
    }))
    .filter((chapter) => !duration || chapter.start < duration)
    .map((chapter) => ({
      ...chapter,
      end: duration ? Math.min(chapter.end, duration) : chapter.end,
    }));
}

export function segmentsFromChapters(chapters: TimelineChapter[]): PlaybackSegment[] {
  const segments: PlaybackSegment[] = [];
  for (const chapter of normalizeChapters(chapters)) {
    const kind = classifyChapter(chapter.title);
    if (kind === "chapter") continue;
    segments.push({
      start: chapter.start,
      end: chapter.end,
      kind,
      label: kind === "intro" ? "Intro" : kind === "outro" ? "Outro" : kind === "recap" ? "Recap" : "Preview",
    });
  }
  return mergeSegments(segments);
}

function mergeSegments(segments: PlaybackSegment[]): PlaybackSegment[] {
  const sorted = segments
    .map((segment) => ({
      ...segment,
      start: Math.max(0, segment.start),
      end: Math.max(0, segment.end),
    }))
    .filter((segment) => segment.end > segment.start)
    .sort((a, b) => a.start - b.start);
  return sorted.reduce<PlaybackSegment[]>((list, segment) => {
    const previous = list[list.length - 1];
    if (
      previous &&
      previous.kind === segment.kind &&
      previous.end >= segment.start - 0.25
    ) {
      previous.end = Math.max(previous.end, segment.end);
    } else list.push({ ...segment });
    return list;
  }, []);
}

/** Normalize AniSkip `/skip/{mal}/{ep}` API JSON. */
export function parseAniSkip(payload: unknown): PlaybackSegment[] {
  const data = (payload || {}) as {
    found?: boolean;
    results?: {
      interval?: { startTime?: number; endTime?: number };
      skipType?: string;
      skipId?: string;
    }[];
  };
  if (!Array.isArray(data.results)) return [];
  const segments: PlaybackSegment[] = [];
  for (const result of data.results) {
    const start = Number(result.interval?.startTime);
    const end = Number(result.interval?.endTime);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const type = String(result.skipType || "").toLowerCase();
    const kind: SegmentKind = type.includes("op")
      ? "intro"
      : type.includes("ed")
        ? "outro"
        : type.includes("recap")
          ? "recap"
          : "chapter";
    if (kind === "chapter") continue;
    segments.push({
      start: Math.max(0, start),
      end,
      kind,
      label: kind === "intro" ? "Skip Intro" : kind === "outro" ? "Skip Outro" : "Skip Recap",
    });
  }
  return mergeSegments(segments);
}

/** Normalize IntroDB / chapter-like JSON payloads. */
export function parseIntroSegments(payload: unknown): PlaybackSegment[] {
  const data = payload as {
    intro?: { start?: number; end?: number };
    recap?: { start?: number; end?: number };
    outro?: { start?: number; end?: number };
    credits?: { start?: number; end?: number };
    segments?: { type?: string; start?: number; end?: number; label?: string }[];
  } | null;
  if (!data || typeof data !== "object") return [];
  const segments: PlaybackSegment[] = [];
  const push = (
    kind: SegmentKind,
    value: { start?: number; end?: number; label?: string } | undefined,
    fallback: string,
  ) => {
    if (!value) return;
    const start = Number(value.start);
    const end = Number(value.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
    segments.push({
      start: Math.max(0, start),
      end,
      kind,
      label: value.label || fallback,
    });
  };
  push("intro", data.intro, "Skip Intro");
  push("recap", data.recap, "Skip Recap");
  push("outro", data.outro || data.credits, "Skip Outro");
  if (Array.isArray(data.segments))
    for (const segment of data.segments) {
      const type = String(segment?.type || "").toLowerCase();
      const kind: SegmentKind = type.includes("intro")
        ? "intro"
        : type.includes("recap")
          ? "recap"
          : type.includes("outro") || type.includes("credit")
            ? "outro"
            : type.includes("preview")
              ? "preview"
              : "chapter";
      if (kind === "chapter") continue;
      push(kind, segment, kind === "intro" ? "Skip Intro" : "Skip");
    }
  return mergeSegments(segments);
}

export function buildTimeline(
  chapters: TimelineChapter[] = [],
  extraSegments: PlaybackSegment[] = [],
  duration = 0,
): PlaybackTimeline {
  const normalizedChapters = normalizeChapters(chapters, duration);
  const segments = mergeSegments([
    ...segmentsFromChapters(normalizedChapters),
    ...extraSegments,
  ]).filter((segment) => !duration || segment.start < duration);
  return {
    duration: Math.max(0, duration),
    chapters: normalizedChapters,
    segments,
  };
}

export function activeSegment(
  timeline: PlaybackTimeline | null | undefined,
  time: number,
): PlaybackSegment | null {
  if (!timeline) return null;
  return (
    timeline.segments.find(
      (segment) => time >= segment.start && time < segment.end,
    ) || null
  );
}

/** Return the segment the player should offer to skip at this timestamp. */
export function skipSegmentAt(
  timeline: PlaybackTimeline | null | undefined,
  time: number,
): PlaybackSegment | null {
  const segment = activeSegment(timeline, time);
  if (!segment || segment.kind === "chapter" || segment.kind === "preview")
    return null;
  return segment;
}

export function chapterAt(
  timeline: PlaybackTimeline | null | undefined,
  time: number,
): TimelineChapter | null {
  if (!timeline) return null;
  return (
    timeline.chapters.find(
      (chapter) => time >= chapter.start && time < chapter.end,
    ) || null
  );
}

/**
 * When should the floating Up Next card appear? Either inside an outro segment
 * or during the final `leadSeconds` of the episode.
 */
export function shouldOfferNextEpisode(
  position: number,
  duration: number,
  timeline?: PlaybackTimeline | null,
  leadSeconds = 30,
): boolean {
  if (!Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0)
    return false;
  if (
    timeline?.segments.some(
      (segment) =>
        segment.kind === "outro" &&
        position >= segment.start &&
        position < segment.end,
    )
  )
    return true;
  return position >= Math.max(0, duration - leadSeconds);
}

export function segmentsToMarkers(timeline: PlaybackTimeline) {
  return timeline.segments.map((segment) => ({
    kind: segment.kind,
    label: segment.label,
    startRatio: timeline.duration ? segment.start / timeline.duration : 0,
    endRatio: timeline.duration ? segment.end / timeline.duration : 0,
  }));
}
