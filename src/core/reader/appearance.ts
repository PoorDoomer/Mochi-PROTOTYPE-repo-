/** Theme-synced system bar colors for native immersion. */

export type ReaderBarSurface = "ink" | "paper" | "theater";

export interface ReaderBarAppearance {
  /** True for light backgrounds (dark status/navigation icons). */
  lightBars: boolean;
  backgroundColor: string;
}

/**
 * Keep native system bars in step with the visible reader surface and app
 * theme so midnight never shows a light strip and paper never shows dark icons
 * on a dark bar. Manga's explicit paper surface stays light even at midnight;
 * book readers follow the app theme.
 */
export function readerBarAppearance(input: {
  surface: ReaderBarSurface;
  theme?: string;
  /** True when a reader explicitly chose a light paper surface (manga). */
  explicitPaper?: boolean;
}): ReaderBarAppearance {
  if (input.surface === "theater")
    return { lightBars: false, backgroundColor: "#0f0e13" };
  if (input.surface === "ink")
    return { lightBars: false, backgroundColor: "#0f0e13" };
  if (input.theme === "midnight" && !input.explicitPaper)
    return { lightBars: false, backgroundColor: "#1c1824" };
  return { lightBars: true, backgroundColor: "#f2ede5" };
}

/** Root surface attribute written on <html> for the active reader route. */
export function readerRootSurface(input: {
  isVideo: boolean;
  mangaBackground?: "ink" | "paper" | null;
}): "theater" | "ink" | "paper" {
  if (input.isVideo) return "theater";
  if (input.mangaBackground === "ink") return "ink";
  if (input.mangaBackground === "paper") return "paper";
  return "paper";
}
