/**
 * Minimal EPUB Canonical Fragment Identifier (CFI) bridge.
 *
 * Mochi persists durable text-context anchors locally; this canonical path is
 * attached alongside them so highlights/positions can also be exchanged with
 * CFI-aware EPUB tools.
 */
export interface EpubCfi {
  spineIndex: number;
  charOffset: number;
  cfi: string;
}

export function buildEpubCfi(input: {
  spineIndex: number;
  charOffset?: number;
}): string {
  const spine = Math.max(0, Math.floor(input.spineIndex));
  const offset = Math.max(0, Math.floor(input.charOffset ?? 0));
  return `epubcfi(/6/${(spine + 1) * 2}!/4/2/${offset * 2})`;
}

export function parseEpubCfi(cfi: string): EpubCfi | null {
  if (typeof cfi !== "string" || !cfi.startsWith("epubcfi(") || !cfi.endsWith(")"))
    return null;
  const body = cfi.slice("epubcfi(".length, -1);
  const match = /^\/6\/(\d+)!\/(?:\d+\/)+(\d+)$/.exec(body);
  if (!match) return null;
  const spineStep = Number(match[1]);
  const charStep = Number(match[2]);
  if (!Number.isFinite(spineStep) || !Number.isFinite(charStep)) return null;
  if (spineStep < 2 || spineStep % 2 !== 0 || charStep < 0) return null;
  return {
    spineIndex: spineStep / 2 - 1,
    charOffset: Math.floor(charStep / 2),
    cfi,
  };
}

export function normalizeEpubCfi(cfi: string): string | null {
  const parsed = parseEpubCfi(cfi);
  return parsed
    ? buildEpubCfi({
        spineIndex: parsed.spineIndex,
        charOffset: parsed.charOffset,
      })
    : null;
}
