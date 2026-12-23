import { parseHTML } from "linkedom";
import { expandedSources, expandedManga } from "./manga-expanded.mjs";
import {
  worldSources,
  worldManga,
  worldImageAllowed,
  worldImageReferer,
} from "./manga-world.mjs";
import { createConcurrencyLimiter } from "./cache.mjs";
import { remote, safeUrl, secureHttpsUrl } from "./security.mjs";
import { genreRule } from "../shared/search-catalog.ts";

// Independently implemented web adapters for the Source search → details →
// chapters → pages contract used by Tachiyomi/Mihon. No APK code is executed.
export const mangaSources = [
  ...expandedSources,
  {
    id: "mangafreak",
    name: "MangaFreak",
    language: "English",
    website: "https://ww3.mangafreak.me",
  },
  {
    id: "mangadex",
    name: "MangaDex",
    language: "Multilingual",
    website: "https://mangadex.org",
  },
  {
    id: "mangapill",
    name: "MangaPill",
    language: "English",
    website: "https://mangapill.com",
  },
  {
    id: "weebcentral",
    name: "Weeb Central",
    language: "English",
    website: "https://weebcentral.com",
  },
  ...worldSources,
];
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
function checkedId(source, id, chapter = false) {
  if (
    typeof id !== "string" ||
    id.length > 200 ||
    !(
      source === "mangadex"
        ? uuid
        : source === "weebcentral"
          ? /^[A-Z\d]{26}(?:\/[\w-]+)?$/i
          : chapter
            ? /^[\d]+-[\d]+\/[\w-]+$/
            : /^[\d]+\/[\w-]+$/
    ).test(id)
  )
    throw new Error("Invalid manga or chapter identity.");
  return id;
}
const dex = async (path) =>
  JSON.parse(
    await remote("https://api.mangadex.org" + path, 15000, "application/json", {
      userAgent: "Mochi/2.0",
      followSameOrigin: true,
    }),
  );
const html = async (url) =>
  parseHTML(
    await remote(url, 15000, "text/html", { followSameOrigin: true }),
  ).document;
const txt = (n) => n?.textContent?.trim() || "";
const chapterTitle = (text) =>
  /^(?:chapter|#)\s*[\d.]+$/i.test(text) ? "" : text;
const attrs = (n, a) => n?.getAttribute(a) || "";
const plainText = (value = "") =>
  String(value)
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
function media(source, id, title, cover, description = "", mal = "") {
  const sourceName =
    mangaSources.find((item) => item.id === source)?.name || source;
  return {
    id: mal ? "mal:manga:" + mal : source + ":" + id,
    title: plainText(title),
    kind: "manga",
    creator: source === "mangadex" ? "MangaDex community" : sourceName,
    languages: ["en"],
    cover: secureHttpsUrl(cover),
    description: plainText(description),
    tags: ["Read in Mochi"],
    year: 0,
    source: mangaSources.find((s) => s.id === source).name,
    sourceId: id,
    sourceType: "manga",
    mangaSource: source,
    total: 100,
    unit: "%",
    url:
      mangaSources.find((s) => s.id === source).website +
      (source === "mangadex"
        ? "/title/"
        : source === "mangapill"
          ? "/manga/"
          : source === "mangafreak"
            ? "/Manga/"
            : "/series/") +
      id,
  };
}
function dexMedia(m) {
  const a = m.attributes,
    c = m.relationships?.find((r) => r.type === "cover_art");
  const title =
    a.title?.en || a.title?.["ja-ro"] || Object.values(a.title || {})[0] || "";
  const demographic =
    typeof a.publicationDemographic === "string" && a.publicationDemographic
      ? a.publicationDemographic[0].toUpperCase() +
        a.publicationDemographic.slice(1)
      : "";
  return {
    ...media(
      "mangadex",
      m.id,
      title,
      c?.attributes?.fileName
        ? "https://uploads.mangadex.org/covers/" +
            m.id +
            "/" +
            c.attributes.fileName +
            ".256.jpg"
        : "",
      a.description?.en || Object.values(a.description || {})[0] || "",
      a.links?.mal,
    ),
    languages: a.availableTranslatedLanguages || [],
    format:
      a.originalLanguage === "ko"
        ? "manhwa"
        : a.originalLanguage === "zh"
          ? "manhua"
          : "manga",
    alternateTitles: (a.altTitles || []).flatMap((t) => Object.values(t)),
    tags: [
      ...new Set([
        ...(a.tags || [])
          .map((t) => genreRule(t.attributes?.name?.en)?.name)
          .filter(Boolean),
        ...(demographic ? [demographic] : []),
      ]),
    ].slice(0, 14),
    year: a.year || 0,
  };
}
function wcMedia(a) {
  const id = attrs(a, "href").split("/series/")[1];
  return media(
    "weebcentral",
    id,
    txt(a.querySelector("div:not([class]):last-child")) || txt(a),
    attrs(a.querySelector("source"), "srcset").replace("small", "normal") ||
      attrs(a.querySelector("img"), "src"),
  );
}
export async function mangaResource(source, action, p = {}) {
  if (!mangaSources.some((s) => s.id === source))
    throw new Error("Choose an installed manga source.");
  if (worldSources.some((s) => s.id === source))
    return worldManga(source, action, p);
  if (expandedSources.some((s) => s.id === source))
    return expandedManga(source, action, p);
  if (source === "mangafreak") {
    const origin = "https://ww3.mangafreak.me";
    const make = (slug, title, cover, description = "") =>
      media(source, slug, title, cover, description);
    const poster = (image) => {
      const raw =
        attrs(image, "data-src") ||
        attrs(image, "data-original") ||
        attrs(image, "src");
      if (!raw || !URL.canParse(raw, origin)) return "";
      const url = new URL(raw, origin);
      return url.protocol === "https:" && !url.username && !url.password
        ? url.href
        : "";
    };
    if (action === "search") {
      const d = await html(
        p.q
          ? origin + "/Find/" + encodeURIComponent(String(p.q).slice(0, 150))
          : origin +
              "/Genre/All/" +
              (1 + Math.floor((Number(p.offset) || 0) / 24)),
      );
      const cards = [
        ...d.querySelectorAll(
          "div.manga_search_item,div.mangaka_manga_item,div.ranking_item",
        ),
      ];
      return {
        items: cards
          .map((card) => {
            // A selector list follows document order, so the cover link can
            // win even when a heading selector is listed first.
            const a =
              card.querySelector(
                'h3 a[href*="/Manga/"],h5 a[href*="/Manga/"]',
              ) || card.querySelector('a[href*="/Manga/"]');
            const item = make(
              attrs(a, "href").split("/Manga/")[1],
              txt(a),
              poster(card.querySelector("img")),
            );
            const author = txt(
              card.querySelector(".ranking_item_info > div"),
            ).match(/^Sensei Name\s*-\s*(.+)$/i)?.[1];
            if (author && author !== "No Sensei") item.creator = author;
            return item;
          })
          .filter((m) => m.sourceId),
        next: d.querySelector("a.next_p") ? (Number(p.offset) || 0) + 24 : null,
      };
    }
    const value = String(p.id || "");
    const validId =
      action === "pages"
        ? /^Read1_[A-Za-z0-9_]+_[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*$/
        : /^[A-Za-z0-9_]+$/;
    if (value.length > 180 || !validId.test(value))
      throw Error("Invalid MangaFreak identifier.");
    const d = await html(
      origin + (action === "pages" ? "/" : "/Manga/") + value,
    );
    if (action === "pages")
      return {
        pages: [...d.querySelectorAll("img#gohere[src]")]
          .map((im, index) => ({
            index,
            url: secureHttpsUrl(attrs(im, "src"), origin + "/"),
          }))
          .filter((page) => page.url),
      };
    if (action === "details")
      return {
        media: make(
          value,
          txt(
            d.querySelector(
              "div.manga_series_data h1,div.manga_series_data h5",
            ),
          ),
          poster(d.querySelector("div.manga_series_image img")),
          txt(d.querySelector("div.manga_series_description p")),
        ),
      };
    if (action === "chapters")
      return {
        chapters: [
          ...d.querySelectorAll("div.manga_series_list a.chapter-link"),
        ]
          .map((a) => ({
            id: attrs(a, "href").split("/").pop(),
            number: txt(a).match(/[0-9.]+/)?.[0] || "",
            title: chapterTitle(txt(a)),
            language: "en",
            group: "MangaFreak",
          }))
          .sort((a, b) => Number(a.number) - Number(b.number)),
        next: null,
      };
  }
  const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
  if (source === "mangadex") {
    if (action === "search") {
      const q = new URLSearchParams({
        limit: "24",
        offset: String(offset),
        "includes[]": "cover_art",
        "contentRating[]": "safe",
      });
      const term = String(p.q || "").trim().slice(0, 150);
      if (term) q.set("title", term);
      if (p.format === "manhwa") q.set("originalLanguage[]", "ko");
      else if (p.format === "manhua") q.set("originalLanguage[]", "zh");
      const rule = p.genre ? genreRule(p.genre, "manga") : undefined;
      let appliedGenre = "";
      if (rule?.mangaDexDemographic) {
        q.set("publicationDemographic[]", rule.mangaDexDemographic);
        appliedGenre = rule.name;
      } else if (rule?.mangaDexTag) {
        q.set("includedTags[]", rule.mangaDexTag);
        q.set("includedTagsMode", "AND");
        appliedGenre = rule.name;
      } else if (rule?.mangaDexLanguage) {
        q.set("originalLanguage[]", rule.mangaDexLanguage);
        appliedGenre = rule.name;
      }
      const lang = /^[a-z]{2}(?:-[a-z]{2})?$/.test(
        String(p.lang || "").toLowerCase(),
      )
        ? String(p.lang).toLowerCase()
        : "";
      if (lang) q.set("availableTranslatedLanguage[]", lang);
      const order =
        {
          score: ["rating", "desc"],
          popular: ["followedCount", "desc"],
          newest: ["year", "desc"],
          oldest: ["year", "asc"],
          title: ["title", "asc"],
        }[p.sort] ||
        (term ? ["relevance", "desc"] : ["followedCount", "desc"]);
      q.set("order[" + order[0] + "]", order[1]);
      const d = await dex("/manga?" + q);
      return {
        items: d.data.map((entry) => {
          const item = dexMedia(entry);
          if (appliedGenre && rule && !item.tags.includes(rule.name))
            item.tags = [...new Set([...item.tags, rule.name])].slice(0, 14);
          if (lang && !item.languages.includes(lang))
            item.languages = [...new Set([...item.languages, lang])];
          return item;
        }),
        next: offset + d.limit < d.total ? offset + d.limit : null,
      };
    }
    const id = checkedId(source, p.id, action === "pages");
    if (action === "details")
      return {
        media: dexMedia(
          (await dex("/manga/" + id + "?includes[]=cover_art")).data,
        ),
      };
    if (action === "chapters") {
      const language = /^[a-z]{2}(?:-[a-z]{2})?$/.test(p.language || "")
        ? p.language
        : "en";
      const d = await dex(
        "/manga/" +
          id +
          "/feed?" +
          new URLSearchParams({
            limit: "100",
            offset: String(offset),
            "translatedLanguage[]": language,
            "order[chapter]": "asc",
            "order[volume]": "asc",
            includeExternalUrl: "0",
            includeUnavailable: "0",
            "includes[]": "scanlation_group",
          }),
      );
      return {
        chapters: d.data
          .filter(
            (c) =>
              !c.attributes.externalUrl &&
              !c.attributes.isUnavailable &&
              c.attributes.pages > 0,
          )
          .map((c) => ({
            id: c.id,
            number: c.attributes.chapter,
            title: c.attributes.title || "",
            volume: c.attributes.volume,
            language: c.attributes.translatedLanguage,
            group:
              c.relationships?.find((r) => r.type === "scanlation_group")
                ?.attributes?.name || "Community",
            pages: c.attributes.pages,
          })),
        next: offset + d.limit < d.total ? offset + d.limit : null,
      };
    }
    if (action === "pages") {
      const d = await dex("/at-home/server/" + id + "?forcePort443=true");
      const base = secureHttpsUrl(d.baseUrl);
      if (!base) throw new Error("The source returned a non-HTTPS image server.");
      const saved = p.quality === "saver";
      const files = saved ? d.chapter.dataSaver : d.chapter.data;
      const folder = saved ? "data-saver" : "data";
      return {
        pages: files.map((f, i) => ({
          index: i,
          url:
            base.replace(/\/$/, "") +
            "/" +
            folder +
            "/" +
            d.chapter.hash +
            "/" +
            encodeURIComponent(f),
        })),
        expiresAt: Date.now() + 25 * 60 * 1000,
      };
    }
  } else if (source === "mangapill") {
    if (action === "search") {
      const d = await html(
        "https://mangapill.com/search?" +
          new URLSearchParams({
            q: String(p.q || "").slice(0, 150),
            page: String(Math.floor(offset / 32) + 1),
          }),
      );
      return {
        items: [...d.querySelectorAll(".grid > div:not([class])")].flatMap(
          (n) => {
            const a = n.querySelector('a[href^="/manga/"]');
            return a
              ? [
                  media(
                    source,
                    attrs(a, "href").slice(7),
                    txt(n.querySelector(".line-clamp-2")),
                    attrs(n.querySelector("img"), "data-src"),
                  ),
                ]
              : [];
          },
        ),
        next: d.querySelector("a.btn.btn-sm") ? offset + 32 : null,
      };
    }
    const id = checkedId(source, p.id, action === "pages");
    const d = await html(
      "https://mangapill.com/" +
        (action === "pages" ? "chapters/" : "manga/") +
        id,
    );
    if (action === "pages")
      return {
        pages: [...d.querySelectorAll("picture img")]
          .map((n, i) => ({
            index: i,
            url: secureHttpsUrl(attrs(n, "data-src"), "https://mangapill.com/"),
          }))
          .filter((page) => page.url),
      };
    if (action === "details")
      return {
        media: media(
          source,
          id,
          txt(d.querySelector("h1")),
          attrs(d.querySelector("img[data-src]"), "data-src"),
          txt(d.querySelector(".container p")),
        ),
      };
    if (action === "chapters")
      return {
        chapters: [...d.querySelectorAll("#chapters > div > a")]
          .reverse()
          .map((a) => ({
            id: attrs(a, "href").split("/chapters/")[1],
            title: chapterTitle(txt(a)),
            number: txt(a).match(/[\d.]+/)?.[0] || "",
            language: "en",
            group: "MangaPill",
          })),
        next: null,
      };
  } else {
    if (action === "search") {
      const d = await html(
        "https://weebcentral.com/search/data?" +
          new URLSearchParams({
            text: String(p.q || "")
              .replace(/[!#:(),-]/g, " ")
              .slice(0, 150),
            sort: "Best Match",
            order: "Descending",
            limit: "32",
            offset: String(offset),
            display_mode: "Full Display",
          }),
      );
      return {
        items: [...d.querySelectorAll("article > section > a")].map(wcMedia),
        next: d.querySelector("button") ? offset + 32 : null,
      };
    }
    const id = checkedId(source, p.id, action === "pages");
    if (action === "pages") {
      const d = await html(
        "https://weebcentral.com/chapters/" +
          id.split("/")[0] +
          "/images?is_prev=False&reading_style=long_strip",
      );
      return {
        pages: [...d.querySelectorAll("section[x-data] > img")]
          .map((n, i) => ({
            index: i,
            url: secureHttpsUrl(
              attrs(n, "src"),
              "https://weebcentral.com/",
            ),
          }))
          .filter((page) => page.url),
      };
    }
    if (action === "chapters") {
      const d = await html(
        "https://weebcentral.com/series/" +
          id.split("/")[0] +
          "/full-chapter-list",
      );
      return {
        chapters: [...d.querySelectorAll("div[x-data] > a")]
          .reverse()
          .map((a) => ({
            id: attrs(a, "href").split("/chapters/")[1],
            title: chapterTitle(txt(a.querySelector("span.flex > span"))),
            number:
              txt(a.querySelector("span.flex > span")).match(/[\d.]+/)?.[0] ||
              "",
            language: "en",
            group: "Weeb Central",
          })),
        next: null,
      };
    }
    if (action === "details") {
      const d = await html("https://weebcentral.com/series/" + id);
      const mal = attrs(
        d.querySelector('a[href*="myanimelist.net/manga/"]'),
        "href",
      ).match(/manga\/(\d+)/)?.[1];
      return {
        media: media(
          source,
          id,
          txt(d.querySelector("h1")),
          attrs(d.querySelector("section[x-data] source"), "srcset") ||
            attrs(d.querySelector("section[x-data] img"), "src"),
          txt(d.querySelector("section[x-data] p")),
          mal,
        ),
      };
    }
  }
  throw new Error("Unsupported manga resource.");
}

// Only source-owned image hosts and image paths; never an arbitrary URL proxy.
export function mangaImageUrl(value) {
  const u = safeUrl(value);
  const allowed =
    worldImageAllowed(u) ||
    ([
      "i1.mangakatana.com",
      "i2.mangakatana.com",
      "i3.mangakatana.com",
    ].includes(u.hostname) &&
      u.pathname.startsWith("/token/")) ||
    ([
      "rx.qvzra.org",
      "rx.qvzrb.org",
      "rx.qvzrc.org",
      "rx.qvzrd.org",
      "rx.qvzre.org",
      "rx.qvzrf.org",
      "rx.qvzrg.org",
      "rx.qvzrh.org",
      "rx.qvzri.org",
      "rx.qvzrk.org",
      "rx.rzyn.net",
    ].includes(u.hostname) &&
      u.pathname.startsWith("/r/p/")) ||
    (/^tx\.tvzk[a-z]\.org$/.test(u.hostname) &&
      u.pathname.startsWith("/r/p/")) ||
    (u.hostname === "cdn.asurascans.com" &&
      /^\/asura-images\/chapters(?:-merged)?\//.test(u.pathname)) ||
    (u.hostname === "images.mangafreak.me" &&
      /^\/(mangas|manga_images)\//.test(u.pathname) &&
      /\.(jpe?g|png|webp)$/i.test(u.pathname)) ||
    ((u.hostname.endsWith(".mangadex.network") ||
      u.hostname === "uploads.mangadex.org") &&
      /^\/(data|data-saver|covers)\//.test(u.pathname)) ||
    (u.hostname === "cdn.readdetectiveconan.com" &&
      /^\/file\/mangap(?:ill)?\//.test(u.pathname)) ||
    ([
      "hot.planeptune.us",
      "scans-hot.planeptune.us",
      "scans.planeptune.us",
      "official.lowee.us",
      "scans.lastation.us",
    ].includes(u.hostname) &&
      u.pathname.startsWith("/manga/") &&
      /\.(jpe?g|png|webp)$/i.test(u.pathname));
  if (!allowed)
    throw new Error(
      "This image host is not part of an installed manga source.",
    );
  return u.href;
}
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const IMAGE_CACHE_MAX_BYTES = 32 * 1024 * 1024;
const IMAGE_CACHE_MAX_ENTRIES = 128;
const IMAGE_META_CACHE_LIMIT = 1024;
const IMAGE_META_TTL = 30 * 60 * 1000;
const IMAGE_META_PREFIX_BYTES = 192 * 1024;
const TRANSFORM_CACHE_MAX_BYTES = 24 * 1024 * 1024;
const TRANSFORM_CACHE_MAX_ENTRIES = 96;
const TRANSFORM_MAX_WIDTH = 2560;
const TRANSFORM_WIDTH_STEP = 16;
const TRANSFORM_SAVER_MAX_WIDTH = 800;
function transformLimit(name, fallback, min, max) {
  if (typeof process === "undefined") return fallback;
  const value = Number(process.env?.[name]);
  return Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.floor(value)))
    : fallback;
}
const transformLimiter = createConcurrencyLimiter({
  concurrency: transformLimit("MOCHI_IMAGE_TRANSFORM_CONCURRENCY", 2, 1, 8),
  maxQueue: transformLimit("MOCHI_IMAGE_TRANSFORM_QUEUE", 8, 0, 32),
});
const MANGA_CACHE_LIMIT = 300;
const MANGA_CACHE_TTL = {
  search: 2 * 60 * 1000,
  details: 10 * 60 * 1000,
  chapters: 5 * 60 * 1000,
  pages: 3 * 60 * 1000,
};
const imageCache = new Map();
let imageCacheBytes = 0;
const imageInFlight = new Map();
const IMAGE_HASH_CACHE_LIMIT = 1024;
const IMAGE_HASH_TTL = 30 * 60 * 1000;
const imageMetaCache = new Map();
const imageMetaInFlight = new Map();
const imageHashCache = new Map();
const imageHashInFlight = new Map();
const transformCache = new Map();
let transformCacheBytes = 0;
const transformInFlight = new Map();
const previewByKey = new Map();
const colorPreviewByKey = new Map();
const PREVIEW_CACHE_LIMIT = 512;
const mangaCache = new Map();
const mangaInFlight = new Map();

const be16 = (bytes, offset) => (bytes[offset] << 8) | bytes[offset + 1];
const le16 = (bytes, offset) => bytes[offset] | (bytes[offset + 1] << 8);
const be32 = (bytes, offset) =>
  ((bytes[offset] << 24) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]) >>>
  0;
const le24 = (bytes, offset) =>
  bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
const le32 = (bytes, offset) =>
  (bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)) >>>
  0;

function startsWithAscii(bytes, offset, text) {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i++)
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  return true;
}

/**
 * Read pixel dimensions from the leading bytes of PNG, JPEG, WebP, GIF or
 * AVIF data. Returns null when the buffer is too short or not understood.
 */
export function imageDimensions(bytes) {
  if (!bytes || bytes.length < 4) return null;
  if (
    bytes.length >= 24 &&
    bytes[0] === 137 &&
    bytes[1] === 80 &&
    bytes[2] === 78 &&
    bytes[3] === 71 &&
    startsWithAscii(bytes, 12, "IHDR")
  ) {
    const width = be32(bytes, 16),
      height = be32(bytes, 20);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (bytes[0] === 255 && bytes[1] === 216) {
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      if (offset >= bytes.length) return null;
      const marker = bytes[offset++];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7))
        continue;
      if (marker === 0xd9 || marker === 0xda) return null;
      if (offset + 2 > bytes.length) return null;
      const length = be16(bytes, offset);
      if (length < 2) return null;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof) {
        if (offset + 7 > bytes.length) return null;
        const height = be16(bytes, offset + 3),
          width = be16(bytes, offset + 5);
        return width > 0 && height > 0 ? { width, height } : null;
      }
      offset += length;
    }
    return null;
  }
  if (
    bytes.length >= 10 &&
    (startsWithAscii(bytes, 0, "GIF87a") || startsWithAscii(bytes, 0, "GIF89a"))
  ) {
    const width = le16(bytes, 6),
      height = le16(bytes, 8);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (
    bytes.length >= 30 &&
    startsWithAscii(bytes, 0, "RIFF") &&
    startsWithAscii(bytes, 8, "WEBP")
  ) {
    if (startsWithAscii(bytes, 12, "VP8X")) {
      const width = 1 + le24(bytes, 24),
        height = 1 + le24(bytes, 27);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (
      startsWithAscii(bytes, 12, "VP8 ") &&
      bytes.length >= 30 &&
      bytes[23] === 0x9d &&
      bytes[24] === 0x01 &&
      bytes[25] === 0x2a
    ) {
      const width = le16(bytes, 26) & 0x3fff,
        height = le16(bytes, 28) & 0x3fff;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (
      startsWithAscii(bytes, 12, "VP8L") &&
      bytes.length >= 25 &&
      bytes[20] === 0x2f
    ) {
      const bits = le32(bytes, 21);
      const width = (bits & 0x3fff) + 1,
        height = ((bits >>> 14) & 0x3fff) + 1;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    return null;
  }
  if (
    bytes.length >= 12 &&
    startsWithAscii(bytes, 4, "ftyp") &&
    (startsWithAscii(bytes, 8, "avif") ||
      startsWithAscii(bytes, 8, "avis") ||
      startsWithAscii(bytes, 8, "mif1"))
  ) {
    const limit = Math.min(bytes.length, 64 * 1024);
    for (let i = 4; i + 16 <= limit; i++) {
      if (!startsWithAscii(bytes, i, "ispe")) continue;
      const width = be32(bytes, i + 8),
        height = be32(bytes, i + 12);
      if (width > 0 && height > 0 && width < 100000 && height < 100000)
        return { width, height };
    }
    return null;
  }
  return null;
}

export function normalizeImageWidth(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const stepped = Math.round(n / TRANSFORM_WIDTH_STEP) * TRANSFORM_WIDTH_STEP;
  return Math.max(160, Math.min(TRANSFORM_MAX_WIDTH, stepped));
}

export function normalizeImageTier(value) {
  const tier = String(value || "").trim().toLowerCase();
  if (tier === "data-saver" || tier === "datasaver" || tier === "saver")
    return "saver";
  if (tier === "high" || tier === "best") return "high";
  if (tier === "original" || tier === "raw") return "original";
  return "auto";
}

export function negotiateImageFormat(explicit, accept) {
  if (explicit === "webp" || explicit === "avif") return explicit;
  if (explicit && explicit !== "auto") return "";
  const header = String(accept || "");
  if (/\bimage\/avif\b/i.test(header)) return "avif";
  if (
    /\bimage\/webp\b/i.test(header) ||
    /\bimage\/\*/i.test(header) ||
    /\*\/\*/i.test(header)
  )
    return "webp";
  return "";
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
}

function abortError(signal) {
  if (signal?.reason !== undefined) return signal.reason;
  if (typeof DOMException === "function")
    return new DOMException("The operation was aborted.", "AbortError");
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError(signal);
}

function waitForSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError(signal));
  return new Promise((resolve, reject) => {
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    const onAbort = () => {
      cleanup();
      reject(abortError(signal));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
  });
}

function rememberImageHash(key, sha256) {
  imageHashCache.delete(key);
  imageHashCache.set(key, { sha256, expires: Date.now() + IMAGE_HASH_TTL });
  while (imageHashCache.size > IMAGE_HASH_CACHE_LIMIT)
    imageHashCache.delete(imageHashCache.keys().next().value);
}

function rememberImageMeta(key, meta) {
  if (!meta?.width || !meta?.height) return;
  imageMetaCache.delete(key);
  imageMetaCache.set(key, {
    width: meta.width,
    height: meta.height,
    type: meta.type || "image/*",
    expires: Date.now() + IMAGE_META_TTL,
  });
  while (imageMetaCache.size > IMAGE_META_CACHE_LIMIT)
    imageMetaCache.delete(imageMetaCache.keys().next().value);
}

function imageType(head, declared) {
  if (head.length >= 3 && head[0] === 255 && head[1] === 216 && head[2] === 255)
    return "image/jpeg";
  if (
    head.length >= 4 &&
    head[0] === 137 &&
    head[1] === 80 &&
    head[2] === 78 &&
    head[3] === 71
  )
    return "image/png";
  if (
    head.length >= 12 &&
    String.fromCharCode(head[0], head[1], head[2], head[3]) === "RIFF" &&
    String.fromCharCode(head[8], head[9], head[10], head[11]) === "WEBP"
  )
    return "image/webp";
  if (
    head.length >= 8 &&
    declared === "image/avif" &&
    String.fromCharCode(head[4], head[5], head[6], head[7]) === "ftyp"
  )
    return "image/avif";
  return "";
}

function imageRequest(value) {
  // Use the ambient fetch dispatcher: in the Node/local runtime that is the
  // shared pooled Agent configured with the guarded DNS lookup, so image
  // transport can never bypass the SSRF/rebind checks.
  const safe = safeUrl(mangaImageUrl(value));
  const worldReferer = worldImageReferer(safe);
  return fetch(safe.href, {
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    headers: {
      // Decode/re-encode locally when needed. Never invite upstream AVIF/WebP
      // variants that are larger or lower fidelity than the source scan.
      Accept: "image/jpeg,image/png,image/webp,image/*;q=0.8",
      Referer:
        worldReferer ||
        (value.includes("images.mangafreak.me/")
        ? "https://ww3.mangafreak.me/"
        : value.includes(".mangakatana.com/")
          ? "https://mangakatana.com/"
          : value.includes("rx.qvzr") ||
              value.includes("rx.rzyn.net/") ||
              /tx\.tvzk[a-z]\.org/.test(value)
            ? "https://mangak.io/"
            : value.includes("cdn.asurascans.com/")
              ? "https://asurascans.com/"
              : value.includes("mangadex")
                ? "https://mangadex.org/"
                : /lowee|planeptune|lastation/.test(value)
                  ? "https://weebcentral.com/"
                  : "https://mangapill.com/"),
    },
  });
}

function concatPrefix(chunks, size) {
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    if (offset >= size) break;
    const take = Math.min(chunk.length, size - offset);
    bytes.set(chunk.subarray(0, take), offset);
    offset += take;
  }
  return bytes;
}

// Read just enough of the upstream body to validate the signature, then hand
// the reader back so the rest can stream to the browser while it arrives.
async function openMangaImage(value) {
  const r = await imageRequest(value);
  if (!r.ok)
    throw new Error(
      "This page is unavailable. Retry or choose another edition.",
    );
  if (!r.body) throw new Error("The source returned a non-image page.");
  const reader = r.body.getReader(),
    prefix = [];
  let prefixSize = 0,
    done = false;
  try {
    while (prefixSize < 12 && !done) {
      const step = await reader.read();
      if (step.done) {
        done = true;
        break;
      }
      if (!step.value?.length) continue;
      prefix.push(step.value);
      prefixSize += step.value.length;
      if (prefixSize > MAX_IMAGE_BYTES)
        throw new Error("Page exceeds the 12 MB image limit.");
    }
  } catch (e) {
    await reader.cancel().catch(() => {});
    throw e;
  }
  const head = concatPrefix(prefix, Math.min(prefixSize, 12));
  const type = imageType(head, r.headers.get("content-type"));
  if (!type) {
    await reader.cancel().catch(() => {});
    throw new Error("The source returned a non-image page.");
  }
  return { type, prefix, prefixSize, reader, done };
}

function imageHeaders(type, length, extra = {}) {
  return {
    "Content-Type": type,
    "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
    "X-Content-Type-Options": "nosniff",
    ...(length === undefined ? {} : { "Content-Length": String(length) }),
    ...extra,
  };
}

/** Raw streaming proxy: validates the page, then passes bytes through. */
export async function mangaImage(value) {
  const { type, prefix, prefixSize, reader, done } = await openMangaImage(
    value,
  );
  let finished = done,
    size = prefixSize;
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of prefix) controller.enqueue(chunk);
      if (finished) controller.close();
    },
    async pull(controller) {
      try {
        const step = await reader.read();
        if (step.done) {
          finished = true;
          controller.close();
          return;
        }
        size += step.value.length;
        if (size > MAX_IMAGE_BYTES) {
          finished = true;
          await reader.cancel().catch(() => {});
          controller.error(new Error("Page exceeds the 12 MB image limit."));
          return;
        }
        controller.enqueue(step.value);
      } catch (e) {
        finished = true;
        controller.error(e);
      }
    },
    cancel(reason) {
      finished = true;
      return reader.cancel(reason).catch(() => {});
    },
  });
  return new Response(body, { headers: imageHeaders(type) });
}

function notifyShared(shared) {
  if (!shared.waiters.size) return;
  const waiters = [...shared.waiters];
  shared.waiters.clear();
  for (const wake of waiters) wake();
}

function tailShared(shared) {
  const bytes = new Uint8Array(shared.size);
  let offset = 0;
  for (const chunk of shared.chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  shared.bytes = bytes;
}

function finishShared(shared) {
  if (shared.finalized || shared.error) return;
  shared.finalized = true;
  tailShared(shared);
  const { key, type, bytes } = shared;
  if (!bytes) return;
  const dims = imageDimensions(bytes);
  if (dims) rememberImageMeta(key, { ...dims, type });
  // Hash while the raw bytes are already in hand so deferred comic anchors
  // never trigger a second upstream download of the page.
  void sha256Hex(bytes)
    .then((sha256) => rememberImageHash(key, sha256))
    .catch(() => {});
  if (bytes.byteLength > IMAGE_CACHE_MAX_BYTES) return;
  const previous = imageCache.get(key);
  if (previous) {
    imageCacheBytes -= previous.bytes.byteLength;
    imageCache.delete(key);
  }
  while (
    imageCache.size &&
    (imageCacheBytes + bytes.byteLength > IMAGE_CACHE_MAX_BYTES ||
      imageCache.size >= IMAGE_CACHE_MAX_ENTRIES)
  ) {
    const [oldestKey, oldest] = imageCache.entries().next().value;
    imageCache.delete(oldestKey);
    imageCacheBytes -= oldest.bytes.byteLength;
  }
  imageCache.set(key, { type, bytes });
  imageCacheBytes += bytes.byteLength;
}

async function pumpShared(shared) {
  try {
    while (true) {
      const step = await shared.reader.read();
      if (step.done) break;
      if (!step.value?.length) continue;
      shared.size += step.value.length;
      if (shared.size > MAX_IMAGE_BYTES)
        throw new Error("Page exceeds the 12 MB image limit.");
      shared.chunks.push(step.value);
      notifyShared(shared);
    }
    shared.done = true;
    finishShared(shared);
  } catch (e) {
    shared.error = e instanceof Error ? e : new Error("Page read failed.");
    shared.done = true;
    await shared.reader?.cancel().catch(() => {});
  } finally {
    notifyShared(shared);
    if (imageInFlight.get(shared.key) === shared)
      imageInFlight.delete(shared.key);
  }
}

function streamShared(shared, extra = {}) {
  let cursor = 0,
    closed = false;
  const body = new ReadableStream({
    async pull(controller) {
      while (!closed) {
        if (cursor < shared.chunks.length) {
          controller.enqueue(shared.chunks[cursor++]);
          return;
        }
        if (shared.error) {
          closed = true;
          controller.error(shared.error);
          return;
        }
        if (shared.done) {
          closed = true;
          controller.close();
          return;
        }
        await new Promise((resolve) => shared.waiters.add(resolve));
      }
    },
    cancel() {
      closed = true;
      notifyShared(shared);
    },
  });
  return new Response(body, {
    headers: imageHeaders(shared.type, undefined, {
      "X-Mochi-Encode": "passthrough",
      ...extra,
    }),
  });
}

function imageShared(key, value) {
  let shared = imageInFlight.get(key);
  if (shared) return shared;
  shared = {
    key,
    chunks: [],
    size: 0,
    type: "",
    bytes: null,
    ready: null,
    pump: null,
    reader: null,
    done: false,
    error: null,
    finalized: false,
    waiters: new Set(),
  };
  imageInFlight.set(key, shared);
  shared.ready = (async () => {
    let opened;
    try {
      opened = await openMangaImage(value);
    } catch (e) {
      if (imageInFlight.get(key) === shared) imageInFlight.delete(key);
      notifyShared(shared);
      throw e;
    }
    shared.type = opened.type;
    shared.reader = opened.reader;
    shared.chunks.push(...opened.prefix);
    shared.size = opened.prefixSize;
    shared.done = opened.done;
    if (opened.done) {
      finishShared(shared);
      if (imageInFlight.get(key) === shared) imageInFlight.delete(key);
    } else shared.pump = pumpShared(shared);
  })();
  shared.ready.catch(() => {});
  return shared;
}

async function ensureSharedDone(key, value) {
  const hit = imageCache.get(key);
  if (hit) {
    imageCache.delete(key);
    imageCache.set(key, hit);
    return hit;
  }
  const shared = imageShared(key, value);
  try {
    await shared.ready;
  } catch (e) {
    if (imageInFlight.get(key) === shared) imageInFlight.delete(key);
    throw e;
  }
  if (shared.pump) await shared.pump;
  if (shared.error) throw shared.error;
  if (!shared.bytes) throw new Error("The page could not be read.");
  return { type: shared.type, bytes: shared.bytes };
}

let sharpLoader = null;
function loadImageEncoder() {
  if (
    typeof process !== "undefined" &&
    process.env?.MOCHI_DISABLE_IMAGE_TRANSFORM === "1"
  )
    return Promise.resolve(null);
  if (!sharpLoader) {
    sharpLoader = Promise.resolve().then(() => {
      try {
        // Workers reject dynamic import specifiers during bundle validation.
        // Node's local runtime exposes createRequire via getBuiltinModule; edge
        // runtimes simply return null here and keep the raw pass-through path.
        if (
          typeof process === "undefined" ||
          typeof process.getBuiltinModule !== "function"
        )
          return null;
        const builtin = process.getBuiltinModule("node:module");
        if (typeof builtin?.createRequire !== "function") return null;
        const require = builtin.createRequire(
          import.meta.url || process.cwd() + "/",
        );
        const mod = require("sharp");
        const sharp = mod?.default || mod;
        return typeof sharp === "function" ? sharp : null;
      } catch {
        return null;
      }
    });
  }
  return sharpLoader;
}

function rememberVariant(key, variant) {
  const previous = transformCache.get(key);
  if (previous) {
    transformCacheBytes -= previous.bytes.byteLength;
    transformCache.delete(key);
  }
  while (
    transformCache.size &&
    (transformCacheBytes + variant.bytes.byteLength >
      TRANSFORM_CACHE_MAX_BYTES ||
      transformCache.size >= TRANSFORM_CACHE_MAX_ENTRIES)
  ) {
    const [oldestKey, oldest] = transformCache.entries().next().value;
    transformCache.delete(oldestKey);
    transformCacheBytes -= oldest.bytes.byteLength;
  }
  transformCache.set(key, variant);
  transformCacheBytes += variant.bytes.byteLength;
}

function base64url(packed) {
  let binary = "";
  for (const byte of packed) binary += String.fromCharCode(byte);
  let base64 = "";
  if (typeof btoa === "function") base64 = btoa(binary);
  else if (typeof Buffer !== "undefined")
    base64 = Buffer.from(packed).toString("base64");
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodePreviewToken(raw) {
  if (!raw || raw.length < 56) return "";
  const packed = new Uint8Array(28);
  for (let i = 0; i < 28; i++)
    packed[i] = ((raw[i * 2] >> 4) << 4) | (raw[i * 2 + 1] >> 4);
  return base64url(packed);
}

/** Full-color 7x8 preview: 2 bits per RGB channel, 42 bytes base64url. */
export function encodeColorPreviewToken(raw) {
  if (!raw || raw.length < 168) return "";
  const packed = new Uint8Array(42);
  let bit = 0;
  for (let i = 0; i < 56; i++) {
    const value =
      (Math.round(raw[i * 3] / 85) << 4) |
      (Math.round(raw[i * 3 + 1] / 85) << 2) |
      Math.round(raw[i * 3 + 2] / 85);
    for (let k = 5; k >= 0; k--, bit++) {
      if ((value >> k) & 1) packed[bit >> 3] |= 1 << (7 - (bit & 7));
    }
  }
  return base64url(packed);
}

function rememberPreview(key, preview, colorPreview = "") {
  if (preview) {
    previewByKey.delete(key);
    previewByKey.set(key, preview);
    while (previewByKey.size > PREVIEW_CACHE_LIMIT)
      previewByKey.delete(previewByKey.keys().next().value);
  }
  if (colorPreview) {
    colorPreviewByKey.delete(key);
    colorPreviewByKey.set(key, colorPreview);
    while (colorPreviewByKey.size > PREVIEW_CACHE_LIMIT)
      colorPreviewByKey.delete(colorPreviewByKey.keys().next().value);
  }
}

function transformHeaders(variant, autoFormat, includeLength = true) {
  const preview = variant.preview || "";
  const colorPreview = variant.colorPreview || "";
  return imageHeaders(
    variant.type,
    includeLength ? variant.bytes.byteLength : undefined,
    {
      ...(autoFormat ? { Vary: "Accept" } : {}),
      ...(variant.etag ? { ETag: variant.etag } : {}),
      ...(preview ? { "X-Mochi-Preview": preview } : {}),
      ...(colorPreview
        ? { "X-Mochi-Preview-Color": colorPreview }
        : {}),
      ...(variant.width > 0
        ? { "X-Image-Width": String(variant.width) }
        : {}),
      ...(variant.height > 0
        ? { "X-Image-Height": String(variant.height) }
        : {}),
      ...(variant.sourceWidth > 0
        ? { "X-Image-Source-Width": String(variant.sourceWidth) }
        : {}),
      ...(variant.tier ? { "X-Image-Tier": variant.tier } : {}),
      "X-Mochi-Encode": variant.encode || "transcoded",
      "X-Image-Format":
        variant.format || (variant.type || "").split("/")[1] || "",
    },
  );
}

function etagMatches(ifNoneMatch, etag) {
  if (!ifNoneMatch || !etag) return false;
  return String(ifNoneMatch)
    .split(",")
    .map((value) => value.trim().replace(/^W\//, ""))
    .some((value) => value === "*" || value === etag);
}

function variantResponse(variant, autoFormat, ifNoneMatch) {
  const matched = etagMatches(ifNoneMatch, variant.etag);
  const headers = transformHeaders(variant, autoFormat, !matched);
  if (matched) return new Response(null, { status: 304, headers });
  return new Response(variant.bytes, { headers });
}

const TRANSFORM_PASSTHROUGH_LIMIT = 512;
const transformPassthrough = new Set();

function rememberTransformPassthrough(variantKey) {
  transformPassthrough.delete(variantKey);
  transformPassthrough.add(variantKey);
  while (transformPassthrough.size > TRANSFORM_PASSTHROUGH_LIMIT)
    transformPassthrough.delete(transformPassthrough.values().next().value);
}

async function rawImageEtag(key, raw) {
  const cached = imageHashCache.get(key);
  if (cached && cached.expires > Date.now()) return '"' + cached.sha256 + '"';
  const sha256 = await sha256Hex(raw.bytes);
  rememberImageHash(key, sha256);
  return '"' + sha256 + '"';
}

async function rawImageResponse(key, raw, extra, ifNoneMatch) {
  const headers = {
    "X-Mochi-Encode": "passthrough",
    ...(extra || {}),
  };
  const etag = await rawImageEtag(key, raw).catch(() => "");
  if (etag) headers.ETag = etag;
  if (etag && etagMatches(ifNoneMatch, etag))
    return new Response(null, {
      status: 304,
      headers: imageHeaders(raw.type, undefined, headers),
    });
  return new Response(raw.bytes, {
    headers: imageHeaders(raw.type, raw.bytes.byteLength, headers),
  });
}

/**
 * Grayscale/line-art pages keep more ink detail; noisy color pages stay lean.
 * Auto matches the 5.5 baseline, High spends extra bits/effort, and Data saver
 * is an explicit opt-in tier.
 */
export function transformQualityForContent(
  format,
  grayscale,
  tier = "auto",
) {
  const normalized = normalizeImageTier(tier);
  const saver = normalized === "saver";
  const high = normalized === "high";
  if (format === "avif") {
    if (saver) return { quality: grayscale ? 56 : 50, effort: 1 };
    if (high) return { quality: grayscale ? 74 : 68, effort: 4 };
    return { quality: grayscale ? 68 : 60, effort: 3 };
  }
  if (saver) return { quality: grayscale ? 86 : 80, effort: 2 };
  if (high) return { quality: grayscale ? 95 : 92, effort: 5 };
  return { quality: grayscale ? 90 : 86, effort: 4 };
}

function transformPriority(value) {
  if (value === "low" || value === -1) return -1;
  if (value === "high" || value === 1) return 1;
  return 0;
}

/** AVIF decoders commonly fail or fall back above 8192 px on mobile GPUs. */
export function imageTransformFormatForHeight(
  requested,
  outputHeight,
  maxAvifHeight = 8192,
) {
  if (requested !== "avif") return requested;
  return outputHeight > maxAvifHeight ? "webp" : "avif";
}

async function transformImage(
  key,
  value,
  width,
  format,
  signal,
  priority = 0,
  requestedTier = "auto",
) {
  const raw = await waitForSignal(ensureSharedDone(key, value), signal);
  throwIfAborted(signal);
  const dims = imageDimensions(raw.bytes);
  if (dims) rememberImageMeta(key, { ...dims, type: raw.type });
  if (!format) return { fallback: raw };
  const tier = normalizeImageTier(requestedTier);
  const effectiveWidth =
    tier === "saver" ? Math.min(width, TRANSFORM_SAVER_MAX_WIDTH) : width;
  const outputHeight =
    dims?.height && effectiveWidth && dims.width
      ? Math.round(dims.height * Math.min(1, effectiveWidth / dims.width))
      : dims?.height || 0;
  const encodeFormat = imageTransformFormatForHeight(format, outputHeight);
  const sharp = await loadImageEncoder();
  if (!sharp) return { fallback: raw, cachePassthrough: true };
  try {
    let grayscale = false;
    try {
      const meta = await sharp(raw.bytes, {
        failOn: "none",
        sequentialRead: true,
        limitInputPixels: 180_000_000,
      }).metadata();
      grayscale = meta.space === "b-w" || meta.channels === 1;
      if (!grayscale) {
        // RGB manga scans with black ink and white paper are still monochrome:
        // detect near-zero chrome and encode as chroma-less WebP/AVIF.
        try {
          const probe = await sharp(raw.bytes, {
            failOn: "none",
            sequentialRead: true,
            limitInputPixels: 180_000_000,
          })
            .removeAlpha()
            .resize(48, 48, { fit: "inside" })
            .raw()
            .toBuffer({ resolveWithObject: true });
          const channels = probe.info.channels || 3;
          if (channels < 3) grayscale = true;
          else {
            let difference = 0;
            let colored = 0;
            let count = 0;
            for (
              let i = 0;
              i + 2 < probe.data.length;
              i += channels
            ) {
              const r = probe.data[i];
              const g = probe.data[i + 1];
              const b = probe.data[i + 2];
              const spread = Math.max(r, g, b) - Math.min(r, g, b);
              difference += spread;
              if (spread > 24) colored++;
              count++;
            }
            // Only truly monochrome scans: pastel/colored art keeps its chroma
            // unless there is essentially no visible color across the page.
            grayscale =
              count > 0 &&
              difference / count < 8 &&
              colored / count < 0.005;
          }
        } catch {}
      }
    } catch {}
    const encoding = transformQualityForContent(
      encodeFormat,
      grayscale,
      tier,
    );
    const encoded = await transformLimiter.run(
      async () => {
        throwIfAborted(signal);
        let pipeline = sharp(raw.bytes, {
          failOn: "none",
          sequentialRead: true,
          limitInputPixels: 180_000_000,
        }).rotate();
        if (grayscale) pipeline = pipeline.greyscale();
        if (effectiveWidth)
          pipeline = pipeline.resize({
            width: effectiveWidth,
            withoutEnlargement: true,
            fit: "inside",
          });
        const encode = (options) =>
          encodeFormat === "avif"
            ? pipeline.clone().avif(options).toBuffer({ resolveWithObject: true })
            : pipeline.clone().webp(options).toBuffer({ resolveWithObject: true });
        try {
          return await encode({
            quality: encoding.quality,
            effort: encoding.effort,
            ...(encodeFormat === "avif"
              ? { chromaSubsampling: grayscale ? "4:2:0" : "4:4:4" }
              : { smartSubsample: true }),
          });
        } catch {
          return await encode({ quality: encoding.quality });
        }
      },
      signal,
      { priority },
    );
    throwIfAborted(signal);
    const bytes = new Uint8Array(encoded.data);
    // Never return a transcode larger than the original page; keep the raw
    // bytes and remember that decision for this variant.
    if (!bytes.byteLength || bytes.byteLength >= raw.bytes.byteLength)
      return { fallback: raw, cachePassthrough: true };
    let preview = "";
    let colorPreview = "";
    try {
      const sample = await sharp(bytes, {
        failOn: "none",
        sequentialRead: true,
        limitInputPixels: 180_000_000,
      })
        .removeAlpha()
        .toColourspace("srgb")
        .resize(7, 8, { fit: "fill" })
        .raw()
        .toBuffer({ resolveWithObject: true });
      const channels = sample.info.channels || 3;
      if (channels >= 3 && sample.data.length >= 168) {
        const rgb = sample.data.subarray(0, 168);
        colorPreview = encodeColorPreviewToken(rgb);
        const luma = new Uint8Array(56);
        for (let i = 0; i < 56; i++)
          luma[i] = Math.round(
            (rgb[i * 3] * 299 + rgb[i * 3 + 1] * 587 + rgb[i * 3 + 2] * 114) /
              1000,
          );
        preview = encodePreviewToken(luma);
      } else if (sample.data.length >= 56) {
        preview = encodePreviewToken(sample.data);
      }
      rememberPreview(key, preview, colorPreview);
    } catch {}
    return {
      variant: {
        bytes,
        etag: '"' + (await sha256Hex(bytes)) + '"',
        ...(preview ? { preview } : {}),
        ...(colorPreview ? { colorPreview } : {}),
        type: encodeFormat === "avif" ? "image/avif" : "image/webp",
        format: encodeFormat,
        tier,
        encode: "transcoded",
        sourceWidth: dims?.width || 0,
        width: encoded.info.width || effectiveWidth || dims?.width || 0,
        height: encoded.info.height || dims?.height || 0,
      },
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    // Queue saturation or a transient encoder failure falls back to raw
    // bytes without permanently disabling this variant.
    return { fallback: raw, cachePassthrough: false };
  }
}

/**
 * Cached proxy used by the API route. A bounded byte LRU serves repeated page
 * requests instantly; concurrent requests for the same URL share one upstream
 * stream, and each gets its own streaming response as chunks arrive. When a
 * width or output format is requested the buffered page is resized/transcoded
 * with an optional native encoder and cached separately; without an encoder
 * the original bytes are returned unchanged.
 */
export async function cachedMangaImage(value, options = {}) {
  const key = mangaImageUrl(value);
  const signal = options.signal;
  const ifNoneMatch = options.ifNoneMatch || "";
  const priority = transformPriority(options.priority);
  const requestedTier = normalizeImageTier(options.tier || options.quality);
  const rawRequested =
    requestedTier === "original" ||
    options.format === "original" ||
    options.raw === true ||
    options.raw === "1" ||
    options.raw === "true";
  const tier = rawRequested ? "original" : requestedTier;
  let width = rawRequested ? 0 : normalizeImageWidth(options.width);
  if (!rawRequested && tier === "saver" && width)
    width = Math.min(width, TRANSFORM_SAVER_MAX_WIDTH);
  const explicitFormat =
    options.format === "webp" || options.format === "avif"
      ? options.format
      : "";
  const format = rawRequested
    ? ""
    : explicitFormat ||
      negotiateImageFormat(options.format || "auto", options.accept);
  const tierHeaders = { "X-Image-Tier": tier };
  throwIfAborted(signal);
  if (!width && !format) {
    const rawExtra = {
      ...tierHeaders,
      ...(rawRequested ? { "X-Image-Format": "original" } : {}),
    };
    const hit = imageCache.get(key);
    if (hit) {
      imageCache.delete(key);
      imageCache.set(key, hit);
      throwIfAborted(signal);
      return rawImageResponse(key, hit, rawExtra, ifNoneMatch);
    }
    const shared = imageShared(key, value);
    try {
      await waitForSignal(shared.ready, signal);
    } catch (e) {
      if (!signal?.aborted && imageInFlight.get(key) === shared)
        imageInFlight.delete(key);
      throw e;
    }
    return streamShared(shared, rawExtra);
  }
  const autoFormat = !explicitFormat && !rawRequested;
  const variantKey =
    key +
    "|" +
    tier +
    "|" +
    (format || "raw") +
    "|" +
    width +
    (rawRequested ? "|original" : "");
  const cached = transformCache.get(variantKey);
  if (cached) {
    transformCache.delete(variantKey);
    transformCache.set(variantKey, cached);
    throwIfAborted(signal);
    return variantResponse(cached, autoFormat, ifNoneMatch);
  }
  if (transformPassthrough.has(variantKey)) {
    transformPassthrough.delete(variantKey);
    transformPassthrough.add(variantKey);
    const raw = await waitForSignal(ensureSharedDone(key, value), signal);
    throwIfAborted(signal);
    return rawImageResponse(
      key,
      raw,
      {
        ...tierHeaders,
        ...(autoFormat ? { Vary: "Accept" } : {}),
      },
      ifNoneMatch,
    );
  }
  let pending = transformInFlight.get(variantKey);
  if (!pending) {
    const controller = new AbortController();
    const entry = {
      controller,
      priority,
      waiters: 0,
      settled: false,
      promise: null,
    };
    const task = (async () => {
      const outcome = await transformImage(
        key,
        value,
        width,
        format,
        controller.signal,
        priority,
        tier,
      );
      if (outcome.variant) rememberVariant(variantKey, outcome.variant);
      else if (outcome.cachePassthrough)
        rememberTransformPassthrough(variantKey);
      return outcome;
    })();
    entry.promise = task.finally(() => {
      entry.settled = true;
      if (transformInFlight.get(variantKey) === entry)
        transformInFlight.delete(variantKey);
    });
    entry.promise.catch(() => {});
    transformInFlight.set(variantKey, entry);
    pending = entry;
  }
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    signal?.removeEventListener("abort", onAbort);
    pending.waiters--;
    if (pending.waiters <= 0 && !pending.settled) {
      if (transformInFlight.get(variantKey) === pending)
        transformInFlight.delete(variantKey);
      pending.controller.abort(abortError(signal));
    }
  };
  const onAbort = () => release();
  pending.waiters++;
  if (signal) signal.addEventListener("abort", onAbort, { once: true });
  let outcome;
  try {
    outcome = await waitForSignal(pending.promise, signal);
  } finally {
    release();
  }
  if (outcome.variant)
    return variantResponse(outcome.variant, autoFormat, ifNoneMatch);
  return rawImageResponse(
    key,
    outcome.fallback,
    {
      ...tierHeaders,
      ...(autoFormat ? { Vary: "Accept" } : {}),
    },
    ifNoneMatch,
  );
}

async function fetchMangaImagePrefix(value) {
  const r = await imageRequest(value);
  if (!r.ok)
    throw new Error(
      "This page is unavailable. Retry or choose another edition.",
    );
  if (!r.body) throw new Error("The source returned a non-image page.");
  const reader = r.body.getReader(),
    chunks = [];
  let size = 0,
    done = false,
    type = "",
    dims = null;
  try {
    while (size < IMAGE_META_PREFIX_BYTES && !done) {
      const step = await reader.read();
      if (step.done) {
        done = true;
        break;
      }
      if (!step.value?.length) continue;
      chunks.push(step.value);
      size += step.value.length;
      if (size > MAX_IMAGE_BYTES)
        throw new Error("Page exceeds the 12 MB image limit.");
      const snapshot = concatPrefix(chunks, Math.min(size, IMAGE_META_PREFIX_BYTES));
      if (!type && snapshot.length >= 12) {
        type = imageType(snapshot.subarray(0, 12), r.headers.get("content-type"));
        if (!type) throw new Error("The source returned a non-image page.");
      }
      if (type) {
        dims = imageDimensions(snapshot);
        if (dims) break;
      }
    }
    if (!type || !dims) {
      const snapshot = concatPrefix(chunks, Math.min(size, IMAGE_META_PREFIX_BYTES));
      if (!type && snapshot.length >= 12)
        type = imageType(snapshot.subarray(0, 12), r.headers.get("content-type"));
      if (!type) throw new Error("The source returned a non-image page.");
      dims = imageDimensions(snapshot);
    }
  } catch (e) {
    await reader.cancel().catch(() => {});
    throw e;
  }
  await reader.cancel().catch(() => {});
  if (!dims)
    throw new Error("The source image dimensions could not be read.");
  return { width: dims.width, height: dims.height, type };
}

/** Read and cache page dimensions without downloading the whole image. */
export const IMAGE_META_BATCH_LIMIT = 16;

/** Read metadata for several pages in parallel with a small server-side pool. */
export async function cachedMangaImageMetaBatch(values, concurrency = 4) {
  const results = new Array(values.length);
  let next = 0;
  const worker = async () => {
    while (true) {
      const index = next++;
      if (index >= values.length) return;
      const value = values[index];
      try {
        const meta = await cachedMangaImageMeta(value);
        results[index] = { url: value, ...meta };
      } catch (e) {
        results[index] = {
          url: value,
          error: e instanceof Error ? e.message : "Image dimensions unavailable.",
        };
      }
    }
  };
  const workers = Math.min(
    Math.max(1, Math.floor(concurrency) || 1),
    values.length,
  );
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}

export async function cachedMangaImageMeta(value) {
  const key = mangaImageUrl(value);
  const withPreview = (meta) => {
    const preview = previewByKey.get(key);
    const colorPreview = colorPreviewByKey.get(key);
    return {
      ...meta,
      ...(preview ? { preview } : {}),
      ...(colorPreview ? { colorPreview } : {}),
    };
  };
  const hit = imageMetaCache.get(key);
  if (hit) {
    if (hit.expires > Date.now()) {
      imageMetaCache.delete(key);
      imageMetaCache.set(key, hit);
      return withPreview({ width: hit.width, height: hit.height, type: hit.type });
    }
    imageMetaCache.delete(key);
  }
  const cached = imageCache.get(key);
  if (cached) {
    const dims = imageDimensions(cached.bytes);
    if (dims) {
      rememberImageMeta(key, { ...dims, type: cached.type });
      return withPreview({ width: dims.width, height: dims.height, type: cached.type });
    }
  }
  const pending = imageMetaInFlight.get(key);
  if (pending) return pending;
  const task = (async () => {
    const meta = await fetchMangaImagePrefix(value);
    rememberImageMeta(key, meta);
    return withPreview({ width: meta.width, height: meta.height, type: meta.type });
  })();
  imageMetaInFlight.set(key, task);
  try {
    return await task;
  } finally {
    if (imageMetaInFlight.get(key) === task) imageMetaInFlight.delete(key);
  }
}

function mangaCacheKey(source, action, p) {
  const entries = Object.entries(p)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify([source, action, entries]);
}

function enrichPageDimensions(value) {
  if (!value || !Array.isArray(value.pages)) return value;
  let changed = false;
  const pages = value.pages.map((page) => {
    if (!page || typeof page.url !== "string") return page;
    try {
      const key = mangaImageUrl(page.url);
      const meta = imageMetaCache.get(key);
      const preview = previewByKey.get(key);
      const colorPreview = colorPreviewByKey.get(key);
      const hasDims =
        !page.width &&
        !page.height &&
        meta &&
        meta.expires > Date.now() &&
        meta.width > 0 &&
        meta.height > 0;
      if (hasDims || preview || colorPreview) {
        changed = true;
        return {
          ...page,
          ...(hasDims ? { width: meta.width, height: meta.height } : {}),
          ...(preview && !page.preview ? { preview } : {}),
          ...(colorPreview && !page.colorPreview ? { colorPreview } : {}),
        };
      }
    } catch {}
    return page;
  });
  return changed ? { ...value, pages } : value;
}

/** Single-flight chapter metadata cache with a short per-action TTL. */
export async function cachedMangaResource(source, action, p = {}) {
  const ttl = MANGA_CACHE_TTL[action];
  if (!ttl) return mangaResource(source, action, p);
  const key = mangaCacheKey(source, action, p),
    now = Date.now(),
    hit = mangaCache.get(key);
  if (hit) {
    if (hit.expires > now) {
      mangaCache.delete(key);
      mangaCache.set(key, hit);
      return action === "pages" ? enrichPageDimensions(hit.value) : hit.value;
    }
    mangaCache.delete(key);
  }
  const pending = mangaInFlight.get(key);
  if (pending) return pending;
  const task = (async () => {
    let value = await mangaResource(source, action, p);
    if (action === "pages") value = enrichPageDimensions(value);
    if (value && typeof value === "object") {
      mangaCache.delete(key);
      mangaCache.set(key, { value, expires: Date.now() + ttl });
      while (mangaCache.size > MANGA_CACHE_LIMIT)
        mangaCache.delete(mangaCache.keys().next().value);
    }
    return value;
  })();
  mangaInFlight.set(key, task);
  try {
    return await task;
  } finally {
    if (mangaInFlight.get(key) === task) mangaInFlight.delete(key);
  }
}

/** Return the SHA-256 of the original page bytes, reusing the raw image cache. */
export async function cachedMangaImageHash(value) {
  const key = mangaImageUrl(value);
  const hit = imageHashCache.get(key);
  if (hit) {
    if (hit.expires > Date.now()) {
      imageHashCache.delete(key);
      imageHashCache.set(key, hit);
      return { sha256: hit.sha256 };
    }
    imageHashCache.delete(key);
  }
  const cached = imageCache.get(key);
  if (cached) {
    const sha256 = await sha256Hex(cached.bytes);
    rememberImageHash(key, sha256);
    return { sha256 };
  }
  const pending = imageHashInFlight.get(key);
  if (pending) return pending;
  const task = (async () => {
    const raw = await ensureSharedDone(key, value);
    const sha256 = await sha256Hex(raw.bytes);
    rememberImageHash(key, sha256);
    return { sha256 };
  })();
  imageHashInFlight.set(key, task);
  try {
    return await task;
  } finally {
    if (imageHashInFlight.get(key) === task) imageHashInFlight.delete(key);
  }
}

export function resetMangaCachesForTests() {
  imageCache.clear();
  imageCacheBytes = 0;
  imageInFlight.clear();
  imageMetaCache.clear();
  imageMetaInFlight.clear();
  imageHashCache.clear();
  imageHashInFlight.clear();
  transformCache.clear();
  transformCacheBytes = 0;
  transformInFlight.clear();
  transformPassthrough.clear();
  previewByKey.clear();
  colorPreviewByKey.clear();
  mangaCache.clear();
  mangaInFlight.clear();
  sharpLoader = null;
}
