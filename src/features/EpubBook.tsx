import { useEffect, useMemo, useState, useRef } from "react";
import DOMPurify from "dompurify";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Pause,
  Play,
  Search,
  Square,
  X,
} from "lucide-react";
import { openEpubDocument, type EpubChapter, type EpubTocViewEntry, type OpenEpubResult } from "../core/reader/epub-lazy";
import { useApp } from "../core/Store";
import { translator } from "../core/i18n";
import { buildEpubCfi } from "../core/reader/epub-cfi";
import {
  epubColumnPageCount,
  epubFontFamily,
  epubSearchMatches,
  type EpubSearchHit,
} from "../core/reader-formats";
import { TTS_RATES } from "../core/reader/tts";
import { useReaderTts } from "../components/useReaderTts";
import { swipeStep, tapZoneStep } from "../core/reader/reader-interaction";
import {
  acceptedPage,
  anchorById,
  chapterText,
  createEpubAnchor,
  resolveAnchor,
  saveAnchor,
  type AnchorCandidate,
} from "../core/anchors";
import {
  buildDomTextMap,
  findNthQuoteMatch,
  findQuoteMatch,
  markPlainRange,
  normalizeReadingText,
  plainOffsetAtPoint,
  wordRangeAt,
} from "../core/reader/epub-text";
import type { AnchorRef } from "../core/types";

export interface EpubNavigation {
  step: (direction: number) => void;
  canStep: (direction: number) => boolean;
}

export type {
  EpubChapter,
  EpubTocViewEntry,
  OpenEpubResult,
} from "../core/reader/epub-lazy";

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!,
  );
}

function buildEpubDocument(
  chapter?: EpubChapter,
  fallbackTitle = "EPUB chapter",
) {
  const title = escapeHtml(chapter?.title || fallbackTitle);
  const languageCode = chapter?.language || "en";
  const language = escapeHtml(languageCode);
  const rtl = /^(ar|he|fa|ur|yi|dv|ps|sd|ckb)\b/i.test(languageCode);
  const classes = [
    chapter?.fixedLayout ? "epub-fixed" : "",
    chapter?.vertical ? "epub-vertical" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return `<!doctype html><html lang="${language}"${rtl ? ' dir="rtl"' : ""}${classes ? ` class="${classes}"` : ""}><head><title>${title}</title><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src blob:; style-src 'unsafe-inline'"><style>
:root{--epub-bg:#fffdf9;--epub-fg:#33292d;--epub-strong:#2a2125;--epub-muted:#5a4e54;--epub-rule:#cf8fa9;--epub-accent:#8a4765;--epub-mark:#ffe6a1;--epub-font-family:Georgia,serif;--epub-font-size:19px;--epub-line-height:1.9;--epub-width:780px;--epub-letter-spacing:normal;--epub-columns:1;--epub-pad-x:clamp(20px,5vw,56px);--epub-pad-y:32px;--epub-fixed-width:600px;--epub-fixed-height:800px;--epub-fixed-scale:1}
*{box-sizing:border-box}
html{background:var(--epub-bg);color:var(--epub-fg)}
body{font-family:var(--epub-font-family);font-size:var(--epub-font-size);line-height:var(--epub-line-height);max-width:var(--epub-width);margin:0 auto;padding:var(--epub-pad-y) var(--epub-pad-x) 72px;color:var(--epub-fg);background:var(--epub-bg);overflow-wrap:anywhere;letter-spacing:var(--epub-letter-spacing);-webkit-font-smoothing:antialiased}
p{margin:0 0 1.05em}h1,h2,h3{line-height:1.25;letter-spacing:-.02em;margin:0 0 .6em;color:var(--epub-strong)}h1{font-size:1.7em}h2{font-size:1.35em}img{max-width:100%;height:auto;border-radius:8px}blockquote{margin:1.2em 0;padding:.2em 0 .2em 1em;border-left:3px solid var(--epub-rule);color:var(--epub-muted)}mark{background:var(--epub-mark);color:inherit;border-radius:3px;padding:0 .08em}a{color:var(--epub-accent);cursor:pointer}a[data-footnote-id]{text-decoration:underline dotted;text-underline-offset:2px;font-size:.78em;vertical-align:super;line-height:0}
html.epub-pages{height:100%;overflow-x:auto;overflow-y:hidden}
html.epub-pages body{height:100%;max-width:none;margin:0;padding:0;overflow:visible}
html.epub-pages main{height:100%;max-width:none;margin:0;padding:var(--epub-pad-y) var(--epub-pad-x) 48px;column-count:var(--epub-columns);column-gap:48px;column-fill:auto;overflow-wrap:anywhere}
html.epub-pages img,html.epub-pages h1,html.epub-pages h2,html.epub-pages h3{break-inside:avoid}
html.epub-pages h1,html.epub-pages h2,html.epub-pages h3{break-after:avoid}
html.epub-fixed,html.epub-fixed body{width:var(--epub-fixed-width);height:var(--epub-fixed-height);max-width:none;margin:0 auto;padding:0;overflow:hidden;background:#fff}
html.epub-fixed body{transform:scale(var(--epub-fixed-scale));transform-origin:top center}
html.epub-fixed main{width:100%;height:100%;margin:0;padding:0;max-width:none}
html.epub-fixed img{width:100%;height:100%;max-height:100%;object-fit:contain;border-radius:0}
html.epub-vertical{background:var(--epub-bg)}
html.epub-vertical body{writing-mode:vertical-rl;text-orientation:mixed;max-width:none;max-height:var(--epub-width);margin:0 auto;padding:48px var(--epub-pad-x)}
html.epub-vertical main{writing-mode:vertical-rl}
html.epub-vertical ruby rt{font-size:.55em}
html.epub-fixed.epub-vertical body{writing-mode:horizontal-tb;transform:scale(var(--epub-fixed-scale))}
@media (max-width:520px){body{padding:24px 20px 64px}html.epub-pages main{padding:24px 20px 40px}}
</style></head><body><main>${chapter?.html || ""}</main></body></html>`;
}

export async function openEpub(
  blob: Blob,
  options: { onProgress?: (loaded: number, total: number) => void } = {},
): Promise<OpenEpubResult> {
  return openEpubDocument(blob, options);
}

export function EpubBook({
  chapters,
  page,
  font,
  mediaId,
  onPage,
  layout = "scroll",
  columns = 1,
  navigationRef,
  onPaginationChange,
  onColumnChange,
  loadChapter,
  toc = [],
  onChapterLoaded,
}: {
  chapters: EpubChapter[];
  page: number;
  font: number;
  mediaId: string;
  onPage?: (page: number) => void;
  layout?: "scroll" | "pages";
  columns?: number;
  navigationRef?: { current: EpubNavigation | null };
  onPaginationChange?: (state: { column: number; columns: number }) => void;
  onColumnChange?: (column: number, columns: number) => void;
  /** Lazy spine loader from openEpub. */
  loadChapter?: (
    index: number,
    onProgress?: (loaded: number, total: number) => void,
  ) => Promise<EpubChapter>;
  /** TOC entries mapped to spine indexes (EPUB 3 nav / EPUB 2 NCX). */
  toc?: EpubTocViewEntry[];
  onChapterLoaded?: (index: number, chapter: EpubChapter) => void;
}) {
  const app = useApp();
  const t = translator(app.prefs.language);
  const frame = useRef<HTMLIFrameElement>(null),
    lastScroll = useRef(0),
    resolved = useRef(false),
    colPageRef = useRef(0),
    colPagesRef = useRef(1),
    selectionInfo = useRef<{
      quote: string;
      start: number;
      end: number;
    } | null>(null),
    onPageRef = useRef(onPage),
    onColumnChangeRef = useRef(onColumnChange),
    layoutRef = useRef(layout),
    scrollTarget = useRef<{ index: number; until: number } | null>(null);
  onPageRef.current = onPage;
  onColumnChangeRef.current = onColumnChange;
  layoutRef.current = layout;
  const entry = app.entries.find((e) => e.media.id === mediaId);
  const [pending, setPending] = useState<{
    candidates: AnchorCandidate[];
    reason: string;
  } | null>(null);
  const [footnote, setFootnote] = useState<{
    id: string;
    html: string;
    label: string;
  } | null>(null);
  const [colPage, setColPage] = useState(0);
  const [colPages, setColPages] = useState(1);
  const [search, setSearch] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [hitIndex, setHitIndex] = useState(0);
  const [prepared, setPrepared] = useState<{
    index: number;
    doc: string;
  } | null>(null);
  const [loadedChapters, setLoadedChapters] = useState<
    Record<number, EpubChapter>
  >({});
  const [chapterLoading, setChapterLoading] = useState<{
    index: number;
    progress: number;
  } | null>(null);
  const [chapterError, setChapterError] = useState("");
  const [matches, setMatches] = useState<EpubSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState<{
    index: number;
    progress: number;
  } | null>(null);
  const autoSpeakRef = useRef(false);
  const autoNextChapterRef = useRef<number | null>(null);
  const [lookup, setLookup] = useState("");
  const [selectionText, setSelectionText] = useState("");
  const [selectionNote, setSelectionNote] = useState("");
  const [epubTheme, setEpubTheme] = useState(() => {
    try {
      return localStorage.getItem("mochi.epub.theme") || "auto";
    } catch {
      return "auto";
    }
  });
  const onChapterLoadedRef = useRef(onChapterLoaded);
  onChapterLoadedRef.current = onChapterLoaded;
  const loadChapterRef = useRef(loadChapter);
  loadChapterRef.current = loadChapter;
  const loadedChaptersRef = useRef(loadedChapters);
  loadedChaptersRef.current = loadedChapters;
  useEffect(() => {
    try {
      localStorage.setItem("mochi.epub.theme", epubTheme);
    } catch {}
  }, [epubTheme]);
  const chapterIndex = Math.min(
    Math.max(0, page),
    Math.max(0, chapters.length - 1),
  );
  const metadataChapter = chapters[chapterIndex];
  const chapter =
    loadedChapters[chapterIndex] ||
    (metadataChapter?.html ? metadataChapter : undefined);
  const tts = useReaderTts({
    lang: chapter?.language || metadataChapter?.language || "en",
    autoAdvance: () => {
      if (chapterIndex + 1 < chapters.length) {
        autoSpeakRef.current = true;
        autoNextChapterRef.current = chapterIndex + 1;
        onPageRef.current?.(chapterIndex + 1);
      }
    },
  });
  const speechState = tts.state;
  const frameMarkup = useMemo(
    () => buildEpubDocument(chapter, t("EPUB chapter")),
    [
      chapter?.spineId,
      chapter?.html,
      chapter?.title,
      chapter?.language,
      chapter?.fixedLayout,
      chapter?.vertical,
      chapter?.viewportWidth,
      chapter?.viewportHeight,
    ],
  );
  const plain = useMemo(
    () =>
      chapters.map((c, index) =>
        chapterText(loadedChapters[index]?.html ?? c.html ?? ""),
      ),
    [chapters, loadedChapters],
  );
  async function ensureChapter(
    index: number,
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<EpubChapter | undefined> {
    const existing =
      loadedChaptersRef.current[index] ||
      (chapters[index]?.html ? chapters[index] : undefined);
    if (existing) {
      onProgress?.(1, 1);
      return existing;
    }
    if (!loadChapterRef.current) return chapters[index];
    const loaded = await loadChapterRef.current(index, onProgress);
    setLoadedChapters((previous) =>
      previous[index]?.html === loaded.html
        ? previous
        : { ...previous, [index]: loaded },
    );
    onChapterLoadedRef.current?.(index, loaded);
    return loaded;
  }
  function currentChapterText() {
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return "";
    return buildDomTextMap(doc.body).text;
  }

  function applyStyles(win: Window) {
    const doc = win.document;
    const root = doc.documentElement;
    if (!root) return;
    const frameEl = frame.current;
    const host = frameEl?.closest(".file-reader") || window.document.documentElement;
    const computed = window.getComputedStyle(host);
    const read = (name: string, fallback: string) =>
      computed.getPropertyValue(name).trim() || fallback;
    const set = (name: string, value: string) =>
      root.style.setProperty(name, value);
    const dark = app.prefs.theme === "midnight";
    const presets: Record<
      string,
      {
        bg: string;
        fg: string;
        strong: string;
        muted: string;
        rule: string;
        accent: string;
        mark: string;
      }
    > = {
      paper: {
        bg: "#fffdf9",
        fg: "#33292d",
        strong: "#2a2125",
        muted: "#5a4e54",
        rule: "#cf8fa9",
        accent: "#8a4765",
        mark: "#ffe6a1",
      },
      sepia: {
        bg: "#f6ecd9",
        fg: "#4a382b",
        strong: "#34261d",
        muted: "#775f4c",
        rule: "#c79a72",
        accent: "#8c5a33",
        mark: "#f0c979",
      },
      matcha: {
        bg: "#f2f5eb",
        fg: "#32402f",
        strong: "#22301f",
        muted: "#64725d",
        rule: "#9bb48f",
        accent: "#4b6b43",
        mark: "#e6dd97",
      },
      midnight: {
        bg: "#1c1824",
        fg: "#f5eef3",
        strong: "#ffffff",
        muted: "#b8adbf",
        rule: "#d69cbb",
        accent: "#f0b8d5",
        mark: "#66552e",
      },
      oled: {
        bg: "#000000",
        fg: "#eae5ee",
        strong: "#ffffff",
        muted: "#aaa0b2",
        rule: "#c084a8",
        accent: "#f0b8d5",
        mark: "#5c4a24",
      },
    };
    const palette =
      epubTheme !== "auto" && presets[epubTheme]
        ? presets[epubTheme]
        : {
            bg: dark ? "#1c1824" : read("--reader-paper", "#fffdf9"),
            fg: dark ? "#f5eef3" : read("--text", "#33292d"),
            strong: dark ? "#ffffff" : read("--text", "#2a2125"),
            muted: dark ? "#b8adbf" : read("--muted", "#5a4e54"),
            rule: dark ? "#d69cbb" : read("--accent", "#cf8fa9"),
            accent: dark ? "#f0b8d5" : read("--accent-dark", "#8a4765"),
            mark: dark ? "#66552e" : "#ffe6a1",
          };
    set("--epub-bg", palette.bg);
    set("--epub-fg", palette.fg);
    set("--epub-strong", palette.strong);
    set("--epub-muted", palette.muted);
    set("--epub-rule", palette.rule);
    set("--epub-accent", palette.accent);
    set("--epub-mark", palette.mark);
    set("--epub-font-family", epubFontFamily(app.prefs.readingFont));
    set("--epub-font-size", font + "px");
    set("--epub-line-height", String(app.prefs.readingLineHeight));
    set("--epub-width", app.prefs.readingWidth + "px");
    set(
      "--epub-letter-spacing",
      app.prefs.readingFont === "dyslexic" ? ".06em" : "normal",
    );
    root.classList.toggle("epub-pages", layout === "pages");
    root.classList.toggle("epub-fixed", !!chapter?.fixedLayout);
    root.classList.toggle("epub-vertical", !!chapter?.vertical);
    const fixedWidth = chapter?.viewportWidth || 600;
    const fixedHeight = chapter?.viewportHeight || 800;
    set("--epub-fixed-width", fixedWidth + "px");
    set("--epub-fixed-height", fixedHeight + "px");
    set(
      "--epub-fixed-scale",
      String(
        chapter?.fixedLayout
          ? Math.max(
              0.1,
              Math.min(
                Math.max(1, win.innerWidth - 24) / fixedWidth,
                Math.max(1, win.innerHeight - 24) / fixedHeight,
              ),
            )
          : 1,
      ),
    );
    set("--epub-columns", String(Math.max(1, Math.min(2, columns))));
  }

  function writeAnchor(scroll: number, span: number) {
    const text = plain[page] || "";
    const spineId = chapters[page]?.spineId || "spine-" + page;
    const textOffset = text
      ? Math.round(
          (span > 0 ? Math.min(1, Math.max(0, scroll / span)) : 0) * text.length,
        )
      : 0;
    const cfi = buildEpubCfi({
      spineIndex: page,
      charOffset: textOffset,
    });
    const anchor = text
      ? createEpubAnchor({
          mediaId,
          spineId,
          chapterIndex: page,
          textOffset,
          text,
          cfi,
        })
      : // A chapter with no text still records where the reader is.
        createEpubAnchor({
          mediaId,
          spineId,
          chapterIndex: page,
          textOffset: 0,
          text: (chapter?.title || "") + " " + spineId,
          cfi,
        });
    const ref: AnchorRef = saveAnchor(anchor);
    app.update(mediaId, {
      position: { kind: "file", page, scroll, anchor: ref },
    });
  }

  function highlightSearch(doc: Document) {
    const term = submitted.trim();
    if (!term || !matches.length) return;
    const hit = matches[Math.max(0, Math.min(matches.length - 1, hitIndex))];
    if (!hit || hit.page !== page) return;
    const map = buildDomTextMap(doc.body);
    let ordinal = 0;
    for (let i = 0; i < hitIndex; i++) if (matches[i].page === page) ordinal++;
    let match = findNthQuoteMatch(map.text, term, ordinal);
    if (!match) {
      const end = hit.offset + term.length;
      if (
        map.text.slice(hit.offset, end).toLowerCase() === term.toLowerCase()
      )
        match = { start: hit.offset, end };
    }
    if (!match) return;
    const mark = markPlainRange(doc, map, match, { "data-search-hit": "1" });
    mark?.scrollIntoView({ block: "center", inline: "nearest" });
  }

  function decorate() {
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    doc
      .querySelectorAll("mark[data-mochi], mark[data-search-hit], mark[data-speech]")
      .forEach((m) => m.replaceWith(...m.childNodes));
    doc.body.normalize();
    for (const a of app.workspace.annotations.filter(
      (a) =>
        a.mediaId === mediaId &&
        a.page === page &&
        a.kind === "highlight" &&
        a.quote,
    )) {
      const map = buildDomTextMap(doc.body);
      const match = findQuoteMatch(
        map.text,
        a.quote,
        a.textOffset ?? a.start,
      );
      if (!match) continue;
      markPlainRange(doc, map, match, { "data-mochi": a.id });
      doc.body.normalize();
    }
    highlightSearch(doc);
  }

  function columnLeft(win: Window, index: number) {
    const maxScroll = Math.max(
      0,
      win.document.documentElement.scrollWidth - win.innerWidth,
    );
    return Math.min(index * win.innerWidth, maxScroll);
  }

  function clearSpeechMark() {
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    doc
      .querySelectorAll("mark[data-speech]")
      .forEach((mark) => mark.replaceWith(...mark.childNodes));
    doc.body.normalize();
  }

  function highlightSpeech(charIndex: number) {
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    doc
      .querySelectorAll("mark[data-speech]")
      .forEach((mark) => mark.replaceWith(...mark.childNodes));
    doc.body.normalize();
    const map = buildDomTextMap(doc.body);
    if (!map.text) return;
    const range = wordRangeAt(map.text, charIndex);
    if (range.end <= range.start) return;
    markPlainRange(doc, map, range, { "data-speech": "1" });
  }

  function stopSpeech() {
    autoSpeakRef.current = false;
    autoNextChapterRef.current = null;
    tts.stop();
    clearSpeechMark();
  }

  function toggleSpeech() {
    const text = currentChapterText() || plain[chapterIndex] || "";
    if (!text.trim()) return;
    tts.toggle(text, {
      lang: chapter?.language || metadataChapter?.language || "en",
      onBoundary: (charIndex) => highlightSpeech(charIndex),
      onDone: () => clearSpeechMark(),
    });
  }

  // Lazy spine: fetch the current chapter on demand and surface streaming
  // decompression progress while large chapters inflate.
  useEffect(() => {
    if (chapter || !loadChapterRef.current || !chapters[chapterIndex]) return;
    let active = true;
    setChapterError("");
    setChapterLoading({ index: chapterIndex, progress: 0 });
    void ensureChapter(chapterIndex, (loaded, total) => {
      if (!active) return;
      const progress = total > 0 ? Math.max(0, Math.min(1, loaded / total)) : 0;
      setChapterLoading({ index: chapterIndex, progress });
    })
      .then(() => {
        if (!active) return;
        setChapterLoading((previous) =>
          previous?.index === chapterIndex ? null : previous,
        );
      })
      .catch((error) => {
        if (!active) return;
        setChapterLoading((previous) =>
          previous?.index === chapterIndex ? null : previous,
        );
        setChapterError(
          (error as Error)?.message || t("This chapter could not be loaded."),
        );
      });
    return () => {
      active = false;
    };
  }, [chapterIndex, chapter, chapters, loadedChapters]);

  // Auto-advance into the next chapter once its lazy HTML is ready.
  useEffect(() => {
    if (!chapter || autoNextChapterRef.current !== chapterIndex) return;
    if (!autoSpeakRef.current) return;
    autoNextChapterRef.current = null;
    const text = currentChapterText() || plain[chapterIndex] || "";
    if (text.trim())
      tts.speak(text, {
        lang: chapter.language || "en",
        onBoundary: (charIndex) => highlightSpeech(charIndex),
        onDone: () => clearSpeechMark(),
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter?.spineId, chapter?.html, chapterIndex]);

  function measureColumns(win: Window, anchorToStored: boolean) {
    const doc = win.document;
    const total = epubColumnPageCount(
      doc.documentElement.scrollWidth,
      win.innerWidth,
    );
    const changed = total !== colPagesRef.current;
    colPagesRef.current = total;
    if (changed) setColPages(total);
    const maxScroll = Math.max(
      1,
      doc.documentElement.scrollWidth - win.innerWidth,
    );
    const stored =
      anchorToStored && entry?.position?.page === page
        ? entry.position.scroll || 0
        : null;
    if (stored !== null) {
      const target = Math.max(
        0,
        Math.min(total - 1, Math.round(stored / Math.max(1, win.innerWidth))),
      );
      colPageRef.current = target;
      setColPage(target);
      win.scrollTo(columnLeft(win, target), 0);
      writeAnchor(target * win.innerWidth, maxScroll);
      return;
    }
    const clamped = Math.max(0, Math.min(total - 1, colPageRef.current));
    if (clamped !== colPageRef.current) {
      colPageRef.current = clamped;
      setColPage(clamped);
    }
    if (changed) win.scrollTo(columnLeft(win, clamped), 0);
  }

  function scrollToColumn(win: Window, index: number) {
    const total = colPagesRef.current;
    const next = Math.max(0, Math.min(total - 1, index));
    const changed = next !== colPageRef.current;
    colPageRef.current = next;
    if (changed) {
      setColPage(next);
      onColumnChangeRef.current?.(next, total);
    }
    scrollTarget.current = {
      index: next,
      until: performance.now() + (app.prefs.reducedMotion ? 150 : 700),
    };
    const maxScroll = Math.max(
      1,
      win.document.documentElement.scrollWidth - win.innerWidth,
    );
    writeAnchor(next * win.innerWidth, maxScroll);
    win.scrollTo({
      left: columnLeft(win, next),
      top: 0,
      behavior: app.prefs.reducedMotion ? "auto" : "smooth",
    });
  }

  function turnColumn(win: Window, delta: number) {
    const next = colPageRef.current + delta;
    if (next < 0) {
      if (page > 0) onPageRef.current?.(page - 1);
      return;
    }
    if (next >= colPagesRef.current) {
      if (page + 1 < chapters.length) onPageRef.current?.(page + 1);
      return;
    }
    scrollToColumn(win, next);
  }

  function bindFrame(win: Window) {
    const doc = win.document;
    doc.onclick = (event) => {
      const element = event.target as Element | null;
      const ref = element?.closest?.("[data-footnote-id]");
      if (ref) {
        event.preventDefault();
        const id = ref.getAttribute("data-footnote-id") || "";
        const html = chapter?.footnotes?.[id];
        if (html)
          setFootnote({
            id,
            html,
            label: ref.textContent?.trim() || t("Footnote"),
          });
        return;
      }
      // Paginated tap zones inside the sandboxed EPUB frame.
      if (
        doc.documentElement.classList.contains("epub-pages") &&
        !element?.closest?.(
          "a,button,input,textarea,select,label,[data-footnote-id]",
        ) &&
        !win.getSelection()?.toString().trim()
      ) {
        const x = event.clientX / Math.max(1, win.innerWidth);
        const step = tapZoneStep({ xRatio: x, direction: "ltr" });
        if (step) {
          event.preventDefault();
          turnColumn(win, step);
        }
      }
    };
    let touchStart: { x: number; y: number } | null = null;
    win.ontouchstart = (event) => {
      if (
        !doc.documentElement.classList.contains("epub-pages") ||
        event.touches.length !== 1
      ) {
        touchStart = null;
        return;
      }
      const point = event.touches[0];
      touchStart = { x: point.clientX, y: point.clientY };
    };
    win.ontouchend = (event) => {
      if (!touchStart) return;
      const point = event.changedTouches[0];
      const dx = point.clientX - touchStart.x;
      const dy = point.clientY - touchStart.y;
      touchStart = null;
      const swipe = swipeStep({ dx, dy, direction: "ltr" });
      if (
        swipe &&
        doc.documentElement.classList.contains("epub-pages")
      ) {
        event.preventDefault();
        turnColumn(win, swipe);
      }
    };
    win.onmouseup = () => {
      const selection = win.getSelection();
      const raw = selection?.toString().trim() || "";
      if (raw.length > 1) {
        const map = buildDomTextMap(doc.body);
        const normalizedQuote = normalizeReadingText(raw).slice(0, 4000);
        let match: { start: number; end: number } | null = null;
        try {
          if (selection?.rangeCount) {
            const range = selection.getRangeAt(0);
            const approximateStart = plainOffsetAtPoint(
              doc.body,
              range.startContainer,
              range.startOffset,
            );
            const approximateEnd = plainOffsetAtPoint(
              doc.body,
              range.endContainer,
              range.endOffset,
            );
            match = findQuoteMatch(
              map.text,
              normalizedQuote,
              approximateStart,
            );
            if (!match) {
              const start = Math.max(
                0,
                Math.min(map.text.length, approximateStart),
              );
              const end = Math.min(
                map.text.length,
                Math.max(start, approximateEnd),
              );
              const fromRange = normalizeReadingText(
                map.text.slice(start, end),
              );
              if (fromRange)
                match = findQuoteMatch(map.text, fromRange, approximateStart);
            }
            if (!match) {
              const start = Math.max(
                0,
                Math.min(map.text.length, approximateStart),
              );
              const end = Math.min(
                map.text.length,
                start + normalizedQuote.length,
              );
              if (
                normalizedQuote &&
                map.text.slice(start, end).toLowerCase() ===
                  normalizedQuote.toLowerCase()
              )
                match = { start, end };
            }
          }
        } catch {}
        if (!match) match = findQuoteMatch(map.text, normalizedQuote);
        const quote = (
          match ? map.text.slice(match.start, match.end) : normalizedQuote
        ).slice(0, 4000);
        selectionInfo.current = match
          ? { quote, start: match.start, end: match.end }
          : null;
        setSelectionText(quote);
        setSelectionNote("");
        setLookup(quote.length <= 60 ? quote : "");
      } else {
        selectionInfo.current = null;
        setSelectionText("");
      }
    };
    win.onkeydown = (event) => {
      if (event.key === "Escape") {
        setFootnote(null);
        setLookup("");
        setSelectionText("");
        return;
      }
      if (layoutRef.current !== "pages") return;
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        turnColumn(win, 1);
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        turnColumn(win, -1);
      }
    };
    win.onwheel = (event) => {
      if (
        layoutRef.current === "pages" &&
        Math.abs(event.deltaY) > Math.abs(event.deltaX) &&
        Math.abs(event.deltaY) > 12
      ) {
        event.preventDefault();
        turnColumn(win, event.deltaY > 0 ? 1 : -1);
      }
    };
    win.onscroll = () => {
      if (layoutRef.current === "pages") {
        const target = scrollTarget.current;
        if (target) {
          if (performance.now() <= target.until) return;
          scrollTarget.current = null;
        }
        const total = colPagesRef.current;
        const maxScroll = Math.max(
          0,
          doc.documentElement.scrollWidth - win.innerWidth,
        );
        const next =
          total <= 1 || win.scrollX >= maxScroll - 2
            ? total - 1
            : Math.max(
                0,
                Math.min(
                  total - 1,
                  Math.round(win.scrollX / Math.max(1, win.innerWidth)),
                ),
              );
        if (next !== colPageRef.current) {
          colPageRef.current = next;
          setColPage(next);
          onColumnChangeRef.current?.(next, total);
        }
        if (performance.now() - lastScroll.current < 200) return;
        lastScroll.current = performance.now();
        writeAnchor(next * win.innerWidth, Math.max(1, maxScroll));
        return;
      }
      if (performance.now() - lastScroll.current < 1000) return;
      lastScroll.current = performance.now();
      writeAnchor(
        win.scrollY,
        Math.max(1, doc.documentElement.scrollHeight - win.innerHeight),
      );
    };
  }

  function saveSelectionAnnotation(kind: "highlight" | "note", note: string) {
    const quote = selectionText.trim();
    if (!quote) return;
    const pageText = plain[page] || "";
    const info = selectionInfo.current;
    const preferred = info && info.quote === quote ? info.start : undefined;
    const match =
      findQuoteMatch(pageText, quote, preferred) ??
      (info && info.quote === quote
        ? { start: info.start, end: info.end }
        : null);
    const exactQuote =
      match && match.end > match.start
        ? pageText.slice(match.start, match.end) || quote
        : quote;
    const date = new Date().toISOString();
    app.setWorkspace((w) => ({
      ...w,
      annotations: [
        ...w.annotations,
        {
          id: crypto.randomUUID(),
          mediaId,
          page,
          ...(match && match.end > match.start
            ? {
                textOffset: match.start,
                start: match.start,
                end: match.end,
              }
            : {}),
          quote: exactQuote,
          note,
          kind,
          color: "#ffe6a1",
          createdAt: date,
          updatedAt: date,
        },
      ],
    }));
    selectionInfo.current = null;
    setSelectionText("");
    setSelectionNote("");
    setLookup("");
    try {
      frame.current?.contentWindow?.getSelection()?.removeAllRanges();
    } catch {}
    app.toast(
      kind === "highlight" ? t("Highlight saved ♡") : t("Note saved ♡"),
    );
  }

  useEffect(() => {
    resolved.current = false;
  }, [mediaId]);

  useEffect(() => {
    setPending(null);
    setFootnote(null);
    setLookup("");
    selectionInfo.current = null;
    setSelectionText("");
    setSelectionNote("");
    // Keep auto-advance speaking across lazy chapter loads; manual page turns
    // stop playback so two pages never read at once.
    const keepAuto =
      autoSpeakRef.current && autoNextChapterRef.current === page;
    if (!keepAuto) {
      autoSpeakRef.current = false;
      autoNextChapterRef.current = null;
      tts.stop();
    }
    clearSpeechMark();
    colPageRef.current = 0;
    colPagesRef.current = 1;
    scrollTarget.current = null;
    setColPage(0);
    setColPages(1);
  }, [mediaId, chapters.length, page]);

  useEffect(() => {
    onPaginationChange?.({ column: colPage, columns: colPages });
  }, [colPage, colPages, onPaginationChange]);

  useEffect(() => {
    if (!navigationRef) return;
    const navigation: EpubNavigation = {
      step: (direction) => {
        const delta = direction < 0 ? -1 : 1;
        const win = frame.current?.contentWindow;
        if (layoutRef.current === "pages" && win) {
          turnColumn(win, delta);
          return;
        }
        const next = Math.max(
          0,
          Math.min(chapters.length - 1, page + delta),
        );
        if (next !== page) onPageRef.current?.(next);
      },
      canStep: (direction) => {
        const delta = direction < 0 ? -1 : 1;
        if (layoutRef.current === "pages") {
          return delta < 0
            ? page > 0 || colPageRef.current > 0
            : page + 1 < chapters.length ||
                colPageRef.current < colPagesRef.current - 1;
        }
        return delta < 0 ? page > 0 : page + 1 < chapters.length;
      },
    };
    navigationRef.current = navigation;
    return () => {
      if (navigationRef.current === navigation) navigationRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigationRef, layout, page, chapters.length, columns, onPage]);

  useEffect(() => {
    if (resolved.current) return;
    const reference = entry?.position?.anchor;
    const savedPage = entry?.position?.page ?? page;
    if (!reference) {
      if (!chapter) return;
      resolved.current = true;
      // Lazy migration: opening the file turns the numeric position that is
      // already saved into a durable anchor. Nothing is rewritten in bulk.
      writeAnchor(entry?.position?.scroll || 0, 1);
      return;
    }
    if (!chapter) return;
    const anchor = anchorById(reference.id);
    resolved.current = true;
    if (!anchor || anchor.format !== "epub") return;
    let cancelled = false;
    void (async () => {
      const texts: { spineId: string; text: string }[] = [];
      for (let index = 0; index < chapters.length; index++) {
        const loaded =
          loadedChaptersRef.current[index] ||
          (chapters[index]?.html ? chapters[index] : undefined) ||
          (await ensureChapter(index).catch(() => undefined));
        if (cancelled) return;
        texts.push({
          spineId: loaded?.spineId || chapters[index].spineId,
          text: loaded?.html ? chapterText(loaded.html) : "",
        });
      }
      if (cancelled) return;
      const resolution = resolveAnchor(anchor, {
        format: "epub",
        chapters: texts,
        page: savedPage,
      });
      if (resolution.needsApproval) {
        // Repeated passage: the reader chooses, nothing jumps on its own.
        setPending({
          candidates: resolution.candidates,
          reason: resolution.reason,
        });
        return;
      }
      const next = acceptedPage(resolution, savedPage);
      if (next !== savedPage && next >= 0 && next < chapters.length)
        onPageRef.current?.(next);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter, mediaId, chapters.length]);

  // Apply typography and palette variables to the live document on every
  // render. Font, spacing, width and theme changes never reload the iframe.
  useEffect(() => {
    const win = frame.current?.contentWindow;
    if (!win?.document?.documentElement) return;
    applyStyles(win);
    if (layout === "pages") measureColumns(win, false);
  });

  // Re-anchor when switching between scroll and paginated columns.
  useEffect(() => {
    const win = frame.current?.contentWindow;
    const doc = win?.document;
    if (!win || !doc?.body) return;
    applyStyles(win);
    if (layout === "pages") {
      measureColumns(win, true);
    } else {
      const restore =
        entry?.position?.page === page ? entry.position.scroll || 0 : 0;
      win.scrollTo(0, restore);
      writeAnchor(
        restore,
        Math.max(1, doc.documentElement.scrollHeight - win.innerHeight),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, columns]);

  useEffect(() => {
    decorate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.workspace.annotations, page, hitIndex, submitted, matches]);

  // Idle pre-render of the next spine chapter in a hidden sandboxed frame so
  // chapter turns already have a parsed document ready. The lazy loader
  // inflates only that one chapter ahead of time.
  useEffect(() => {
    setPrepared(null);
    if (page + 1 >= chapters.length) return;
    let cancelled = false;
    let cancel: (() => void) | undefined;
    const run = () => {
      void (async () => {
        const target = page + 1;
        const next =
          loadedChaptersRef.current[target] ||
          (chapters[target]?.html ? chapters[target] : undefined) ||
          (await ensureChapter(target).catch(() => undefined));
        if (cancelled || !next || target !== page + 1) return;
        setPrepared({
          index: target,
          doc: buildEpubDocument(next, t("EPUB chapter")),
        });
      })();
    };
    const idle = (
      window as unknown as {
        requestIdleCallback?: (
          callback: () => void,
          options?: { timeout: number },
        ) => number;
        cancelIdleCallback?: (id: number) => void;
      }
    ).requestIdleCallback;
    if (typeof idle === "function") {
      const id = idle(run, { timeout: 1200 });
      cancel = () =>
        (
          window as unknown as { cancelIdleCallback?: (id: number) => void }
        ).cancelIdleCallback?.(id);
    } else {
      const id = window.setTimeout(run, 180);
      cancel = () => window.clearTimeout(id);
    }
    return () => {
      cancelled = true;
      cancel?.();
    };
  }, [page, chapters]);

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    const term = search.trim();
    if (!term) {
      setSubmitted("");
      setMatches([]);
      setSearching(false);
      return;
    }
    setSubmitted(term);
    setHitIndex(0);
    setMatches([]);
    setSearching(true);
    void (async () => {
      setSearchProgress(null);
      const texts: string[] = [];
      try {
        for (let index = 0; index < chapters.length; index++) {
          const loaded =
            loadedChaptersRef.current[index] ||
            (chapters[index]?.html ? chapters[index] : undefined) ||
            (await ensureChapter(index, (loadedBytes, total) => {
              setSearchProgress({
                index,
                progress: total > 0 ? loadedBytes / total : 0,
              });
            }));
          texts.push(loaded?.html ? chapterText(loaded.html) : "");
        }
      } catch {
        // Search over whatever chapters could be read.
      } finally {
        setSearchProgress(null);
      }
      const found = epubSearchMatches(texts, term);
      setMatches(found);
      setSearching(false);
      if (!found.length) return;
      if (found[0].page !== page) onPageRef.current?.(found[0].page);
    })();
  }

  function goHit(index: number) {
    if (!matches.length) return;
    const next = (index + matches.length) % matches.length;
    setHitIndex(next);
    if (matches[next].page !== page) onPageRef.current?.(matches[next].page);
  }

  const displayedHit = matches.length
    ? matches[Math.max(0, Math.min(matches.length - 1, hitIndex))]
    : undefined;

  return (
    <>
      <div className="epub-reader">
        {pending && (
          <div
            className="reader-notice"
            role="alertdialog"
            aria-label={t("Choose where to continue")}
          >
            <p>{t(pending.reason)}</p>
            <div className="row">
              {pending.candidates.map((candidate) => (
                <button
                  key={candidate.page}
                  className="button primary"
                  onClick={() => {
                    setPending(null);
                    onPageRef.current?.(candidate.page);
                  }}
                >
                  {chapters[candidate.page]?.title ||
                    t("Chapter {number}", { number: candidate.page + 1 })}
                </button>
              ))}
              <button className="button" onClick={() => setPending(null)}>
                {t("Stay at saved position")}
              </button>
            </div>
          </div>
        )}
        <div className="epub-tools">
          <label className="epub-theme-picker">
            <span>{t("Theme")}</span>
            <select
              aria-label={t("EPUB theme")}
              value={epubTheme}
              onChange={(e) => setEpubTheme(e.target.value)}
            >
              <option value="auto">{t("Match app")}</option>
              <option value="paper">{t("Paper")}</option>
              <option value="sepia">{t("Sepia")}</option>
              <option value="matcha">{t("Matcha")}</option>
              <option value="midnight">{t("Midnight")}</option>
              <option value="oled">{t("OLED black")}</option>
            </select>
          </label>
          <form
            className="epub-search"
            role="search"
            onSubmit={submitSearch}
          >
            <input
              type="search"
              aria-label={t("Search in EPUB")}
              placeholder={t("Search in this book")}
              maxLength={80}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (!e.target.value.trim()) {
                  setSubmitted("");
                  setHitIndex(0);
                  setMatches([]);
                  setSearching(false);
                }
              }}
            />
            <button
              className="button"
              type="submit"
              disabled={!search.trim()}
            >
              <Search size={15} />
              {t("Find")}
            </button>
          </form>
          {submitted && (
            <span className="epub-search-status" role="status">
              {searching
                ? searchProgress
                  ? t("Searching chapter {chapter} · {progress}%", {
                      chapter: searchProgress.index + 1,
                      progress: Math.round(searchProgress.progress * 100),
                    })
                  : t("Searching this book…")
                : matches.length
                  ? t("{title} · match {match} of {total}", {
                      title:
                        chapters[displayedHit?.page ?? 0]?.title ||
                        t("Chapter {number}", {
                          number: (displayedHit?.page ?? 0) + 1,
                        }),
                      match: hitIndex + 1,
                      total: matches.length,
                    })
                  : t("No matches in this book")}
            </span>
          )}
          {matches.length > 1 && (
            <div className="epub-search-nav">
              <button
                className="button"
                aria-label={t("Previous EPUB match")}
                onClick={() => goHit(hitIndex - 1)}
              >
                {t("Previous")}
              </button>
              <button
                className="button"
                aria-label={t("Next EPUB match")}
                onClick={() => goHit(hitIndex + 1)}
              >
                {t("Next match")}
              </button>
            </div>
          )}
          {tts.supported ? (
            <div
              className="tts-controls epub-tts-controls"
              role="group"
              aria-label={t("Read aloud controls")}
            >
              <button
                className="button epub-speak"
                aria-label={
                  speechState === "playing"
                    ? t("Pause reading aloud")
                    : speechState === "paused"
                      ? t("Resume reading aloud")
                      : t("Read chapter aloud")
                }
                onClick={toggleSpeech}
              >
                {speechState === "playing" ? (
                  <>
                    <Pause size={14} /> {t("Pause")}
                  </>
                ) : (
                  <>
                    <Play size={14} />{" "}
                    {speechState === "paused"
                      ? t("Resume")
                      : t("Read aloud")}
                  </>
                )}
              </button>
              {speechState !== "idle" && (
                <button
                  className="button"
                  aria-label={t("Stop reading aloud")}
                  onClick={stopSpeech}
                >
                  <Square size={14} /> {t("Stop")}
                </button>
              )}
              <label className="tts-field">
                <span>{t("Voice")}</span>
                <select
                  aria-label={t("EPUB reading voice")}
                  value={tts.settings.voiceURI}
                  onChange={(e) => tts.update({ voiceURI: e.target.value })}
                >
                  <option value="">{t("Device default")}</option>
                  {tts.voices.map((voice) => (
                    <option key={voice.voiceURI} value={voice.voiceURI}>
                      {voice.name}
                      {voice.lang ? " · " + voice.lang : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="tts-field">
                <span>{t("Speed")}</span>
                <select
                  aria-label={t("EPUB reading speed")}
                  value={tts.settings.rate}
                  onChange={(e) => tts.update({ rate: Number(e.target.value) })}
                >
                  {TTS_RATES.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}×
                    </option>
                  ))}
                </select>
              </label>
              <label className="tts-auto">
                <input
                  type="checkbox"
                  aria-label={t("Auto-advance chapters")}
                  checked={tts.settings.autoAdvance}
                  onChange={(e) =>
                    tts.update({ autoAdvance: e.target.checked })
                  }
                />
                <span>{t("Auto-advance chapters")}</span>
              </label>
            </div>
          ) : (
            <span className="tts-unsupported" role="status">
              {t("Read aloud isn’t supported in this browser.")}
            </span>
          )}
          {tts.error && (
            <span role="alert" className="tts-error">
              {tts.error}
            </span>
          )}
          {layout === "pages" && (
            <div
              className="epub-page-bar"
              role="group"
              aria-label={t("EPUB pages")}
            >
              <button
                className="icon-button"
                aria-label={t("Previous EPUB page")}
                disabled={colPage <= 0 && page <= 0}
                onClick={() => {
                  const win = frame.current?.contentWindow;
                  if (!win) return;
                  if (colPageRef.current <= 0) {
                    if (page > 0) onPageRef.current?.(page - 1);
                    return;
                  }
                  scrollToColumn(win, colPageRef.current - 1);
                }}
              >
                <ChevronLeft size={16} />
              </button>
              <span>
                {colPage + 1} / {colPages}
              </span>
              <button
                className="icon-button"
                aria-label={t("Next EPUB page")}
                disabled={
                  colPage >= colPages - 1 && page + 1 >= chapters.length
                }
                onClick={() => {
                  const win = frame.current?.contentWindow;
                  if (!win) return;
                  if (colPageRef.current >= colPagesRef.current - 1) {
                    if (page + 1 < chapters.length) onPageRef.current?.(page + 1);
                    return;
                  }
                  scrollToColumn(win, colPageRef.current + 1);
                }}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>
        {toc.length > 0 && (
          <details className="epub-toc">
            <summary>{t("Table of contents")}</summary>
            <nav aria-label={t("EPUB table of contents")}>
              <ol>
                {toc.map((entry, index) => (
                  <li
                    key={index}
                    style={{ marginLeft: Math.min(3, entry.depth) * 12 }}
                  >
                    <button
                      type="button"
                      className="text-button"
                      aria-current={
                        entry.spineIndex === chapterIndex ? "page" : undefined
                      }
                      onClick={() => {
                        if (entry.spineIndex !== page)
                          onPageRef.current?.(entry.spineIndex);
                      }}
                    >
                      {entry.title}
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
          </details>
        )}
        <div className="epub-frame-wrap">
          {!chapter && chapterLoading?.index === chapterIndex && (
            <div
              className="epub-chapter-loading"
              role="status"
              aria-live="polite"
            >
              <span className="reader-spinner" aria-hidden="true" />
              <span>
                {chapterLoading.progress > 0
                  ? t("Loading chapter {chapter} of {total} · {progress}%", {
                      chapter: chapterIndex + 1,
                      total: chapters.length,
                      progress: Math.round(chapterLoading.progress * 100),
                    })
                  : t("Loading chapter {chapter} of {total}…", {
                      chapter: chapterIndex + 1,
                      total: chapters.length,
                    })}
              </span>
            </div>
          )}
          {chapterError && (
            <div className="epub-chapter-error reader-notice" role="alert">
              <p>{chapterError}</p>
              <button
                type="button"
                className="button"
                onClick={() => {
                  setChapterError("");
                  setChapterLoading({ index: chapterIndex, progress: 0 });
                  void ensureChapter(chapterIndex, (loaded, total) => {
                    setChapterLoading({
                      index: chapterIndex,
                      progress: total > 0 ? loaded / total : 0,
                    });
                  })
                    .then(() =>
                      setChapterLoading((previous) =>
                        previous?.index === chapterIndex ? null : previous,
                      ),
                    )
                    .catch((error: Error) => {
                      setChapterLoading((previous) =>
                        previous?.index === chapterIndex ? null : previous,
                      );
                      setChapterError(
                        error?.message ||
                          t("This chapter could not be loaded."),
                      );
                    });
                }}
              >
                {t("Retry chapter")}
              </button>
            </div>
          )}
          {chapter && (
          <iframe
            title={chapter?.title || t("EPUB chapter")}
            sandbox="allow-same-origin"
            srcDoc={frameMarkup}
            ref={frame}
            onLoad={(e) => {
              const win = e.currentTarget.contentWindow;
              if (!win) return;
              const doc = win.document;
              applyStyles(win);
              bindFrame(win);
              if (layout === "pages") {
                colPageRef.current = 0;
                measureColumns(win, true);
              } else {
                const span = Math.max(
                  1,
                  doc.documentElement.scrollHeight - win.innerHeight,
                );
                const restore =
                  entry?.position?.page === page
                    ? entry.position.scroll || 0
                    : 0;
                win.scrollTo(0, restore);
                // Writing on open also migrates a numeric-only position lazily.
                writeAnchor(restore, span);
              }
              decorate();
            }}
          />
          )}
          {footnote && (
            <div
              className="epub-footnote-popover"
              role="dialog"
              aria-label={t("Footnote")}
              tabIndex={-1}
            >
              <header>
                <strong>{footnote.label}</strong>
                <button
                  className="icon-button"
                  aria-label={t("Close footnote")}
                  onClick={() => setFootnote(null)}
                >
                  <X size={15} />
                </button>
              </header>
              <div
                className="epub-footnote-body"
                dangerouslySetInnerHTML={{
                  __html: DOMPurify.sanitize(footnote.html),
                }}
              />
            </div>
          )}
          {(selectionText || lookup) && !footnote && (
            <div
              className="epub-footnote-popover epub-lookup-popover"
              role="dialog"
              aria-label={t("Word lookup")}
              tabIndex={-1}
            >
              <header>
                <strong>
                  {lookup || selectionText.slice(0, 72)}
                  {!lookup && selectionText.length > 72 ? "…" : ""}
                </strong>
                <button
                  className="icon-button"
                  aria-label={t("Close lookup")}
                  onClick={() => {
                    setLookup("");
                    setSelectionText("");
                    setSelectionNote("");
                  }}
                >
                  <X size={15} />
                </button>
              </header>
              {selectionText && (
                <>
                  <div className="row epub-selection-actions">
                    <button
                      className="button"
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(selectionText)
                          .then(() => {
                            setSelectionText("");
                            setLookup("");
                            app.toast(t("Selection copied to your clipboard."));
                          })
                          .catch(() =>
                            app.toast(t("Could not copy the selection.")),
                          );
                      }}
                    >
                      <Copy size={14} /> {t("Copy passage")}
                    </button>
                    <button
                      className="button primary"
                      onClick={() =>
                        saveSelectionAnnotation("highlight", "")
                      }
                    >
                      {t("Highlight")}
                    </button>
                  </div>
                  <label className="epub-selection-note">
                    <span>{t("Note on this passage")}</span>
                    <textarea
                      aria-label={t("Passage note")}
                      rows={2}
                      maxLength={4000}
                      value={selectionNote}
                      onChange={(e) => setSelectionNote(e.target.value)}
                      placeholder={t("What stayed with you?")}
                    />
                  </label>
                  <button
                    className="button"
                    disabled={!selectionNote.trim()}
                    onClick={() =>
                      saveSelectionAnnotation("note", selectionNote.trim())
                    }
                  >
                    {t("Save note")}
                  </button>
                </>
              )}
              {lookup && (
                <div className="row">
                  <button
                    className="button"
                    onClick={() => {
                      void navigator.clipboard
                        ?.writeText(lookup)
                        .then(() => setLookup(""))
                        .catch(() => {});
                    }}
                  >
                    <Copy size={14} /> {t("Copy word")}
                  </button>
                  <a
                    className="button"
                    href={
                      "https://en.wiktionary.org/wiki/Special:Search?search=" +
                      encodeURIComponent(lookup)
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t("Dictionary")}
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {prepared && (
        <div className="epub-prep" aria-hidden="true">
          <iframe
            className="epub-prep-frame"
            title={t("Preparing next EPUB chapter")}
            tabIndex={-1}
            sandbox="allow-same-origin"
            srcDoc={prepared.doc}
          />
        </div>
      )}
    </>
  );
}
