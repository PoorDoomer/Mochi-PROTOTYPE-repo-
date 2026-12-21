/** Academic PDF reference detection for Sioyek-style live citation portals. */

export type PdfReferenceKind = "citation" | "figure" | "table" | "equation";

export interface PdfReference {
  kind: PdfReferenceKind;
  label: string;
  key: string;
  pattern: RegExp;
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Extract unique citation/figure/table/equation references from page text. */
export function extractPdfReferences(text: string): PdfReference[] {
  if (!text) return [];
  const found = new Map<string, PdfReference>();
  const add = (
    kind: PdfReferenceKind,
    label: string,
    pattern: RegExp,
    identity = label,
  ) => {
    const key =
      kind + ":" + identity.toLowerCase().replace(/\s+/g, " ").trim();
    if (!label.trim() || found.has(key)) return;
    found.set(key, { kind, label: label.trim(), key, pattern });
  };
  for (const match of text.matchAll(/\[(\d{1,4})\]/g)) {
    const n = match[1];
    add(
      "citation",
      "[" + n + "]",
      new RegExp("\\[" + escapeRegex(n) + "\\]"),
    );
  }
  for (const match of text.matchAll(
    /\b(Fig(?:ure)?\.?)\s*(\d+[a-z]?)\b/gi,
  )) {
    const label = match[0].replace(/\s+/g, " ").trim();
    const number = match[2];
    add(
      "figure",
      label,
      new RegExp("\\bFig(?:ure)?\\.?\\s*" + escapeRegex(number) + "\\b", "i"),
      number,
    );
  }
  for (const match of text.matchAll(/\b(Table|Tab\.)\s*(\d+[a-z]?)\b/gi)) {
    const label = match[0].replace(/\s+/g, " ").trim();
    add(
      "table",
      label,
      new RegExp("\\b(?:Table|Tab\\.?)\\s*" + escapeRegex(match[2]) + "\\b", "i"),
      match[2],
    );
  }
  for (const match of text.matchAll(/\b(Eq(?:uation)?\.?)\s*\((\d+)\)/gi)) {
    add(
      "equation",
      match[0].replace(/\s+/g, " ").trim(),
      new RegExp("\\(\\s*" + escapeRegex(match[2]) + "\\s*\\)"),
      match[2],
    );
  }
  return [...found.values()];
}

export interface PdfReferenceLocation {
  page: number;
  index: number;
}

/**
 * Locate a reference target across pages. Figure/table labels usually have a
 * caption definition page; citations prefer a page where the number appears in
 * a reference list rather than the citing bracket occurrence.
 */
export function findPdfReferenceTarget(
  pages: string[],
  reference: PdfReference,
  options: { excludePage?: number } = {},
): PdfReferenceLocation | null {
  const preferred: PdfReferenceLocation[] = [];
  const fallback: PdfReferenceLocation[] = [];
  const definitionPattern =
    reference.kind === "citation"
      ? new RegExp(
          "(?:^|\\n)\\s*\\[" + escapeRegex(reference.label.slice(1, -1)) + "\\]\\s+\\S",
        )
      : reference.kind === "equation"
        ? new RegExp("(?:^|\\n)\\s*\\(\\s*" + escapeRegex(reference.label.replace(/\D/g, "")) + "\\s*\\)\\s*$")
        : new RegExp(
            "^\\s*" + reference.pattern.source,
            reference.pattern.flags.includes("i") ? "im" : "m",
          );
  pages.forEach((text, page) => {
    if (!text) return;
    const def = definitionPattern.exec(text);
    if (def) preferred.push({ page, index: def.index });
    const hit = reference.pattern.exec(text);
    if (hit) fallback.push({ page, index: hit.index });
  });
  const filter = (list: PdfReferenceLocation[]) =>
    list.filter((item) => item.page !== options.excludePage);
  const preferredFiltered = filter(preferred);
  if (preferredFiltered.length) return preferredFiltered[0];
  const fallbackFiltered = filter(fallback);
  if (fallbackFiltered.length) return fallbackFiltered[0];
  return fallback[0] || preferred[0] || null;
}
