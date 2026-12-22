/**
 * Canonical plain-text projection for EPUB chapters.
 *
 * The search/anchor/TTS index and the live iframe DOM must agree on text
 * offsets. `chapterText` projects sanitized chapter HTML with the same
 * block-boundary whitespace rules as `buildDomTextMap`, and the DOM map keeps
 * every normalized character tied to its text node so highlights and TTS
 * boundaries can be converted back to exact DOM ranges (including selections
 * that cross paragraphs).
 */
const BLOCK_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "br",
  "caption",
  "dd",
  "details",
  "dialog",
  "div",
  "dl",
  "dt",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "summary",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "ul",
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  copy: "\u00a9",
  ellipsis: "\u2026",
  hellip: "\u2026",
  ldquo: "\u201c",
  lsquo: "\u2018",
  mdash: "\u2014",
  nbsp: " ",
  ndash: "\u2013",
  quot: '"',
  rdquo: "\u201d",
  reg: "\u00ae",
  rsquo: "\u2019",
  trade: "\u2122",
  lt: "<",
  gt: ">",
};

export function normalizeReadingText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function decodeEntities(value: string): string {
  return value.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi,
    (match, entity: string) => {
      if (entity[0] === "#") {
        const hex = entity[1]?.toLowerCase() === "x";
        const code = Number.parseInt(
          hex ? entity.slice(2) : entity.slice(1),
          hex ? 16 : 10,
        );
        if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
          try {
            return String.fromCodePoint(code);
          } catch {}
        }
        return match;
      }
      return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
    },
  );
}

/** Plain chapter text used by search, anchors and read-aloud. */
export function chapterText(html: string): string {
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(
      /<\/?([a-z][a-z0-9:-]*)\b[^>]*>/gi,
      (_match, tag: string) => (BLOCK_TAGS.has(tag.toLowerCase()) ? " " : ""),
    );
  return normalizeReadingText(decodeEntities(stripped));
}

export interface DomTextSource {
  node: Text;
  offset: number;
}

export interface DomTextSegment {
  node: Text;
  rawStart: number;
  rawEnd: number;
  textStart: number;
  textEnd: number;
}

export interface DomTextMap {
  text: string;
  /** For each normalized character: its DOM text node and raw offset. */
  sources: (DomTextSource | null)[];
  segments: DomTextSegment[];
}

export interface DomNodeRange {
  node: Text;
  start: number;
  end: number;
}

export interface TextMatch {
  start: number;
  end: number;
}

function nodeTag(node: Node): string {
  return node.nodeType === 1
    ? ((node as Element).localName || "").toLowerCase()
    : "";
}

function ignoredTag(tag: string) {
  return tag === "script" || tag === "style" || tag === "template";
}

/** Build the normalized text projection and DOM source index for a root node. */
export function buildDomTextMap(root: Node): DomTextMap {
  let text = "";
  const sources: (DomTextSource | null)[] = [];
  const addSpace = (source: DomTextSource | null = null) => {
    if (!text || text.endsWith(" ")) return;
    text += " ";
    sources.push(source);
  };
  const addText = (node: Text) => {
    const value = node.data ?? node.nodeValue ?? "";
    for (let index = 0; index < value.length; index++) {
      const character = value[index];
      if (/\s/.test(character)) {
        addSpace({ node, offset: index });
      } else {
        text += character;
        sources.push({ node, offset: index });
      }
    }
  };
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      addText(node as Text);
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11)
      return;
    const tag = nodeTag(node);
    if (ignoredTag(tag)) return;
    if (tag === "br") {
      addSpace(null);
      return;
    }
    const block = BLOCK_TAGS.has(tag);
    if (block) addSpace(null);
    for (const child of Array.from(node.childNodes)) walk(child);
    if (block) addSpace(null);
  };
  walk(root);
  if (text.endsWith(" ")) {
    text = text.slice(0, -1);
    sources.pop();
  }
  const segments: DomTextSegment[] = [];
  let index = 0;
  while (index < sources.length) {
    const source = sources[index];
    if (!source) {
      index++;
      continue;
    }
    const startIndex = index;
    const node = source.node;
    let rawStart = source.offset;
    let rawEnd = source.offset + 1;
    index++;
    while (index < sources.length) {
      const next = sources[index];
      if (!next || next.node !== node) break;
      rawStart = Math.min(rawStart, next.offset);
      rawEnd = Math.max(rawEnd, next.offset + 1);
      index++;
    }
    segments.push({
      node,
      rawStart,
      rawEnd,
      textStart: startIndex,
      textEnd: index,
    });
  }
  return { text, sources, segments };
}

/** Convert a plain text interval to non-overlapping per-text-node ranges. */
export function plainRangeToNodeRanges(
  map: DomTextMap,
  start: number,
  end: number,
): DomNodeRange[] {
  const from = Math.max(0, Math.min(map.text.length, Math.floor(start)));
  const to = Math.max(from, Math.min(map.text.length, Math.ceil(end)));
  if (to <= from) return [];
  const ranges: DomNodeRange[] = [];
  for (const segment of map.segments) {
    if (segment.textEnd <= from) continue;
    if (segment.textStart >= to) break;
    const overlapStart = Math.max(from, segment.textStart);
    const overlapEnd = Math.min(to, segment.textEnd);
    if (overlapEnd <= overlapStart) continue;
    let rawStart = Number.POSITIVE_INFINITY;
    let rawEnd = -1;
    for (let index = overlapStart; index < overlapEnd; index++) {
      const source = map.sources[index];
      if (!source || source.node !== segment.node) continue;
      if (source.offset < rawStart) rawStart = source.offset;
      if (source.offset + 1 > rawEnd) rawEnd = source.offset + 1;
    }
    if (rawEnd > rawStart)
      ranges.push({ node: segment.node, start: rawStart, end: rawEnd });
  }
  return ranges;
}

interface NormalizedTextMap {
  text: string;
  /** Normalized index -> original string index. */
  map: number[];
}

function normalizedTextMap(value: string): NormalizedTextMap {
  let text = "";
  const map: number[] = [];
  let pendingSpace = -1;
  for (let index = 0; index < value.length; index++) {
    const character = value[index];
    if (/\s/.test(character)) {
      if (text) pendingSpace = index;
      continue;
    }
    if (pendingSpace >= 0) {
      text += " ";
      map.push(pendingSpace);
      pendingSpace = -1;
    }
    const lower = character.toLowerCase();
    for (let part = 0; part < lower.length; part++) {
      text += lower[part];
      map.push(index);
    }
  }
  return { text, map };
}

function allQuoteMatches(text: string, quote: string) {
  const haystack = normalizedTextMap(text);
  const needle = normalizedTextMap(quote).text;
  const matches: TextMatch[] = [];
  if (!needle || !haystack.text) return matches;
  let from = 0;
  while (true) {
    const at = haystack.text.indexOf(needle, from);
    if (at < 0) break;
    const start = haystack.map[at];
    const end = haystack.map[at + needle.length - 1] + 1;
    if (Number.isFinite(start) && Number.isFinite(end) && end > start)
      matches.push({ start, end });
    from = at + Math.max(1, needle.length);
  }
  return matches;
}

/**
 * Find a quote in chapter text. A saved text offset disambiguates repeated
 * quotes; matching ignores case and whitespace differences, and falls back to
 * the occurrence nearest the saved offset.
 */
export function findQuoteMatch(
  text: string,
  quote: string,
  preferredOffset?: number,
): TextMatch | null {
  const matches = allQuoteMatches(text, quote);
  if (!matches.length) return null;
  if (preferredOffset !== undefined && Number.isFinite(preferredOffset)) {
    const target = Math.max(0, Math.floor(preferredOffset));
    let best = matches[0];
    let bestDistance = Math.abs(best.start - target);
    for (const match of matches) {
      const distance = Math.abs(match.start - target);
      if (distance < bestDistance) {
        best = match;
        bestDistance = distance;
      }
    }
    return best;
  }
  return matches[0];
}

export function findNthQuoteMatch(
  text: string,
  quote: string,
  ordinal: number,
): TextMatch | null {
  const matches = allQuoteMatches(text, quote);
  if (!matches.length) return null;
  const index = Math.max(0, Math.min(matches.length - 1, Math.floor(ordinal)));
  return matches[index];
}

/** TTS boundary indices are offsets into the chapter text, not a DOM node. */
export function wordRangeAt(
  text: string,
  charIndex: number,
  maxLength = 28,
): TextMatch {
  if (!text) return { start: 0, end: 0 };
  let start = Math.max(
    0,
    Math.min(text.length - 1, Math.floor(Number(charIndex) || 0)),
  );
  if (/\s/.test(text[start])) {
    while (start < text.length && /\s/.test(text[start])) start++;
    if (start >= text.length) return { start: text.length, end: text.length };
  }
  let end = start;
  while (end < text.length && end - start < maxLength && !/\s/.test(text[end]))
    end++;
  if (end === start) end = Math.min(text.length, start + 1);
  return { start, end };
}

/**
 * Approximate plain offset of a DOM boundary using the same normalization as
 * `buildDomTextMap`. Used only as the preferred offset for quote matching,
 * which then finds the exact quote position.
 */
export function plainOffsetAtPoint(
  root: Node,
  container: Node,
  offset: number,
): number {
  let text = "";
  const addSpace = () => {
    if (text && !text.endsWith(" ")) text += " ";
  };
  const addText = (value: string) => {
    for (const character of value) {
      if (/\s/.test(character)) addSpace();
      else text += character;
    }
  };
  const walk = (node: Node): boolean => {
    if (node === container) {
      if (node.nodeType === 3) {
        const value = (node as Text).data ?? (node as Text).nodeValue ?? "";
        const end = Math.max(0, Math.min(value.length, Math.floor(offset)));
        addText(value.slice(0, end));
        return true;
      }
      const children = Array.from(node.childNodes);
      const limit = Math.max(0, Math.min(children.length, Math.floor(offset)));
      if (node.nodeType === 1 && BLOCK_TAGS.has(nodeTag(node))) addSpace();
      for (let index = 0; index < limit; index++)
        if (walk(children[index])) return true;
      return true;
    }
    if (node.nodeType === 3) {
      addText((node as Text).data ?? (node as Text).nodeValue ?? "");
      return false;
    }
    if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11)
      return false;
    const tag = nodeTag(node);
    if (ignoredTag(tag)) return false;
    if (tag === "br") {
      addSpace();
      return false;
    }
    const block = BLOCK_TAGS.has(tag);
    if (block) addSpace();
    for (const child of Array.from(node.childNodes))
      if (walk(child)) return true;
    if (block) addSpace();
    return false;
  };
  walk(root);
  return normalizeReadingText(text).length;
}

/** Wrap each text-node piece of a plain text range with a `<mark>`. */
export function markPlainRange(
  doc: Document,
  map: DomTextMap,
  range: TextMatch,
  attributes: Record<string, string>,
): HTMLElement | null {
  const ranges = plainRangeToNodeRanges(map, range.start, range.end);
  let first: HTMLElement | null = null;
  for (const item of ranges.reverse()) {
    try {
      const domRange = doc.createRange();
      domRange.setStart(item.node, item.start);
      domRange.setEnd(item.node, item.end);
      const mark = doc.createElement("mark");
      for (const [name, value] of Object.entries(attributes))
        mark.setAttribute(name, value);
      domRange.surroundContents(mark);
      first = mark;
    } catch {}
  }
  return first;
}
