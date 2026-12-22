export interface SubtitleStyle {
  /** Font scale multiplier (1 = 22px desktop base). */
  size: number;
  color: string;
  outline: string;
  background: string;
  /** Distance from the bottom edge of the video stage, in percent. */
  position: number;
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  size: 1,
  color: "#ffffff",
  outline: "0 2px 6px rgba(0,0,0,.95), 0 1px 2px rgba(0,0,0,.9)",
  background: "rgba(8, 6, 12, 0)",
  position: 6,
};

export const SUBTITLE_COLORS: { label: string; value: string }[] = [
  { label: "White", value: "#ffffff" },
  { label: "Warm", value: "#ffe8a3" },
  { label: "Yellow", value: "#ffe066" },
  { label: "Cyan", value: "#8ee8ff" },
  { label: "Mint", value: "#9ff5c0" },
];

const STORAGE_KEY = "mochi.player.subtitleStyle";

export function normalizeSubtitleStyle(value: unknown): SubtitleStyle {
  const source = (value && typeof value === "object" ? value : {}) as Partial<SubtitleStyle>;
  const size = Number(source.size);
  const position = Number(source.position);
  return {
    size: Number.isFinite(size) ? Math.max(0.65, Math.min(2.2, size)) : DEFAULT_SUBTITLE_STYLE.size,
    color:
      typeof source.color === "string" && /^#[0-9a-f]{6}$/i.test(source.color)
        ? source.color
        : DEFAULT_SUBTITLE_STYLE.color,
    outline:
      typeof source.outline === "string" && source.outline.length <= 160
        ? source.outline
        : DEFAULT_SUBTITLE_STYLE.outline,
    background:
      typeof source.background === "string" && source.background.length <= 80
        ? source.background
        : DEFAULT_SUBTITLE_STYLE.background,
    position: Number.isFinite(position)
      ? Math.max(0, Math.min(40, position))
      : DEFAULT_SUBTITLE_STYLE.position,
  };
}

export function loadSubtitleStyle(): SubtitleStyle {
  try {
    if (typeof localStorage === "undefined") return DEFAULT_SUBTITLE_STYLE;
    return normalizeSubtitleStyle(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"));
  } catch {
    return DEFAULT_SUBTITLE_STYLE;
  }
}

export function saveSubtitleStyle(style: SubtitleStyle) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeSubtitleStyle(style)));
  } catch {}
}
