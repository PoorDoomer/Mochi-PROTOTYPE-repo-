import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  cachedMangaImage,
  cachedMangaImageMeta,
  mangaSources,
  mangaResource,
  resetMangaCachesForTests,
} from "../server/manga.mjs";
import { searchKitsu } from "../server/providers.mjs";
import { publicCatalog } from "../server/catalogs.mjs";

// Manual live validation for the reader image pipeline. Never part of unit
// tests: source availability is external and failures are reported per source.
const only = (process.env.MOCHI_PROBE_SOURCES || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const sources = mangaSources
  .map((s) => s.id)
  .filter((id) => !only.length || only.includes(id));
const QUERY = process.env.MOCHI_PROBE_QUERY || "one";

function sanitize(message) {
  return String(message ?? "")
    .replace(/https?:\/\/[^\s"'<>]+/g, (found) => {
      try {
        const u = new URL(found);
        return u.origin + u.pathname;
      } catch {
        return "[url]";
      }
    })
    .slice(0, 240);
}

async function timed(task) {
  const started = performance.now();
  try {
    const value = await task();
    return { value, ms: Math.round(performance.now() - started) };
  } catch (error) {
    return {
      error: sanitize(error instanceof Error ? error.message : error),
      ms: Math.round(performance.now() - started),
    };
  }
}

function imageSummary(url) {
  try {
    const u = new URL(url);
    return { host: u.hostname, extension: u.pathname.match(/\.[a-z\d]+$/i)?.[0] || "" };
  } catch {
    return { host: "", extension: "" };
  }
}

async function readBytes(response) {
  const bytes = new Uint8Array(await response.arrayBuffer());
  return {
    bytes: bytes.byteLength,
    type: response.headers.get("content-type") || "",
    width: Number(response.headers.get("x-image-width")) || undefined,
    height: Number(response.headers.get("x-image-height")) || undefined,
    magic: Array.from(bytes.subarray(0, 12))
      .map((b) => String.fromCharCode(b))
      .join(""),
  };
}

async function probeSource(source) {
  resetMangaCachesForTests();
  const result = { source };
  let items = [];
  let search;
  for (const q of [QUERY, ""]) {
    search = await timed(() => mangaResource(source, "search", { q }));
    if (search.value?.items?.length) {
      items = search.value.items;
      break;
    }
  }
  result.search = {
    ok: Boolean(items.length),
    count: items.length,
    ms: search?.ms,
    ...(search?.error ? { error: search.error } : {}),
  };
  if (!items.length) return result;

  const candidates = items.filter((m) => m?.sourceId).slice(0, 3);
  let picked;
  const rejections = [];
  for (const item of candidates) {
    const details = await timed(() =>
      mangaResource(source, "details", { id: item.sourceId }),
    );
    if (!details.value?.media) {
      rejections.push({ step: "details", error: details.error || "empty details" });
      continue;
    }
    const chapters = await timed(() =>
      mangaResource(source, "chapters", { id: item.sourceId }),
    );
    const list = chapters.value?.chapters || [];
    if (!list.length) {
      rejections.push({ step: "chapters", error: chapters.error || "no chapters" });
      continue;
    }
    for (const chapter of list.slice().reverse().slice(0, 2)) {
      const pages = await timed(() =>
        mangaResource(source, "pages", { id: chapter.id }),
      );
      if (pages.value?.pages?.length) {
        picked = { item, details, chapters, chapter, pages };
        break;
      }
      rejections.push({
        step: "pages",
        chapter: chapter.number,
        error: pages.error || "no pages",
      });
    }
    if (picked) break;
  }
  if (!picked) {
    result.error = "No readable chapter pages.";
    result.rejections = rejections;
    return result;
  }
  result.media = {
    id: picked.item.id,
    title: picked.item.title,
    coverWidth: picked.item.coverWidth,
    coverHeight: picked.item.coverHeight,
  };
  result.detailsMs = picked.details.ms;
  result.chapters = {
    count: picked.chapters.value.chapters.length,
    ms: picked.chapters.ms,
  };
  result.chapter = { number: picked.chapter.number, id: picked.chapter.id };
  result.pages = {
    count: picked.pages.value.pages.length,
    withDimensions: picked.pages.value.pages.filter(
      (p) => p.width && p.height,
    ).length,
    ms: picked.pages.ms,
  };
  const page = picked.pages.value.pages.find((p) => p?.url);
  if (!page) return result;
  result.image = imageSummary(page.url);

  const meta = await timed(() => cachedMangaImageMeta(page.url));
  result.meta = meta.error
    ? { error: meta.error, ms: meta.ms }
    : { ...meta.value, ms: meta.ms };

  const raw = await timed(async () => {
    const response = await cachedMangaImage(page.url);
    return readBytes(response);
  });
  result.raw = raw.error ? { error: raw.error, ms: raw.ms } : { ...raw.value, ms: raw.ms };

  for (const format of ["webp", "avif"]) {
    const transformed = await timed(async () => {
      const response = await cachedMangaImage(page.url, {
        width: 800,
        format,
      });
      return readBytes(response);
    });
    result[format] = transformed.error
      ? { error: transformed.error, ms: transformed.ms }
      : { ...transformed.value, ms: transformed.ms };
  }
  return result;
}

const report = {
  generatedAt: new Date().toISOString(),
  query: QUERY,
  sources: [],
  providerCoverDimensions: {},
};
for (const source of sources) {
  console.error("Probing " + source + " ...");
  report.sources.push(await probeSource(source));
}
const kitsu = await timed(() => searchKitsu("anime", "one"));
if (kitsu.value?.length) {
  const withDims = kitsu.value.find((m) => m.coverWidth && m.coverHeight);
  report.providerCoverDimensions.kitsu = withDims
    ? {
        count: kitsu.value.length,
        withDimensions: kitsu.value.filter((m) => m.coverWidth && m.coverHeight)
          .length,
        sample: { coverWidth: withDims.coverWidth, coverHeight: withDims.coverHeight },
      }
    : { count: kitsu.value.length, withDimensions: 0 };
} else {
  report.providerCoverDimensions.kitsu = { error: kitsu.error || "empty" };
}
const ebooks = await timed(() =>
  publicCatalog("standardebooks", "alice", "https://mochi.example"),
);
if (ebooks.value?.length) {
  const withDims = ebooks.value.find((m) => m.coverWidth && m.coverHeight);
  report.providerCoverDimensions.standardebooks = withDims
    ? {
        count: ebooks.value.length,
        withDimensions: ebooks.value.filter((m) => m.coverWidth && m.coverHeight)
          .length,
        sample: { coverWidth: withDims.coverWidth, coverHeight: withDims.coverHeight },
      }
    : { count: ebooks.value.length, withDimensions: 0 };
} else {
  report.providerCoverDimensions.standardebooks = {
    error: ebooks.error || "empty",
  };
}
console.log(JSON.stringify(report, null, 2));
if (process.env.MOCHI_READER_LIVE_WRITE === "1") {
  const output =
    process.env.MOCHI_READER_LIVE_OUT ||
    "docs/audits/reader-live-validation.json";
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2) + "\n");
}
