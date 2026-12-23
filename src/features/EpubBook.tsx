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
import { unpackAsync } from "../core/archive";
import { useApp } from "../core/Store";
import { buildEpubCfi } from "../core/reader/epub-cfi";
import {
  epubColumnPageCount,
  epubFontFamily,
  epubSearchMatches,
} from "../core/reader-formats";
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

export interface EpubChapter {
  /** Manifest id of the spine entry: stable across text-only revisions. */
  spineId: string;
  title: string;
  html: string;
  language: string;
  /** Sanitized internal footnote markup keyed by a safe data id. */
  footnotes?: Record<string, string>;
  /** EPUB Fixed-Layout (pre-paginated) chapter metadata. */
  fixedLayout?: boolean;
  vertical?: boolean;
  viewportWidth?: number;
  viewportHeight?: number;
}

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

function buildEpubDocument(chapter?: EpubChapter) {
  const title = escapeHtml(chapter?.title || "EPUB chapter");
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
): Promise<{ chapters: EpubChapter[]; dispose: () => void }> {
  const files = await unpackAsync(new Uint8Array(await blob.arrayBuffer()));
  const decode = (name: string) => {
    if (!files[name] || files[name].length > 2 * 1024 * 1024)
      throw new Error("Missing or oversized EPUB chapter.");
    return new TextDecoder().decode(files[name]);
  };
  const xml = (text: string) => {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.querySelector("parsererror"))
      throw new Error("This EPUB contains invalid XML.");
    return doc;
  };
  const packageName = xml(decode("META-INF/container.xml"))
    .querySelector("rootfile")
    ?.getAttribute("full-path");
  if (!packageName) throw new Error("This file has no EPUB package.");
  const root = packageName.slice(0, packageName.lastIndexOf("/") + 1);
  const pkg = xml(decode(packageName));
  const items = new Map(
    Array.from(pkg.querySelectorAll("manifest item")).map((i) => [
      i.getAttribute("id"),
      {
        href: i.getAttribute("href"),
        properties: i.getAttribute("properties") || "",
      },
    ]),
  );
  const fixedPackage =
    /pre-paginated/i.test(
      pkg.querySelector('meta[property="rendition:layout"]')?.textContent || "",
    ) ||
    /true/i.test(
      pkg.querySelector('meta[name="fixed-layout"]')?.getAttribute("content") ||
        "",
    );
  const urls: string[] = [];
  const resolve = (name: string, base: string) =>
    decodeURIComponent(
      new URL(name, "https://epub.invalid/" + base).pathname.slice(1),
    );
  const bodySanitize = {
    ADD_URI_SAFE_ATTR: ["src"],
    FORBID_TAGS: [
      "script",
      "style",
      "iframe",
      "form",
      "input",
      "object",
      "embed",
      "svg",
      "math",
      "link",
    ],
    FORBID_ATTR: ["style", "href", "srcset"],
  };
  const chapters = Array.from(pkg.querySelectorAll("spine itemref")).map(
    (ref, index) => {
      const manifestItem = items.get(ref.getAttribute("idref"));
      const href = manifestItem?.href;
      if (!href) throw new Error("Missing EPUB spine entry.");
      const name = resolve(href, root + "_");
      const sourceHtml = decode(name);
      const doc = new DOMParser().parseFromString(sourceHtml, "text/html");
      const viewportMeta =
        doc.querySelector('meta[name="viewport"]')?.getAttribute("content") ||
        "";
      const viewportWidth = Number(
        /(?:^|[,\s])width\s*=\s*(\d+(?:\.\d+)?)/i.exec(viewportMeta)?.[1] || 0,
      );
      const viewportHeight = Number(
        /(?:^|[,\s])height\s*=\s*(\d+(?:\.\d+)?)/i.exec(viewportMeta)?.[1] || 0,
      );
      const fixedLayout =
        fixedPackage ||
        /pre-paginated/i.test(manifestItem?.properties || "") ||
        /pre-paginated/i.test(ref.getAttribute("properties") || "") ||
        (viewportWidth > 0 &&
          viewportHeight > 0 &&
          /width\s*=\s*\d/i.test(viewportMeta));
      doc.querySelectorAll("img, image").forEach((img) => {
        const src =
          img.getAttribute("src") ||
          img.getAttribute("href") ||
          img.getAttribute("xlink:href");
        if (!src) return img.remove();
        const imagePath = resolve(src, name);
        if (
          !files[imagePath] ||
          !/\.(?:png|jpe?g|gif|webp|svg)$/i.test(imagePath)
        )
          return img.remove();
        const vector = /\.svg$/i.test(imagePath);
        // SVG illustrations remain image documents, never inline HTML. Strip
        // references, scripting, CSS and animation before issuing their blob.
        const image = vector
          ? DOMPurify.sanitize(decode(imagePath), {
              USE_PROFILES: { svg: true },
              FORBID_TAGS: [
                "script",
                "foreignObject",
                "style",
                "animate",
                "animateMotion",
                "animateTransform",
                "set",
                "image",
                "use",
                "a",
              ],
              FORBID_ATTR: ["style", "href", "xlink:href"],
              ALLOW_DATA_ATTR: false,
            })
          : (files[imagePath] as BlobPart);
        const mime = vector
          ? "image/svg+xml"
          : /\.png$/i.test(imagePath)
            ? "image/png"
            : /\.webp$/i.test(imagePath)
              ? "image/webp"
              : /\.gif$/i.test(imagePath)
                ? "image/gif"
                : "image/jpeg";
        const url = URL.createObjectURL(new Blob([image], { type: mime }));
        urls.push(url);
        // EPUB covers commonly wrap a raster <image> in SVG. Keep the safe
        // archive-backed image without admitting SVG's executable surface.
        if (img.localName === "image") {
          const cover = doc.createElement("img");
          cover.src = url;
          cover.alt =
            img.closest("svg")?.querySelector("title")?.textContent ||
            "Book illustration";
          (img.closest("svg") || img).replaceWith(cover);
        } else img.setAttribute("src", url);
      });
      const footnotes: Record<string, string> = {};
      const attributeTypes = (node: Element) =>
        Array.from(node.attributes)
          .filter((attribute) => {
            const key = attribute.name.toLowerCase();
            return key.endsWith("type") || key === "role";
          })
          .map((attribute) => attribute.value)
          .join(" ")
          .toLowerCase();
      const footnoteRef = /noteref|doc-noteref|footnote|endnote|rearnote/;
      doc.querySelectorAll("a[href]").forEach((anchor) => {
        const rawHref = anchor.getAttribute("href") || "";
        if (!rawHref.includes("#")) return;
        const [filePart, fragment] = rawHref.split("#");
        if (
          filePart &&
          resolve(filePart, name) !== name
        )
          return;
        const targetId = decodeURIComponent(fragment || "");
        if (!targetId) return;
        const target = doc.getElementById(targetId);
        if (!target) return;
        const isNote =
          footnoteRef.test(attributeTypes(anchor)) ||
          anchor.closest("sup") !== null ||
          footnoteRef.test(attributeTypes(target));
        if (!isNote) return;
        const safeId = targetId.replace(/[^\w-]/g, "_");
        if (!footnotes[safeId]) {
          footnotes[safeId] = DOMPurify.sanitize(
            target.innerHTML,
            bodySanitize,
          );
        }
        anchor.setAttribute("data-footnote-id", safeId);
        anchor.setAttribute("role", "doc-noteref");
      });
      const html = DOMPurify.sanitize(doc.body.innerHTML, bodySanitize);
      const language =
        [
          doc.documentElement.getAttribute("lang"),
          doc.documentElement.getAttribute("xml:lang"),
          pkg.getElementsByTagNameNS("*", "language")[0]?.textContent,
        ].find((v) => v && /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(v)) ||
        "en";
      const vertical =
        /writing-mode\s*:\s*vertical|vertical-rl|tategaki/i.test(sourceHtml) ||
        /^(?:ja|zh|ko)(?:-|$)/i.test(language);
      return {
        spineId: ref.getAttribute("idref") || "spine-" + index,
        title:
          doc.querySelector("h1,h2,title")?.textContent?.slice(0, 160) ||
          "Chapter " + (index + 1),
        html,
        language,
        footnotes,
        ...(fixedLayout
          ? {
              fixedLayout: true,
              ...(viewportWidth > 0 ? { viewportWidth } : {}),
              ...(viewportHeight > 0 ? { viewportHeight } : {}),
            }
          : {}),
        ...(vertical ? { vertical: true } : {}),
      };
    },
  );
  if (!chapters.length) throw new Error("No readable chapters in this EPUB.");
  return { chapters, dispose: () => urls.forEach(URL.revokeObjectURL) };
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
}) {
  const app = useApp();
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
  const [speech, setSpeech] = useState<"idle" | "playing" | "paused">("idle");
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
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  useEffect(() => {
    try {
      localStorage.setItem("mochi.epub.theme", epubTheme);
    } catch {}
  }, [epubTheme]);
  const chapter = chapters[Math.min(page, chapters.length - 1)];
  const frameMarkup = useMemo(
    () => buildEpubDocument(chapter),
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
  const plain = useMemo(() => chapters.map((c) => chapterText(c.html)), [chapters]);
  const matches = useMemo(
    () => epubSearchMatches(plain, submitted),
    [plain, submitted],
  );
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
    utteranceRef.current = null;
    try {
      window.speechSynthesis?.cancel();
    } catch {}
    setSpeech("idle");
    clearSpeechMark();
  }

  function toggleSpeech() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const text = currentChapterText() || plain[page] || "";
    if (!text.trim()) return;
    if (speech === "playing") {
      window.speechSynthesis.pause();
      setSpeech("paused");
      return;
    }
    if (speech === "paused") {
      window.speechSynthesis.resume();
      setSpeech("playing");
      return;
    }
    if (typeof SpeechSynthesisUtterance === "undefined") return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = chapters[page]?.language || "en";
    utterance.onboundary = (event) => {
      if (utteranceRef.current !== utterance) return;
      highlightSpeech(event.charIndex || 0);
    };
    utterance.onend = () => {
      if (utteranceRef.current !== utterance) return;
      utteranceRef.current = null;
      setSpeech("idle");
      clearSpeechMark();
    };
    utterance.onerror = () => {
      if (utteranceRef.current !== utterance) return;
      utteranceRef.current = null;
      setSpeech("idle");
      clearSpeechMark();
    };
    utteranceRef.current = utterance;
    setSpeech("playing");
    window.speechSynthesis.speak(utterance);
  }

  useEffect(() => {
    return () => {
      utteranceRef.current = null;
      try {
        window.speechSynthesis?.cancel();
      } catch {}
    };
  }, [page, mediaId]);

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
            label: ref.textContent?.trim() || "Footnote",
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
        if (x < 0.22) {
          event.preventDefault();
          turnColumn(win, -1);
        } else if (x > 0.78) {
          event.preventDefault();
          turnColumn(win, 1);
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
      if (
        Math.abs(dx) > 56 &&
        Math.abs(dx) > Math.abs(dy) * 1.4 &&
        doc.documentElement.classList.contains("epub-pages")
      ) {
        event.preventDefault();
        turnColumn(win, dx < 0 ? 1 : -1);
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
    app.toast(kind === "highlight" ? "Highlight saved ♡" : "Note saved ♡");
  }

  useEffect(() => {
    resolved.current = false;
    setPending(null);
    setFootnote(null);
    setLookup("");
    selectionInfo.current = null;
    setSelectionText("");
    setSelectionNote("");
    setSpeech("idle");
    utteranceRef.current = null;
    try {
      window.speechSynthesis?.cancel();
    } catch {}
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
    if (resolved.current || !plain.length) return;
    resolved.current = true;
    const reference = entry?.position?.anchor;
    const savedPage = entry?.position?.page ?? page;
    if (!reference) {
      // Lazy migration: opening the file turns the numeric position that is
      // already saved into a durable anchor. Nothing is rewritten in bulk.
      writeAnchor(entry?.position?.scroll || 0, 1);
      return;
    }
    const anchor = anchorById(reference.id);
    if (!anchor || anchor.format !== "epub") return;
    const resolution = resolveAnchor(anchor, {
      format: "epub",
      chapters: plain.map((text, index) => ({
        spineId: chapters[index].spineId,
        text,
      })),
      page: savedPage,
    });
    if (resolution.needsApproval) {
      // Repeated passage: the reader chooses, nothing jumps on its own.
      setPending({ candidates: resolution.candidates, reason: resolution.reason });
      return;
    }
    const next = acceptedPage(resolution, savedPage);
    if (next !== savedPage && next >= 0 && next < chapters.length) onPageRef.current?.(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plain, mediaId, chapters.length]);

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
  // chapter turns already have a parsed document ready.
  useEffect(() => {
    setPrepared(null);
    if (page + 1 >= chapters.length) return;
    let cancel: (() => void) | undefined;
    const run = () => {
      const next = chapters[page + 1];
      setPrepared({ index: page + 1, doc: buildEpubDocument(next) });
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
    return () => cancel?.();
  }, [page, chapters]);

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    const term = search.trim();
    setSubmitted(term);
    setHitIndex(0);
    const found = epubSearchMatches(plain, term);
    if (!found.length) return;
    if (found[0].page !== page) onPageRef.current?.(found[0].page);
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
            aria-label="Choose where to continue"
          >
            <p>{pending.reason}</p>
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
                    "Chapter " + (candidate.page + 1)}
                </button>
              ))}
              <button className="button" onClick={() => setPending(null)}>
                Stay at saved position
              </button>
            </div>
          </div>
        )}
        <div className="epub-tools">
          <label className="epub-theme-picker">
            <span>Theme</span>
            <select
              aria-label="EPUB theme"
              value={epubTheme}
              onChange={(e) => setEpubTheme(e.target.value)}
            >
              <option value="auto">Match app</option>
              <option value="paper">Paper</option>
              <option value="sepia">Sepia</option>
              <option value="matcha">Matcha</option>
              <option value="midnight">Midnight</option>
              <option value="oled">OLED black</option>
            </select>
          </label>
          <form
            className="epub-search"
            role="search"
            onSubmit={submitSearch}
          >
            <input
              type="search"
              aria-label="Search in EPUB"
              placeholder="Search in this book"
              maxLength={80}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (!e.target.value.trim()) {
                  setSubmitted("");
                  setHitIndex(0);
                }
              }}
            />
            <button
              className="button"
              type="submit"
              disabled={!search.trim()}
            >
              <Search size={15} />
              Find
            </button>
          </form>
          {submitted && (
            <span className="epub-search-status" role="status">
              {matches.length
                ? `${chapters[displayedHit?.page ?? 0]?.title || "Chapter " + ((displayedHit?.page ?? 0) + 1)} · match ${hitIndex + 1} of ${matches.length}`
                : "No matches in this book"}
            </span>
          )}
          {matches.length > 1 && (
            <div className="epub-search-nav">
              <button
                className="button"
                aria-label="Previous EPUB match"
                onClick={() => goHit(hitIndex - 1)}
              >
                Previous
              </button>
              <button
                className="button"
                aria-label="Next EPUB match"
                onClick={() => goHit(hitIndex + 1)}
              >
                Next match
              </button>
            </div>
          )}
          {typeof window !== "undefined" &&
            "speechSynthesis" in window &&
            typeof SpeechSynthesisUtterance !== "undefined" && (
              <>
                <button
                  className="button epub-speak"
                  aria-label={
                    speech === "playing"
                      ? "Pause reading aloud"
                      : speech === "paused"
                        ? "Resume reading aloud"
                        : "Read chapter aloud"
                  }
                  onClick={toggleSpeech}
                >
                  {speech === "playing" ? (
                    <>
                      <Pause size={14} /> Pause
                    </>
                  ) : (
                    <>
                      <Play size={14} />{" "}
                      {speech === "paused" ? "Resume" : "Read aloud"}
                    </>
                  )}
                </button>
                {speech !== "idle" && (
                  <button
                    className="button"
                    aria-label="Stop reading aloud"
                    onClick={stopSpeech}
                  >
                    <Square size={14} /> Stop
                  </button>
                )}
              </>
            )}
          {layout === "pages" && (
            <div
              className="epub-page-bar"
              role="group"
              aria-label="EPUB pages"
            >
              <button
                className="icon-button"
                aria-label="Previous EPUB page"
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
                aria-label="Next EPUB page"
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
        <div className="epub-frame-wrap">
          <iframe
            title={chapter?.title || "EPUB chapter"}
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
          {footnote && (
            <div
              className="epub-footnote-popover"
              role="dialog"
              aria-label="Footnote"
              tabIndex={-1}
            >
              <header>
                <strong>{footnote.label}</strong>
                <button
                  className="icon-button"
                  aria-label="Close footnote"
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
              aria-label="Word lookup"
              tabIndex={-1}
            >
              <header>
                <strong>
                  {lookup || selectionText.slice(0, 72)}
                  {!lookup && selectionText.length > 72 ? "…" : ""}
                </strong>
                <button
                  className="icon-button"
                  aria-label="Close lookup"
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
                            app.toast("Selection copied to your clipboard.");
                          })
                          .catch(() =>
                            app.toast("Could not copy the selection."),
                          );
                      }}
                    >
                      <Copy size={14} /> Copy passage
                    </button>
                    <button
                      className="button primary"
                      onClick={() =>
                        saveSelectionAnnotation("highlight", "")
                      }
                    >
                      Highlight
                    </button>
                  </div>
                  <label className="epub-selection-note">
                    <span>Note on this passage</span>
                    <textarea
                      aria-label="Passage note"
                      rows={2}
                      maxLength={4000}
                      value={selectionNote}
                      onChange={(e) => setSelectionNote(e.target.value)}
                      placeholder="What stayed with you?"
                    />
                  </label>
                  <button
                    className="button"
                    disabled={!selectionNote.trim()}
                    onClick={() =>
                      saveSelectionAnnotation("note", selectionNote.trim())
                    }
                  >
                    Save note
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
                    <Copy size={14} /> Copy word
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
                    Dictionary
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
            title="Preparing next EPUB chapter"
            tabIndex={-1}
            sandbox="allow-same-origin"
            srcDoc={prepared.doc}
          />
        </div>
      )}
    </>
  );
}
