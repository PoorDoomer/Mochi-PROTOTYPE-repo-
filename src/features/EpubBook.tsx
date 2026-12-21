import { useEffect, useMemo, useState, useRef } from "react";
import DOMPurify from "dompurify";
import { unpackAsync } from "../core/archive";
import { useApp } from "../core/Store";
import {
  acceptedPage,
  anchorById,
  chapterText,
  createEpubAnchor,
  resolveAnchor,
  saveAnchor,
  type AnchorCandidate,
} from "../core/anchors";
import type { AnchorRef } from "../core/types";
export interface EpubChapter {
  /** Manifest id of the spine entry: stable across text-only revisions. */
  spineId: string;
  title: string;
  html: string;
  language: string;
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
      i.getAttribute("href"),
    ]),
  );
  const urls: string[] = [];
  const resolve = (name: string, base: string) =>
    decodeURIComponent(
      new URL(name, "https://epub.invalid/" + base).pathname.slice(1),
    );
  const chapters = Array.from(pkg.querySelectorAll("spine itemref")).map(
    (ref, index) => {
      const href = items.get(ref.getAttribute("idref"));
      if (!href) throw new Error("Missing EPUB spine entry.");
      const name = resolve(href, root + "_");
      const doc = new DOMParser().parseFromString(decode(name), "text/html");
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
      const html = DOMPurify.sanitize(doc.body.innerHTML, {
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
      });
      return {
        spineId: ref.getAttribute("idref") || "spine-" + index,
        title:
          doc.querySelector("h1,h2,title")?.textContent?.slice(0, 160) ||
          "Chapter " + (index + 1),
        html,
        language:
          [
            doc.documentElement.getAttribute("lang"),
            doc.documentElement.getAttribute("xml:lang"),
            pkg.getElementsByTagNameNS("*", "language")[0]?.textContent,
          ].find((v) => v && /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(v)) ||
          "en",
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
}: {
  chapters: EpubChapter[];
  page: number;
  font: number;
  mediaId: string;
  onPage?: (page: number) => void;
}) {
  const app = useApp();
  const frame = useRef<HTMLIFrameElement>(null),
    lastScroll = useRef(0),
    resolved = useRef(false);
  const entry = app.entries.find((e) => e.media.id === mediaId);
  const [pending, setPending] = useState<{
    candidates: AnchorCandidate[];
    reason: string;
  } | null>(null);
  const chapter = chapters[Math.min(page, chapters.length - 1)];
  const escape = (s: string) =>
    s.replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c]!,
    );
  const document = useMemo(
    () =>
      `<!doctype html><html lang="${chapter?.language || "en"}"><head><title>${escape(chapter?.title || "EPUB chapter")}</title><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src blob:; style-src 'unsafe-inline'"><style>*{box-sizing:border-box}html{background:#fffdf9}body{font:${font}px/${app.prefs.readingLineHeight} ${app.prefs.readingFont === "serif" ? "Georgia,serif" : "system-ui,sans-serif"};max-width:${app.prefs.readingWidth}px;margin:0 auto;padding:32px clamp(20px,5vw,56px) 72px;color:#33292d;background:#fffdf9;overflow-wrap:anywhere;letter-spacing:${app.prefs.readingFont === "dyslexic" ? ".06em" : "normal"};-webkit-font-smoothing:antialiased}p{margin:0 0 1.05em}h1,h2,h3{line-height:1.25;letter-spacing:-.02em;margin:0 0 .6em;color:#2a2125}h1{font-size:1.7em}h2{font-size:1.35em}img{max-width:100%;height:auto;border-radius:8px}blockquote{margin:1.2em 0;padding:.2em 0 .2em 1em;border-left:3px solid #cf8fa9;color:#5a4e54}mark{background:#ffe6a1;color:inherit;border-radius:3px;padding:0 .08em}a{color:#8a4765}@media (max-width:520px){body{padding:24px 20px 64px}}</style></head><body><main>${chapter?.html || ""}</main></body></html>`,
    [
      chapter,
      font,
      app.prefs.readingLineHeight,
      app.prefs.readingFont,
      app.prefs.readingWidth,
    ],
  );
  function decorate() {
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    doc
      .querySelectorAll("mark[data-mochi]")
      .forEach((m) => m.replaceWith(...m.childNodes));
    doc.body.normalize();
    for (const a of app.workspace.annotations.filter(
      (a) =>
        a.mediaId === mediaId &&
        a.page === page &&
        a.kind === "highlight" &&
        a.quote,
    )) {
      const index = doc.body.textContent?.indexOf(a.quote) ?? -1;
      if (index < 0) continue;
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT),
        nodes: { node: Node; start: number; end: number }[] = [];
      let n: Node | null,
        offset = 0;
      while ((n = walker.nextNode())) {
        const end = offset + (n.textContent?.length || 0);
        if (end > index && offset < index + a.quote.length)
          nodes.push({
            node: n,
            start: Math.max(0, index - offset),
            end: Math.min(end - offset, index + a.quote.length - offset),
          });
        offset = end;
      }
      for (const x of nodes.reverse()) {
        const range = doc.createRange();
        range.setStart(x.node, x.start);
        range.setEnd(x.node, x.end);
        const mark = doc.createElement("mark");
        mark.dataset.mochi = a.id;
        range.surroundContents(mark);
      }
    }
  }
  const plain = useMemo(() => chapters.map((c) => chapterText(c.html)), [chapters]);
  const writeAnchor = (scroll: number, span: number) => {
    const text = plain[page] || "";
    const spineId = chapters[page]?.spineId || "spine-" + page;
    const anchor = text
      ? createEpubAnchor({
          mediaId,
          spineId,
          chapterIndex: page,
          textOffset: Math.round(
            (span > 0 ? Math.min(1, Math.max(0, scroll / span)) : 0) *
              text.length,
          ),
          text,
        })
      : // A chapter with no text still records where the reader is.
        createEpubAnchor({
          mediaId,
          spineId,
          chapterIndex: page,
          textOffset: 0,
          text: (chapter?.title || "") + " " + spineId,
        });
    const ref: AnchorRef = saveAnchor(anchor);
    app.update(mediaId, {
      position: { kind: "file", page, scroll, anchor: ref },
    });
  };
  useEffect(() => {
    resolved.current = false;
    setPending(null);
  }, [mediaId, chapters.length]);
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
    if (next !== savedPage && next >= 0 && next < chapters.length) onPage?.(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plain, mediaId, chapters.length]);
  useEffect(() => {
    decorate();
  }, [app.workspace.annotations, page]);
  return (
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
                  onPage?.(candidate.page);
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
      <iframe
        title={chapter?.title || "EPUB chapter"}
        sandbox="allow-same-origin"
        srcDoc={document}
        ref={frame}
        onLoad={(e) => {
          const win = e.currentTarget.contentWindow;
          if (!win) return;
          const doc = win.document;
          const span = Math.max(
            1,
            doc.documentElement.scrollHeight - win.innerHeight,
          );
          const restore =
            entry?.position?.page === page ? entry.position.scroll || 0 : 0;
          win.scrollTo(0, restore);
          // Writing on open also migrates a numeric-only position lazily.
          writeAnchor(restore, span);
          const save = () => {
            if (performance.now() - lastScroll.current < 1000) return;
            lastScroll.current = performance.now();
            writeAnchor(win.scrollY, span);
          };
          win.addEventListener("scroll", save, { passive: true });
          decorate();
        }}
      />
    </div>
  );
}
