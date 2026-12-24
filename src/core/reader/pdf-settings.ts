import type { PdfFitMode } from "../reader-formats";

export interface PdfReaderSettings {
  fit: PdfFitMode;
  layout: "single" | "continuous";
  zoom: number;
  autoCrop: boolean;
  night: boolean;
}

export const PDF_SETTINGS_KEY = "mochi.pdf.settings";

export function normalizePdfSettings(raw: unknown): PdfReaderSettings {
  const defaults: PdfReaderSettings = {
    fit: "page",
    layout: "single",
    zoom: 1,
    autoCrop: false,
    night: false,
  };
  if (!raw || typeof raw !== "object") return defaults;
  const data = raw as Record<string, unknown>;
  const fit = ["page", "width", "actual", "custom"].includes(
    String(data.fit),
  )
    ? (data.fit as PdfFitMode)
    : defaults.fit;
  const zoom = Number(data.zoom);
  return {
    fit,
    layout: data.layout === "continuous" ? "continuous" : "single",
    zoom:
      Number.isFinite(zoom) && zoom >= 0.25 && zoom <= 5 ? zoom : 1,
    autoCrop: data.autoCrop === true,
    night: data.night === true,
  };
}

type StorageLike = Pick<Storage, "getItem"> &
  Partial<Pick<Storage, "setItem">>;

export function loadPdfSettingsFrom(
  storage?: StorageLike | null,
): PdfReaderSettings {
  const target =
    storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  if (!target) return normalizePdfSettings(null);
  try {
    return normalizePdfSettings(JSON.parse(target.getItem(PDF_SETTINGS_KEY) || "null"));
  } catch {
    return normalizePdfSettings(null);
  }
}

export function savePdfSettingsTo(
  settings: PdfReaderSettings,
  storage?: StorageLike | null,
) {
  const target =
    storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  try {
    target?.setItem?.(PDF_SETTINGS_KEY, JSON.stringify(normalizePdfSettings(settings)));
  } catch {}
  return normalizePdfSettings(settings);
}
