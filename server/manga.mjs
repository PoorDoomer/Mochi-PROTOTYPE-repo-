import { parseHTML } from "linkedom";
import { expandedSources, expandedManga } from "./manga-expanded.mjs";
import { remote, safeUrl } from "./security.mjs";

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
  JSON.parse(await remote("https://api.mangadex.org" + path, 15000));
const html = async (url) =>
  parseHTML(await remote(url, 15000, "text/html")).document;
const txt = (n) => n?.textContent?.trim() || "";
const chapterTitle = (text) =>
  /^(?:chapter|#)\s*[\d.]+$/i.test(text) ? "" : text;
const attrs = (n, a) => n?.getAttribute(a) || "";
function media(source, id, title, cover, description = "", mal = "") {
  return {
    id: mal ? "mal:manga:" + mal : source + ":" + id,
    title,
    kind: "manga",
    creator: source === "mangadex" ? "MangaDex community" : "Manga source",
    cover,
    description,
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
  const title = a.title.en || a.title["ja-ro"] || Object.values(a.title)[0];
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
    tags: (a.tags || []).map((t) => t.attributes.name.en).slice(0, 8),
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
        ? /^Read1_[A-Za-z0-9_]+_\d+(?:\.\d+)?$/
        : /^[A-Za-z0-9_]+$/;
    if (value.length > 180 || !validId.test(value))
      throw Error("Invalid MangaFreak identifier.");
    const d = await html(
      origin + (action === "pages" ? "/" : "/Manga/") + value,
    );
    if (action === "pages")
      return {
        pages: [...d.querySelectorAll("img#gohere[src]")].map((im, index) => ({
          index,
          url: attrs(im, "src"),
        })),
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
        title: String(p.q || "").slice(0, 150),
        limit: "24",
        offset: String(offset),
        "includes[]": "cover_art",
        "contentRating[]": "safe",
        "order[relevance]": "desc",
      });
      if (p.format === "manhwa") q.set("originalLanguage[]", "ko");
      const d = await dex("/manga?" + q);
      return {
        items: d.data.map(dexMedia),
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
      const base = safeUrl(d.baseUrl).href.replace(/\/$/, "");
      const files =
        p.quality === "original" ? d.chapter.data : d.chapter.dataSaver;
      const folder = p.quality === "original" ? "data" : "data-saver";
      return {
        pages: files.map((f, i) => ({
          index: i,
          url:
            base +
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
        pages: [...d.querySelectorAll("picture img")].map((n, i) => ({
          index: i,
          url: attrs(n, "data-src"),
        })),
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
        pages: [...d.querySelectorAll("section[x-data] > img")].map((n, i) => ({
          index: i,
          url: attrs(n, "src"),
        })),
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
    (["hot.planeptune.us", "official.lowee.us", "scans.lastation.us"].includes(
      u.hostname,
    ) &&
      u.pathname.startsWith("/manga/") &&
      /\.(jpe?g|png|webp)$/i.test(u.pathname));
  if (!allowed)
    throw new Error(
      "This image host is not part of an installed manga source.",
    );
  return u.href;
}
export async function mangaImage(value) {
  const r = await fetch(mangaImageUrl(value), {
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    headers: {
      Accept: "image/avif,image/webp,image/*",
      Referer: value.includes("images.mangafreak.me/")
        ? "https://ww3.mangafreak.me/"
        : value.includes(".mangakatana.com/")
          ? "https://mangakatana.com/"
          : value.includes("rx.qvzr") || value.includes("rx.rzyn.net/")
            ? "https://mangak.io/"
            : value.includes("cdn.asurascans.com/")
              ? "https://asurascans.com/"
              : value.includes("mangadex")
                ? "https://mangadex.org/"
                : /lowee|planeptune|lastation/.test(value)
                  ? "https://weebcentral.com/"
                  : "https://mangapill.com/",
    },
  });
  if (!r.ok)
    throw new Error(
      "This page is unavailable. Retry or choose another edition.",
    );
  const reader = r.body.getReader(),
    chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 12 * 1024 * 1024)
        throw new Error("Page exceeds the 12 MB image limit.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const type =
    bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      ? "image/jpeg"
      : bytes[0] === 137 &&
          bytes[1] === 80 &&
          bytes[2] === 78 &&
          bytes[3] === 71
        ? "image/png"
        : String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
            String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
          ? "image/webp"
          : r.headers.get("content-type") === "image/avif" &&
              String.fromCharCode(...bytes.slice(4, 8)) === "ftyp"
            ? "image/avif"
            : "";
  if (!type) throw Error("The source returned a non-image page.");
  return new Response(bytes, {
    headers: {
      "Content-Type": type,
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
