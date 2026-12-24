/**
 * Lazy EPUB loader: reads only the ZIP central directory, package manifest and
 * TOC (EPUB 3 nav or EPUB 2 NCX) up front. Spine chapters are inflated,
 * sanitized and image-blobbed on demand with streaming decompression progress.
 */
import DOMPurify from "dompurify";
import { unpackAsync } from "../archive";
import { openZipBlob, type StreamingZipArchive } from "./streaming-zip";
import {
  findNavItem,
  mapTocToSpine,
  parseEpubNav,
  parseEpubNcx,
} from "./epub-toc";

export interface EpubChapter {
  /** Manifest id of the spine entry: stable across text-only revisions. */
  spineId: string;
  title: string;
  html: string;
  language: string;
  footnotes?: Record<string, string>;
  fixedLayout?: boolean;
  vertical?: boolean;
  viewportWidth?: number;
  viewportHeight?: number;
  /** Archive-relative document path. */
  href?: string;
  /** True once bytes were inflated, parsed and sanitized. */
  loaded?: boolean;
}

export interface EpubTocViewEntry {
  title: string;
  spineIndex: number;
  depth: number;
}

export interface OpenEpubResult {
  chapters: EpubChapter[];
  toc: EpubTocViewEntry[];
  loadChapter: (
    index: number,
    onProgress?: (loaded: number, total: number) => void,
  ) => Promise<EpubChapter>;
  dispose: () => void;
}

const CHAPTER_LIMIT = 2 * 1024 * 1024;

export async function openEpubDocument(
  blob: Blob,
  options: { onProgress?: (loaded: number, total: number) => void } = {},
): Promise<OpenEpubResult> {
  let archive: StreamingZipArchive | null = null;
  let files: Record<string, Uint8Array> | null = null;
  if (typeof DecompressionStream !== "undefined") {
    try {
      archive = await openZipBlob(blob);
    } catch {
      archive = null;
    }
  }
  if (!archive)
    files = await unpackAsync(new Uint8Array(await blob.arrayBuffer()));
  options.onProgress?.(1, 3);
  const readBytes = async (
    name: string,
    maxBytes = CHAPTER_LIMIT,
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<Uint8Array> => {
    if (archive) {
      if (!archive.has(name))
        throw new Error("Missing or oversized EPUB chapter.");
      const info = archive.info(name);
      if (info && info.uncompressedSize > maxBytes)
        throw new Error("Missing or oversized EPUB chapter.");
      const bytes = await archive.read(name, onProgress);
      if (bytes.length > maxBytes)
        throw new Error("Missing or oversized EPUB chapter.");
      return bytes;
    }
    const bytes = files?.[name];
    if (!bytes || bytes.length > maxBytes)
      throw new Error("Missing or oversized EPUB chapter.");
    onProgress?.(bytes.length, bytes.length);
    return bytes;
  };
  const readText = async (name: string, maxBytes = CHAPTER_LIMIT) =>
    new TextDecoder().decode(await readBytes(name, maxBytes));
  const xml = (text: string) => {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.querySelector("parsererror"))
      throw new Error("This EPUB contains invalid XML.");
    return doc;
  };
  const decodeMaybe = async (name: string) =>
    new TextDecoder().decode(await readBytes(name, 4 * 1024 * 1024));
  const containerText = await decodeMaybe("META-INF/container.xml");
  const packageName = xml(containerText)
    .querySelector("rootfile")
    ?.getAttribute("full-path");
  if (!packageName) throw new Error("This file has no EPUB package.");
  const root = packageName.slice(0, packageName.lastIndexOf("/") + 1);
  const pkg = xml(await readText(packageName));
  const manifest = new Map<
    string,
    { href: string; properties: string; mediaType: string }
  >();
  for (const item of Array.from(pkg.querySelectorAll("manifest item"))) {
    const id = item.getAttribute("id");
    const href = item.getAttribute("href");
    if (!id || !href) continue;
    manifest.set(id, {
      href,
      properties: item.getAttribute("properties") || "",
      mediaType: item.getAttribute("media-type") || "",
    });
  }
  const fixedPackage =
    /pre-paginated/i.test(
      pkg.querySelector('meta[property="rendition:layout"]')?.textContent || "",
    ) ||
    /true/i.test(
      pkg.querySelector('meta[name="fixed-layout"]')?.getAttribute("content") ||
        "",
    );
  const resolve = (name: string, base: string) =>
    decodeURIComponent(
      new URL(name, "https://epub.invalid/" + base).pathname.slice(1),
    );
  const spineElement = pkg.querySelector("spine");
  const spineRefs = Array.from(pkg.querySelectorAll("spine itemref"));
  if (!spineRefs.length) throw new Error("No readable chapters in this EPUB.");
  const spineIds = spineRefs.map(
    (ref, index) => ref.getAttribute("idref") || "spine-" + index,
  );
  const spinePaths = spineRefs.map((ref, index) => {
    const item = manifest.get(ref.getAttribute("idref") || "");
    if (!item?.href) throw new Error("Missing EPUB spine entry.");
    return resolve(item.href, root + "_");
  });
  const defaultLanguage =
    [
      pkg.getElementsByTagNameNS("*", "language")[0]?.textContent,
      "en",
    ].find((v) => v && /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(v.trim())) ||
    "en";
  options.onProgress?.(2, 3);
  // Table of contents: EPUB 3 nav first, EPUB 2 NCX fallback.
  let tocEntries: ReturnType<typeof mapTocToSpine> = [];
  const navHref = findNavItem(Array.from(manifest.values()));
  if (navHref) {
    try {
      const navPath = resolve(navHref, root + "_");
      const text = await decodeMaybe(navPath);
      tocEntries = mapTocToSpine(parseEpubNav(text, navPath), spinePaths);
    } catch {}
  }
  if (!tocEntries.length) {
    const ncxId = spineElement?.getAttribute("toc");
    const ncxItem =
      (ncxId ? manifest.get(ncxId) : undefined) ||
      Array.from(manifest.values()).find((item) =>
        /application\/x-dtbncx\+xml/i.test(item.mediaType),
      );
    if (ncxItem) {
      try {
        const ncxPath = resolve(ncxItem.href, root + "_");
        const text = await decodeMaybe(ncxPath);
        tocEntries = mapTocToSpine(parseEpubNcx(text, ncxPath), spinePaths);
      } catch {}
    }
  }
  const tocBySpine = new Map<number, string>();
  const toc: EpubTocViewEntry[] = [];
  for (const entry of tocEntries) {
    if (!tocBySpine.has(entry.spineIndex))
      tocBySpine.set(entry.spineIndex, entry.title);
    toc.push({
      title: entry.title,
      spineIndex: entry.spineIndex,
      depth: entry.depth,
    });
  }
  const chapters: EpubChapter[] = spineRefs.map((ref, index) => {
    const item = manifest.get(ref.getAttribute("idref") || "");
    const fixedLayout =
      fixedPackage ||
      /pre-paginated/i.test(item?.properties || "") ||
      /pre-paginated/i.test(ref.getAttribute("properties") || "");
    return {
      spineId: spineIds[index],
      title: tocBySpine.get(index) || "Chapter " + (index + 1),
      html: "",
      language: defaultLanguage,
      href: spinePaths[index],
      loaded: false,
      ...(fixedLayout ? { fixedLayout: true } : {}),
    };
  });
  const urls: string[] = [];
  const loadedCache = new Map<number, Promise<EpubChapter>>();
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
  const hasEntry = (name: string) =>
    archive ? archive.has(name) : Boolean(files && files[name]);
  const parseChapter = async (
    index: number,
    sourceHtml: string,
  ): Promise<EpubChapter> => {
    const ref = spineRefs[index];
    const item = manifest.get(ref.getAttribute("idref") || "");
    const name = spinePaths[index];
    const doc = new DOMParser().parseFromString(sourceHtml, "text/html");
    const viewportMeta =
      doc.querySelector('meta[name="viewport"]')?.getAttribute("content") || "";
    const viewportWidth = Number(
      /(?:^|[,\s])width\s*=\s*(\d+(?:\.\d+)?)/i.exec(viewportMeta)?.[1] || 0,
    );
    const viewportHeight = Number(
      /(?:^|[,\s])height\s*=\s*(\d+(?:\.\d+)?)/i.exec(viewportMeta)?.[1] || 0,
    );
    const fixedLayout =
      fixedPackage ||
      /pre-paginated/i.test(item?.properties || "") ||
      /pre-paginated/i.test(ref.getAttribute("properties") || "") ||
      (viewportWidth > 0 &&
        viewportHeight > 0 &&
        /width\s*=\s*\d/i.test(viewportMeta));
    for (const img of Array.from(doc.querySelectorAll("img, image"))) {
      const src =
        img.getAttribute("src") ||
        img.getAttribute("href") ||
        img.getAttribute("xlink:href");
      if (!src) {
        img.remove();
        continue;
      }
      const imagePath = resolve(src, name);
      if (
        !hasEntry(imagePath) ||
        !/\.(?:png|jpe?g|gif|webp|svg)$/i.test(imagePath)
      ) {
        img.remove();
        continue;
      }
      const vector = /\.svg$/i.test(imagePath);
      if (vector) {
        const svgText = new TextDecoder().decode(
          await readBytes(imagePath, 8 * 1024 * 1024),
        );
        const image = DOMPurify.sanitize(svgText, {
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
        });
        const url = URL.createObjectURL(
          new Blob([image], { type: "image/svg+xml" }),
        );
        urls.push(url);
        if (img.localName === "image") {
          const cover = doc.createElement("img");
          cover.src = url;
          cover.alt =
            img.closest("svg")?.querySelector("title")?.textContent ||
            "Book illustration";
          (img.closest("svg") || img).replaceWith(cover);
        } else img.setAttribute("src", url);
        continue;
      }
      const bytes = await readBytes(imagePath, 24 * 1024 * 1024);
      const mime = /\.png$/i.test(imagePath)
        ? "image/png"
        : /\.webp$/i.test(imagePath)
          ? "image/webp"
          : /\.gif$/i.test(imagePath)
            ? "image/gif"
            : "image/jpeg";
      const url = URL.createObjectURL(
        new Blob([bytes as BlobPart], { type: mime }),
      );
      urls.push(url);
      if (img.localName === "image") {
        const cover = doc.createElement("img");
        cover.src = url;
        cover.alt =
          img.closest("svg")?.querySelector("title")?.textContent ||
          "Book illustration";
        (img.closest("svg") || img).replaceWith(cover);
      } else img.setAttribute("src", url);
    }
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
    for (const anchor of Array.from(doc.querySelectorAll("a[href]"))) {
      const rawHref = anchor.getAttribute("href") || "";
      if (!rawHref.includes("#")) continue;
      const [filePart, fragment] = rawHref.split("#");
      if (filePart && resolve(filePart, name) !== name) continue;
      const targetId = decodeURIComponent(fragment || "");
      if (!targetId) continue;
      const target = doc.getElementById(targetId);
      if (!target) continue;
      const isNote =
        footnoteRef.test(attributeTypes(anchor)) ||
        anchor.closest("sup") !== null ||
        footnoteRef.test(attributeTypes(target));
      if (!isNote) continue;
      const safeId = targetId.replace(/[^\w-]/g, "_");
      if (!footnotes[safeId]) {
        footnotes[safeId] = DOMPurify.sanitize(
          target.innerHTML,
          bodySanitize,
        );
      }
      anchor.setAttribute("data-footnote-id", safeId);
      anchor.setAttribute("role", "doc-noteref");
    }
    const html = DOMPurify.sanitize(doc.body.innerHTML, bodySanitize);
    const language =
      [
        doc.documentElement.getAttribute("lang"),
        doc.documentElement.getAttribute("xml:lang"),
        defaultLanguage,
      ].find(
        (v) => v && /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(v),
      ) || "en";
    const vertical =
      /writing-mode\s*:\s*vertical|vertical-rl|tategaki/i.test(sourceHtml) ||
      /^(?:ja|zh|ko)(?:-|$)/i.test(language);
    const chapter: EpubChapter = {
      spineId: spineIds[index],
      title:
        doc.querySelector("h1,h2,title")?.textContent?.slice(0, 160) ||
        chapters[index]?.title ||
        "Chapter " + (index + 1),
      html,
      language,
      footnotes,
      href: name,
      loaded: true,
      ...(fixedLayout
        ? {
            fixedLayout: true,
            ...(viewportWidth > 0 ? { viewportWidth } : {}),
            ...(viewportHeight > 0 ? { viewportHeight } : {}),
          }
        : {}),
      ...(vertical ? { vertical: true } : {}),
    };
    chapters[index] = chapter;
    return chapter;
  };
  async function loadChapter(
    index: number,
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<EpubChapter> {
    if (index < 0 || index >= chapters.length)
      throw new Error("No readable chapters in this EPUB.");
    if (chapters[index]?.loaded) {
      onProgress?.(1, 1);
      return chapters[index];
    }
    const pending = loadedCache.get(index);
    if (pending) return pending;
    const task = (async () => {
      const bytes = await readBytes(spinePaths[index], CHAPTER_LIMIT, onProgress);
      return parseChapter(index, new TextDecoder().decode(bytes));
    })();
    loadedCache.set(index, task);
    try {
      return await task;
    } catch (error) {
      loadedCache.delete(index);
      throw error;
    }
  }
  function dispose() {
    urls.splice(0).forEach((url) => URL.revokeObjectURL(url));
  }
  options.onProgress?.(3, 3);
  return { chapters, toc, loadChapter, dispose };
}
