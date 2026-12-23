import { parseHTML } from "linkedom";
import { remote, secureHttpsUrl } from "./security.mjs";

// Multilingual manga / manhwa / webtoon sources.
// Every adapter keeps the same search -> details -> chapters -> pages contract
// as the original Mochi sources. Fixture tests cover the parsers; upstream
// sites can still rate-limit or change markup.
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const MADARA = {
  mangastarz: {
    id: "mangastarz",
    name: "Manga Starz",
    language: "Arabic",
    languages: ["ar"],
    website: "https://starzmanga.org",
    baseUrl: "https://starzmanga.org",
    imageHosts: [
      "starzmanga.org",
      "starz.starzmanga.org",
      "starz.manga-starz.net",
      "manga-starz.net",
    ],
    unicode: true,
  },
  mangalek: {
    id: "mangalek",
    name: "Mangalek",
    language: "Arabic",
    languages: ["ar"],
    website: "https://mangaleknet.com",
    baseUrl: "https://mangaleknet.com",
    imageHosts: [
      "mangaleknet.com",
      "lekmanga.online",
      "like-manga.net",
      "lekmanga.site",
      "manga-leko.site",
    ],
    unicode: true,
  },
  mangascantrad: {
    id: "mangascantrad",
    name: "Manga-Scantrad",
    language: "French",
    languages: ["fr"],
    website: "https://manga-scantrad.com",
    baseUrl: "https://manga-scantrad.com",
    imageHosts: ["manga-scantrad.com"],
    unicode: true,
  },
  "3asq": {
    id: "3asq",
    name: "3Asq",
    language: "Arabic",
    languages: ["ar"],
    website: "https://3asq.online",
    baseUrl: "https://3asq.online",
    imageHosts: ["3asq.online", "3asq.org"],
    unicode: true,
  },
};

export const worldSources = [
  MADARA.mangastarz,
  MADARA.mangalek,
  {
    id: "azora",
    name: "Azora",
    language: "Arabic",
    languages: ["ar"],
    website: "https://azorafly.com",
    baseUrl: "https://azorafly.com",
    apiUrl: "https://api.azorafly.com",
    imageHosts: [
      "azorafly.com",
      "azoramoon.com",
      "storage.azorafly.com",
      "api.azorafly.com",
    ],
    unicode: true,
  },
  MADARA["3asq"],
  {
    id: "arabtoons",
    name: "Arab Toons",
    language: "Arabic",
    languages: ["ar"],
    website: "https://arabtoons.net",
    baseUrl: "https://arabtoons.net",
    imageHosts: ["arabtoons.net"],
    unicode: true,
  },
  {
    id: "mangarabi",
    name: "Manga Arabi",
    language: "Arabic",
    languages: ["ar"],
    website: "https://mangarabi.com",
    baseUrl: "https://mangarabi.com",
    imageHosts: [
      "mangarabi.com",
      "reader-cdn.mangarabi.com",
      "cdn.mangarabi.com",
    ],
    unicode: true,
  },
  {
    id: "procomic",
    name: "ProComic",
    language: "Arabic",
    languages: ["ar"],
    website: "https://procomic.pro",
    baseUrl: "https://procomic.net",
    imageHosts: [
      "procomic.net",
      "app.procomic.net",
      "app.procomic.im",
      "cdn1.procomic.net",
      "cdn3.procomic.net",
    ],
    unicode: true,
  },
  {
    id: "mangatime",
    name: "Manga Time",
    language: "Arabic",
    languages: ["ar"],
    website: "https://mangatime.org",
    baseUrl: "https://mangatime.org",
    imageHosts: ["mangatime.org"],
    unicode: true,
  },
  {
    id: "teamx",
    name: "Team X",
    language: "Arabic",
    languages: ["ar"],
    website: "https://fareeqx.com",
    baseUrl: "https://fareeqx.com",
    imageHosts: ["fareeqx.com", "cdn.fareeqx.com"],
    unicode: true,
  },
  {
    id: "webtoonfr",
    name: "WEBTOON Français",
    language: "French (official)",
    languages: ["fr"],
    website: "https://www.webtoons.com/fr/",
    baseUrl: "https://www.webtoons.com",
    imageHosts: [
      "webtoon-phinf.pstatic.net",
      "swebtoon-phinf.pstatic.net",
    ],
    unicode: true,
  },
  {
    id: "mangaskai",
    name: "Mangas Kaï",
    language: "French",
    languages: ["fr"],
    website: "https://mangaskai.com",
    baseUrl: "https://mangaskai.com",
    imageHosts: ["mangaskai.com"],
    unicode: true,
  },
  {
    id: "poseidonscans",
    name: "Poseidon Scans",
    language: "French",
    languages: ["fr"],
    website: "https://poseidon-scans.net",
    baseUrl: "https://poseidon-scans.net",
    imageHosts: ["poseidon-scans.net"],
    imagePathPatterns: [
      /^\/api\/chapters\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[0-9a-f-]+$/i,
    ],
    unicode: true,
  },
  {
    id: "sushiscan",
    name: "SushiScan",
    language: "French",
    languages: ["fr"],
    website: "https://sushiscan.net",
    baseUrl: "https://sushiscan.net",
    imageHosts: ["sushiscan.net"],
  },
  MADARA.mangascantrad,
  {
    id: "ganganonline",
    name: "Gangan Online",
    language: "Japanese (official)",
    languages: ["ja"],
    website: "https://www.ganganonline.com",
    baseUrl: "https://www.ganganonline.com",
    imageHosts: ["ganganonline.com"],
    unicode: true,
  },
  {
    id: "inmanga",
    name: "InManga",
    language: "Spanish",
    languages: ["es"],
    website: "https://inmanga.com",
    baseUrl: "https://inmanga.com",
    imageHosts: ["cdn1.intomanga.com", "inmanga.com"],
    unicode: true,
  },
  {
    id: "mangaoni",
    name: "MangaOni",
    language: "Spanish",
    languages: ["es"],
    website: "https://manga-oni.com",
    baseUrl: "https://manga-oni.com",
    imageHosts: ["manga-oni.com"],
    unicode: true,
  },
  {
    id: "mangaworld",
    name: "MangaWorld",
    language: "Italian",
    languages: ["it"],
    website: "https://www.mangaworld.me",
    baseUrl: "https://www.mangaworld.me",
    imageHosts: ["mangaworld.me", "mangaworld.ac"],
    unicode: true,
  },
  {
    id: "tuttoanimemanga",
    name: "Tutto Anime Manga",
    language: "Italian",
    languages: ["it"],
    website: "https://tuttoanimemanga.net",
    baseUrl: "https://tuttoanimemanga.net",
    imageHosts: ["tuttoanimemanga.net"],
    unicode: true,
  },
  {
    id: "kiryuu",
    name: "Kiryuu",
    language: "Indonesian",
    languages: ["id"],
    website: "https://v8.kiryuu.to",
    baseUrl: "https://v8.kiryuu.to",
    imageHosts: ["v8.kiryuu.to", "kiryuu.to", "kiryuu.id", "kiryuu.io"],
  },
];
const sourceMap = new Map(worldSources.map((source) => [source.id, source]));
const byImageHost = new Map();
for (const source of worldSources)
  for (const host of source.imageHosts) byImageHost.set(host, source);

export function worldImageAllowed(url) {
  const host = url.hostname.toLowerCase();
  const hasImageExtension = /\.(?:jpe?g|png|webp|gif|avif)$/i.test(url.pathname);
  for (const [allowed, source] of byImageHost) {
    if (host !== allowed && !host.endsWith("." + allowed)) continue;
    if (hasImageExtension) return true;
    if (
      source.imagePathPatterns?.some((pattern) => pattern.test(url.pathname))
    )
      return true;
  }
  return false;
}
export function worldImageReferer(url) {
  const host = url.hostname.toLowerCase();
  for (const [allowed, source] of byImageHost) {
    if (host === allowed || host.endsWith("." + allowed))
      return source.baseUrl + "/";
  }
  return "";
}

const txt = (node) => node?.textContent?.trim().replace(/\s+/g, " ") || "";
const attr = (node, name) => node?.getAttribute(name) || "";
const ENTITIES = {
  nbsp: " ",
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  middot: "·",
  bull: "•",
  copy: "©",
  reg: "®",
  trade: "™",
};
function decodeEntities(value) {
  return String(value ?? "")
    .replace(/&#x([0-9a-f]+);?/gi, (_, code) => {
      try {
        return String.fromCodePoint(parseInt(code, 16));
      } catch {
        return "";
      }
    })
    .replace(/&#(\d+);?/g, (_, code) => {
      try {
        return String.fromCodePoint(Number(code));
      } catch {
        return "";
      }
    })
    .replace(/&([a-z][a-z0-9]+);/gi, (match, name) => {
      return ENTITIES[name.toLowerCase()] ?? match;
    });
}
const stripHtml = (value) => {
  const raw = String(value ?? "");
  const strip = (input) =>
    input
      .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]*>/g, " ");
  let plain = decodeEntities(strip(raw));
  // Some WordPress/Arabic feeds return double-encoded HTML; normalize twice.
  plain = decodeEntities(strip(plain));
  return plain.replace(/\s+/g, " ").trim();
};
const cleanNumber = (value) => {
  const match = String(value || "").match(
    /(?:chapter|chapitre|chap|ch\.?|cap[ií]tulo|capitolo|bölüm|tom|vol(?:ume)?|فصل|第)?\s*([0-9]+(?:\.[0-9]+)?)/i,
  );
  return match?.[1] || "";
};
function decodeBase64(value) {
  const clean = String(value || "").replace(/\s+/g, "");
  if (typeof atob === "function")
    return new TextDecoder().decode(
      Uint8Array.from(atob(clean), (char) => char.charCodeAt(0)),
    );
  return Buffer.from(clean, "base64").toString("utf8");
}
function extractJsonArray(text, marker) {
  const at = text.indexOf(marker);
  if (at < 0) return null;
  const start = text.indexOf("[", at + marker.length);
  if (start < 0) return null;
  let depth = 0,
    quote = "",
    escaped = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === "[") depth++;
    else if (char === "]" && --depth === 0) {
      try {
        const value = JSON.parse(text.slice(start, i + 1));
        return Array.isArray(value) ? value : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}
function readerImages(doc, extraSelectors = []) {
  const urls = [];
  for (const script of doc.querySelectorAll("script")) {
    let code = script.textContent || attr(script, "src") || "";
    const embedded = code.match(
      /data:text\/javascript;base64,([A-Za-z0-9+/=]+)/,
    );
    if (embedded)
      try {
        code = decodeBase64(embedded[1]);
      } catch {}
    if (!/ts_reader|images/i.test(code)) continue;
    const marker = code.includes("ts_reader.run(")
      ? '"images"'
      : '"images"';
    const images = extractJsonArray(code, marker);
    if (images?.length) {
      urls.push(...images.map((value) => String(value || "")));
      break;
    }
  }
  if (!urls.length)
    for (const selector of [
      "img.wp-manga-chapter-img",
      ".reading-content img",
      ...extraSelectors,
    ]) {
      const nodes = [...doc.querySelectorAll(selector)];
      if (!nodes.length) continue;
      for (const node of nodes) {
        const value =
          attr(node, "data-src") ||
          attr(node, "data-lazy-src") ||
          attr(node, "data-original") ||
          attr(node, "src");
        if (value) urls.push(value);
      }
      if (urls.length) break;
    }
  return urls;
}
function pathId(base, href) {
  if (typeof href !== "string" || !href) return "";
  try {
    const target = new URL(href, base + "/");
    const origin = new URL(base);
    if (
      target.protocol !== "https:" ||
      target.username ||
      target.password ||
      target.origin !== origin.origin
    )
      return "";
    const path = target.pathname.replace(/^\/+/, "").replace(/\/+$/, "");
    if (
      !path ||
      path.length > 400 ||
      path.split("/").some((part) => !part || part === "." || part === "..")
    )
      return "";
    return path;
  } catch {
    return "";
  }
}
const SAFE_PATH = /^[A-Za-z0-9._~%!$&'()*+,;=:@/-]{1,400}$/;
function checkPath(value, base) {
  if (
    typeof value !== "string" ||
    !SAFE_PATH.test(value) ||
    value.startsWith("/") ||
    value.includes("//") ||
    value.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw new Error("Invalid manga or chapter identity.");
  const target = new URL(value, base + "/");
  if (target.origin !== new URL(base).origin)
    throw new Error("Invalid manga or chapter identity.");
  return target.href;
}
function imageUrl(base, value) {
  return secureHttpsUrl(String(value || "").trim(), base + "/");
}
function azoraMedia(source, item) {
  const id = String(item.slug || "");
  if (!/^[A-Za-z0-9._:%-]{1,220}$/.test(id)) return null;
  const tags = (item.genres || []).map((genre) => genre.name);
  if (item.seriesType) tags.push(item.seriesType);
  return sourceMedia(source, id, {
    title: item.postTitle || id,
    cover: item.featuredImage || item.featuredImageCL || "",
    creator: item.studio || "",
    description: item.postContent || "",
    tags,
    url: source.baseUrl + "/series/" + encodeURIComponent(id),
  });
}
async function azora(source, action, p) {
  const base = source.baseUrl;
  const api = source.apiUrl;
  const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
  const page = 1 + Math.floor(offset / 18);
  const headers = { Origin: base, Referer: base + "/" };
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    const data = await json(
      api +
        "/api/query?" +
        new URLSearchParams({
          perPage: "18",
          searchTerm: q,
          page: String(page),
          orderBy: q ? "totalViews" : "lastChapterAddedAt",
          orderDirection: "desc",
        }),
      { headers },
    );
    const items = (data.posts || [])
      .filter((post) => post && post.isNovel !== true)
      .map((post) => azoraMedia(source, post))
      .filter(Boolean);
    return {
      items,
      next:
        Number(data.totalCount || 0) > page * 18 ? offset + 18 : null,
    };
  }
  const parts = String(p.id || "").split("/");
  const slug = parts[0] || "";
  if (!/^[A-Za-z0-9._:%-]{1,220}$/.test(slug))
    throw new Error("Invalid manga or chapter identity.");
  if (action === "pages") {
    const chapterSlug = parts[1] || "";
    if (!/^[A-Za-z0-9._-]{1,220}$/.test(chapterSlug))
      throw new Error("Invalid manga or chapter identity.");
    const doc = await html(
      base + "/series/" + encodeURIComponent(slug) + "/" + encodeURIComponent(chapterSlug),
    );
    const urls = [...doc.querySelectorAll("img[data-reader-page-image], .comic-images-wrapper img")]
      .map((image) => attr(image, "src") || attr(image, "data-src"))
      .filter(Boolean);
    return {
      pages: urls
        .map((url, index) => ({ index, url: imageUrl(base, url) }))
        .filter((page) => page.url),
    };
  }
  const data = await json(
    api + "/api/post?postSlug=" + encodeURIComponent(slug),
    { headers },
  );
  const post = data.post;
  if (!post) throw new Error("This manga edition is unavailable.");
  if (action === "details") return { media: azoraMedia(source, post) };
  if (action === "chapters") {
    let chapters = post.chapters || [];
    if (
      Number(data.totalChapterCount || 0) > chapters.length &&
      data.totalChapterCount <= 500
    ) {
      try {
        const full = await json(api + "/api/chapters?postId=" + encodeURIComponent(post.id), { headers });
        const fetched = full.post?.chapters || full.chapters || [];
        if (fetched.length > chapters.length) chapters = fetched;
      } catch {}
    }
    return {
      chapters: chapters
        .filter(
          (chapter) =>
            chapter &&
            chapter.slug &&
            !chapter.isLocked &&
            chapter.isAccessible !== false,
        )
        .map((chapter) => ({
          id: slug + "/" + chapter.slug,
          number: cleanNumber(String(chapter.number ?? "")) || String(chapter.number ?? ""),
          title: chapter.title || "",
          language: "ar",
          group: "Azora",
        }))
        .filter((chapter) => chapter.number)
        .sort((a, b) => Number(a.number) - Number(b.number)),
      next: null,
    };
  }
  throw new Error("Unsupported manga resource.");
}
function sourceMedia(source, id, { title, cover, creator = "", description = "", tags = [], url, year = 0 }) {
  const sourceUrl = url || checkPath(id, source.baseUrl);
  const lowered = tags.map((tag) => String(tag).toLowerCase());
  const format = lowered.some((tag) => /manhwa|webtoon/.test(tag))
    ? "manhwa"
    : lowered.some((tag) => /manhua/.test(tag))
      ? "manhua"
      : undefined;
  return {
    id: source.id + ":" + id,
    sourceId: id,
    mangaSource: source.id,
    sourceType: "manga",
    title: stripHtml(title) || "Untitled",
    cover: imageUrl(source.baseUrl, cover),
    languages: source.languages,
    creator: stripHtml(creator) || source.name,
    description: stripHtml(description),
    tags: [...new Set(tags.map(stripHtml).filter(Boolean))].slice(0, 14),
    kind: "manga",
    source: source.name,
    year: Number(year) || 0,
    total: 100,
    unit: "%",
    url: sourceUrl,
    ...(format ? { format } : {}),
  };
}
const html = async (url, options = {}) =>
  parseHTML(
    await remote(url, 15000, "text/html,application/xhtml+xml", {
      followSameOrigin: true,
      userAgent: BROWSER_UA,
      ...options,
    }),
  ).document;
const json = async (url, options = {}) =>
  JSON.parse(
    await remote(url, 15000, "application/json", {
      userAgent: BROWSER_UA,
      ...options,
    }),
  );
const post = (url, body, headers = {}) =>
  remote(url, 15000, "text/html,application/json", {
    method: "POST",
    body,
    contentType: "application/x-www-form-urlencoded; charset=UTF-8",
    followSameOrigin: true,
    headers: {
      "X-Requested-With": "XMLHttpRequest",
      ...headers,
    },
    userAgent: BROWSER_UA,
  });

const MADARA_CHAPTER_LINK =
  "li.wp-manga-chapter a[href], .wp-manga-chapter a[href], a[href*='/chapter-'], a[href*='/chapitre-'], a[href*='/capitolo-'], a[href*='/chapter/']";
async function madaraChapters(source, doc, pageUrl) {
  const pageId = pathId(source.baseUrl, pageUrl);
  const sameSeries = (link) => {
    const id = pathId(source.baseUrl, attr(link, "href"));
    return id && (!pageId || id.startsWith(pageId + "/")) ? id : "";
  };
  const collect = (root) =>
    [...root.querySelectorAll(MADARA_CHAPTER_LINK)].filter(sameSeries);
  let links = collect(doc);
  if (!links.length) {
    try {
      const raw = await post(
        pageUrl.replace(/\/?$/, "/") + "ajax/chapters/?t=1",
        "",
        { Referer: pageUrl },
      );
      if (!/<!doctype|<html/i.test(raw))
        links = collect(parseHTML(raw).document);
    } catch {}
  }
  if (!links.length) {
    const htmlText = doc.documentElement?.outerHTML || "";
    const postId =
      attr(doc.querySelector("input.rating-post-id"), "value") ||
      attr(doc.querySelector("input#rating-post-id"), "value") ||
      attr(doc.querySelector(".rating-post-id"), "value") ||
      htmlText.match(/rating-post-id["']?\s+value=["'](\d+)["']/i)?.[1] ||
      htmlText.match(/["']manga_id["']\s*:\s*["']?(\d+)/i)?.[1] ||
      doc.querySelector("#manga-chapters-holder")?.getAttribute("data-id") ||
      "";
    if (postId)
      try {
        links = collect(
          parseHTML(
            await post(
              source.baseUrl + "/wp-admin/admin-ajax.php",
              "action=manga_get_chapters&manga=" + encodeURIComponent(postId),
              { Referer: pageUrl },
            ),
          ).document,
        );
      } catch {}
  }
  const seen = new Set();
  const chapters = [];
  for (const link of links) {
    const id = pathId(source.baseUrl, attr(link, "href"));
    if (!id || seen.has(id) || /\/manga\/?$/.test(id)) continue;
    seen.add(id);
    const label = txt(link);
    const number = cleanNumber(label) || cleanNumber(id.split("/").pop());
    if (!number) continue;
    chapters.push({
      id,
      number,
      title: /^chapter\s*[\d.]+$/i.test(label) ? "" : label,
      language: source.languages[0],
      group: source.name,
    });
  }
  chapters.sort((a, b) => Number(a.number) - Number(b.number));
  return chapters;
}

async function madara(source, action, p) {
  const base = source.baseUrl;
  const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
  const page = 1 + Math.floor(offset / 10);
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    const url = q
      ? base + "/" + (page > 1 ? "page/" + page + "/" : "") + "?s=" + encodeURIComponent(q) + "&post_type=wp-manga"
      : base + "/manga/" + (page > 1 ? "page/" + page + "/" : "") + "?m_orderby=views";
    const doc = await html(url);
    const cards = [
      ...doc.querySelectorAll(
        ".c-tabs-item__content, .page-item-detail, .manga__item, .post-title h3",
      ),
    ];
    const seen = new Set();
    const items = [];
    for (const card of cards) {
      const link =
        card.matches?.("a") ? card : card.querySelector('a[href*="/manga/"]');
      const href = attr(link, "href");
      const id = pathId(base, href);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const title =
        txt(card.querySelector(".post-title h3, .post-title h1, h3")) ||
        attr(link, "title") ||
        txt(link);
      if (!title) continue;
      const image = card.querySelector("img");
      const cover =
        attr(image, "data-src") ||
        attr(image, "data-lazy-src") ||
        attr(image, "data-original") ||
        attr(image, "src");
      items.push(
        sourceMedia(source, id, {
          title,
          cover,
          tags: [...card.querySelectorAll(".genres a, .mg_genres a")].map(txt),
        }),
      );
      if (items.length >= 24) break;
    }
    return { items, next: items.length >= 10 ? offset + 10 : null };
  }
  if (action === "pages") {
    const id = checkPath(p.id, base);
    const doc = await html(id);
    const images = readerImages(doc);
    return {
      pages: images
        .map((url, index) => ({ index, url: imageUrl(base, url) }))
        .filter((page) => page.url),
    };
  }
  const id = checkPath(p.id, base);
  const doc = await html(id);
  if (action === "details") {
    const image = doc.querySelector(
      ".summary_image img, .c-image-hover img, .manga-cover img",
    );
    return {
      media: sourceMedia(source, p.id, {
        title:
          txt(doc.querySelector(".post-title h1, .post-title h3, h1")) ||
          p.id,
        cover:
          attr(image, "data-src") ||
          attr(image, "data-lazy-src") ||
          attr(image, "src"),
        creator: txt(doc.querySelector(".author-content a, .author-content")),
        description: txt(
          doc.querySelector(".manga-excerpt") ||
            doc.querySelector(".summary__content") ||
            doc.querySelector(".description-summary") ||
            doc.querySelector(".summary_content"),
        ),
        tags: [...doc.querySelectorAll(".genres-content a, .manga-genre a")].map(txt),
      }),
    };
  }
  if (action === "chapters")
    return { chapters: await madaraChapters(source, doc, id), next: null };
  throw new Error("Unsupported manga resource.");
}

async function sushiscan(source, action, p) {
  const base = source.baseUrl;
  const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
  const page = 1 + Math.floor(offset / 10);
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    const url = q
      ? base + "/page/" + page + "/?s=" + encodeURIComponent(q)
      : base + "/catalogue/?page=" + page + "&order=popular";
    const doc = await html(url);
    const cards = [
      ...doc.querySelectorAll(
        ".utao .uta .imgu, .listupd .bs .bsx, .listo .bs .bsx, .bs .bsx",
      ),
    ];
    const seen = new Set();
    const items = [];
    for (const card of cards) {
      const link = card.querySelector("a[href]") || card;
      const id = pathId(base, attr(link, "href"));
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const image = card.querySelector("img");
      const title =
        attr(link, "title") ||
        txt(card.querySelector(".tt")) ||
        attr(image, "alt") ||
        txt(card);
      if (!title) continue;
      items.push(
        sourceMedia(source, id, {
          title,
          cover:
            attr(image, "data-src") ||
            attr(image, "data-lazy-src") ||
            attr(image, "src"),
        }),
      );
      if (items.length >= 24) break;
    }
    return { items, next: items.length >= 10 ? offset + 10 : null };
  }
  if (action === "pages") {
    const id = checkPath(p.id, base);
    const doc = await html(id);
    const urls = readerImages(doc, ["div#readerarea img"]);
    return {
      pages: urls
        .map((url, index) => ({ index, url: imageUrl(base, url) }))
        .filter((page) => page.url),
    };
  }
  const id = checkPath(p.id, base);
  const doc = await html(id);
  if (action === "details") {
    const image = doc.querySelector(".thumb img, .thumbheader img");
    const info = txt(doc.querySelector(".infotable"));
    return {
      media: sourceMedia(source, p.id, {
        title: txt(doc.querySelector("h1.entry-title, .entry-title")) || p.id,
        cover:
          attr(image, "data-src") ||
          attr(image, "data-lazy-src") ||
          attr(image, "src"),
        creator:
          txt(doc.querySelector(".infotable tr:last-child td")) ||
          info.match(/Auteur\s*:?\s*([^\n]+)/i)?.[1] ||
          "",
        description: txt(
          doc.querySelector(".entry-content[itemprop=description], .summary__content, .entry-content"),
        ),
        tags: [...doc.querySelectorAll(".manga-genre a, .genredetails a, .genres a")].map(txt),
      }),
    };
  }
  if (action === "chapters") {
    const seen = new Set();
    const chapters = [];
    for (const link of doc.querySelectorAll(
      "#chapterlist li a[href], div.bxcl li a[href], div.cl li a[href], #chapterlist a[href]",
    )) {
      const href = attr(link, "href");
      const cid = pathId(base, href);
      if (!cid || seen.has(cid)) continue;
      seen.add(cid);
      const label =
        txt(link.querySelector(".chapternum, .lch a")) || txt(link);
      const number = cleanNumber(label) || cleanNumber(cid.split("/").pop());
      if (!number) continue;
      chapters.push({
        id: cid,
        number,
        title: /^chapter\s*[\d.]+$/i.test(label) ? "" : label,
        language: source.languages[0],
        group: source.name,
      });
    }
    chapters.sort((a, b) => Number(a.number) - Number(b.number));
    return { chapters, next: null };
  }
  throw new Error("Unsupported manga resource.");
}

function nextData(doc) {
  const data = doc.querySelector("script#__NEXT_DATA__")?.textContent || "";
  if (!data.trim()) throw new Error("The source changed its page format.");
  return JSON.parse(data);
}
function ganganMedia(source, item) {
  return sourceMedia(source, String(item.titleId), {
    title: item.title || item.header || item.name || String(item.titleId),
    cover: item.imageUrl || "",
    tags: item.isNovel ? ["Novel"] : [],
  });
}

async function ganganonline(source, action, p) {
  const base = source.baseUrl;
  const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    const doc = await html(
      q
        ? base + "/search/result?keyword=" + encodeURIComponent(q)
        : base + "/rensai",
    );
    const data = nextData(doc).props?.pageProps?.data || {};
    const entries = q
      ? (data.sections || []).flatMap((section) => section.titleLinks || [])
      : (data.titleSections || []).flatMap((section) => section.titles || []);
    const items = entries
      .filter((item) => item && item.titleId && item.isNovel !== true)
      .slice(0, 48)
      .map((item) => ganganMedia(source, item));
    return { items, next: null };
  }
  const numeric = String(p.id || "").split("/");
  if (!/^\d{1,12}$/.test(numeric[0] || ""))
    throw new Error("Invalid manga or chapter identity.");
  if (action === "pages") {
    if (!/^\d{1,12}$/.test(numeric[1] || ""))
      throw new Error("Invalid manga or chapter identity.");
    const doc = await html(base + "/title/" + numeric[0] + "/chapter/" + numeric[1]);
    const data = nextData(doc).props?.pageProps?.data || {};
    return {
      pages: (data.pages || [])
        .map((page, index) => {
          const url =
            page?.image?.imageUrl || page?.linkImage?.imageUrl || "";
          return { index, url: imageUrl(base, url) };
        })
        .filter((page) => page.url),
    };
  }
  const doc = await html(base + "/title/" + numeric[0]);
  const data = nextData(doc).props?.pageProps?.data?.default;
  if (!data) throw new Error("This manga edition is unavailable.");
  if (action === "details")
    return {
      media: sourceMedia(source, numeric[0], {
        title: data.titleName || numeric[0],
        cover: data.imageUrl || "",
        creator: data.author || "",
        description: data.description || "",
      }),
    };
  if (action === "chapters")
    return {
      chapters: (data.chapters || [])
        .filter((chapter) => chapter?.id && (chapter.status == null || chapter.status >= 4))
        .map((chapter) => {
          const label =
            [chapter.mainText, chapter.subText].filter(Boolean).join(" - ");
          return {
            id: numeric[0] + "/" + chapter.id,
            number: cleanNumber(chapter.mainText) || String(chapter.id),
            title: label,
            language: "ja",
            group: "Gangan Online",
          };
        })
        .sort((a, b) => Number(a.number) - Number(b.number)),
      next: null,
    };
  throw new Error("Unsupported manga resource.");
}

async function inmanga(source, action, p) {
  const base = source.baseUrl;
  const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
  const page = 1 + Math.floor(offset / 10);
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    const body = new URLSearchParams({
      "filter[generes][]": "-1",
      "filter[queryString]": q,
      "filter[skip]": String((page - 1) * 10),
      "filter[take]": "10",
      "filter[sortby]": "1",
      "filter[broadcastStatus]": "0",
      "filter[onlyFavorites]": "false",
      d: "",
    }).toString();
    const htmlText = await post(base + "/manga/getMangasConsultResult", body, {
      Referer: base + "/",
    });
    const doc = parseHTML(htmlText).document;
    const links = [...doc.querySelectorAll("body > a, a[href*='/ver/manga/']")];
    const seen = new Set();
    const items = [];
    for (const link of links) {
      const href =
        attr(link, "href") || attr(link.querySelector("a[href]"), "href");
      const id = pathId(base, href);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const image = link.querySelector("img");
      const title =
        txt(link.querySelector("h4.m0, h4")) ||
        attr(image, "alt") ||
        txt(link);
      if (!title) continue;
      items.push(
        sourceMedia(source, id, {
          title,
          cover:
            attr(image, "data-src") || attr(image, "data-lazy-src") || attr(image, "src"),
        }),
      );
    }
    return { items, next: items.length >= 10 ? offset + 10 : null };
  }
  if (action === "pages") {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(String(p.id || "")))
      throw new Error("Invalid manga or chapter identity.");
    const doc = await html(
      base + "/chapter/chapterIndexControls?identification=" + encodeURIComponent(p.id),
    );
    const chapterId =
      attr(doc.querySelector("input#ChapterIdentification"), "value") ||
      attr(doc.querySelector("input[name=ChapterIdentification]"), "value");
    const mangaId =
      attr(doc.querySelector("input#MangaIdentification"), "value") ||
      attr(doc.querySelector("input[name=MangaIdentification]"), "value");
    if (!chapterId || !mangaId)
      throw new Error("The source changed its chapter format.");
    return {
      pages: [...doc.querySelectorAll("img.ImageContainer")]
        .map((image, index) => ({
          index,
          url: imageUrl(
            base,
            "https://cdn1.intomanga.com/i/m/" +
              encodeURIComponent(mangaId) +
              "/c/" +
              encodeURIComponent(chapterId) +
              "/o/" +
              encodeURIComponent(attr(image, "id")) +
              ".jpg",
          ),
        }))
        .filter((page) => page.url),
    };
  }
  const id = String(p.id || "");
  const doc = await html(checkPath(id, base));
  if (action === "details") {
    const image = doc.querySelector("div.col-md-3 .panel.widget img, div.col-md-3 img");
    return {
      media: sourceMedia(source, p.id, {
        title: txt(doc.querySelector("div.col-md-9 h1, h1")) || p.id,
        cover: attr(image, "src") || attr(image, "data-src"),
        description: txt(doc.querySelector("div.col-md-9 .panel-body, .panel-body")),
      }),
    };
  }
  if (action === "chapters") {
    const mangaId = id.split("/").pop();
    const raw = await remote(
      base + "/chapter/getall?mangaIdentification=" + encodeURIComponent(mangaId),
      15000,
      "application/json",
      {
        userAgent: BROWSER_UA,
        headers: {
          "X-Requested-With": "XMLHttpRequest",
          Referer: base + "/",
        },
      },
    );
    const data = JSON.parse(raw);
    const parsed =
      typeof data.data === "string" ? JSON.parse(data.data) : data.data || data;
    const entries = parsed?.result || parsed?.chapters || data?.result || [];
    return {
      chapters: entries
        .map((chapter) => {
          const cid = String(
            chapter.identification || chapter.Identification || chapter.id || "",
          );
          const number = String(
            chapter.friendlyChapterNumber ??
              chapter.FriendlyChapterNumber ??
              chapter.number ??
              chapter.Number ??
              "",
          );
          return {
            id: cid,
            number: cleanNumber(number) || number,
            title: number ? "Chapter " + number : "",
            language: "es",
            group: "InManga",
          };
        })
        .filter((chapter) => chapter.id && chapter.number)
        .sort((a, b) => Number(a.number) - Number(b.number)),
      next: null,
    };
  }
  throw new Error("Unsupported manga resource.");
}

async function mangaoni(source, action, p) {
  const base = source.baseUrl;
  const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
  const page = 1 + Math.floor(offset / 20);
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    const doc = await html(
      q
        ? base + "/buscar?q=" + encodeURIComponent(q) + "&p=" + page
        : base + "/directorio?genero=false&estado=false&filtro=visitas&tipo=false&adulto=0&orden=desc&p=" + page,
    );
    const cards = [...doc.querySelectorAll("#article-div > div, #article-div a")];
    const seen = new Set();
    const items = [];
    for (const card of cards) {
      const link =
        card.matches?.("a") ? card : card.querySelector("a[href]") || card;
      const id = pathId(base, attr(link, "href"));
      if (
        !id ||
        seen.has(id) ||
        /^(directorio|buscar|recientes|genero|demografia)(\/|$)/.test(id)
      )
        continue;
      seen.add(id);
      const image = card.querySelector("img");
      const title =
        txt(card.querySelector("a")) ||
        attr(image, "alt") ||
        txt(card.querySelector("div:last-child")) ||
        txt(link);
      if (!title) continue;
      items.push(
        sourceMedia(source, id, {
          title,
          cover:
            attr(image, "data-src") || attr(image, "data-lazy-src") || attr(image, "src"),
        }),
      );
      if (items.length >= 24) break;
    }
    return { items, next: items.length >= 20 ? offset + 20 : null };
  }
  if (action === "pages") {
    const id = checkPath(p.id, base);
    const doc = await html(id);
    const script = [...doc.querySelectorAll("script")]
      .map((node) => node.textContent || "")
      .find((code) => code.includes("unicap"));
    const encoded =
      script?.match(/unicap[^'"]*['"]([A-Za-z0-9+/=]+)['"]/i)?.[1] ||
      script?.match(/['"]([A-Za-z0-9+/=]{24,})['"]/)?.[1];
    if (!encoded) throw new Error("The source changed its chapter format.");
    const decoded = decodeBase64(
      encoded.slice(0, encoded.length - (encoded.length % 4)),
    );
    const path = decoded.slice(0, decoded.indexOf("||"));
    const list = decoded.slice(decoded.indexOf("[") + 1, decoded.lastIndexOf("]"));
    const urls = list
      .split(",")
      .map((part) => part.trim().replace(/^["']|["']$/g, ""))
      .filter(Boolean)
      .map((part) => path + part);
    return {
      pages: urls
        .map((url, index) => ({ index, url: imageUrl(base, url) }))
        .filter((page) => page.url),
    };
  }
  const id = checkPath(p.id, base);
  const doc = await html(id);
  if (action === "details") {
    const image = doc.querySelector("img[src*=cover], img[data-src*=cover], .cover img");
    return {
      media: sourceMedia(source, p.id, {
        title: txt(doc.querySelector("h1")) || p.id,
        cover: attr(image, "src") || attr(image, "data-src"),
        creator: txt(doc.querySelector("#info-i")).match(/Autor:\s*(.*?)(?:Fecha:|$)/i)?.[1]?.trim() || "",
        description: txt([...doc.querySelectorAll("div#sinopsis")].pop()),
        tags: [...doc.querySelectorAll("div#categ a")].map(txt),
      }),
    };
  }
  if (action === "chapters")
    return {
      chapters: [...doc.querySelectorAll("div#c_list a[href]")]
        .map((link) => {
          const label = txt(link);
          const chapterId = pathId(base, attr(link, "href"));
          const number =
            cleanNumber(attr(link.querySelector("span"), "data-num")) ||
            cleanNumber(label);
          return {
            id: chapterId,
            number,
            title: label,
            language: "es",
            group: "MangaOni",
          };
        })
        .filter((chapter) => chapter.id && chapter.number)
        .sort((a, b) => Number(a.number) - Number(b.number)),
      next: null,
    };
  throw new Error("Unsupported manga resource.");
}

async function mangaworld(source, action, p) {
  const base = source.baseUrl;
  const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
  const page = 1 + Math.floor(offset / 24);
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    const doc = await html(
      base + "/archive?" + new URLSearchParams({ keyword: q, page: String(page) }),
    );
    const seen = new Set();
    const items = [];
    for (const card of doc.querySelectorAll(".archive-grid .archive-card, article.card")) {
      const link = card.querySelector(".card-title a[href], .card-cover a[href]");
      const id = pathId(base, attr(link, "href"));
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const image = card.querySelector(".card-cover img");
      const title =
        attr(link, "title") || txt(card.querySelector(".card-title")) || txt(link);
      if (!title) continue;
      items.push(
        sourceMedia(source, id, {
          title,
          cover:
            attr(image, "src") ||
            attr(image, "data-src") ||
            attr(image, "data-lazy-src"),
        }),
      );
    }
    return { items, next: doc.querySelector(".pager a[rel=next]") ? offset + 24 : null };
  }
  if (action === "pages") {
    const id = checkPath(p.id, base);
    const url = new URL(id, base + "/");
    if (!url.searchParams.has("style")) url.searchParams.set("style", "list");
    const doc = await html(url.href);
    return {
      pages: [...doc.querySelectorAll("img.reader-page")]
        .map((image, index) => ({
          index,
          url: imageUrl(base, attr(image, "src") || attr(image, "data-src")),
        }))
        .filter((page) => page.url),
    };
  }
  const id = checkPath(p.id, base);
  const doc = await html(id);
  if (action === "details") {
    const info = doc.querySelector(".manga-info");
    const image = doc.querySelector(".manga-cover img");
    return {
      media: sourceMedia(source, p.id, {
        title: txt(info?.querySelector("h1.manga-title") || doc.querySelector("h1")) || p.id,
        cover: attr(image, "src") || attr(image, "data-src"),
        creator: txt(info?.querySelector(".manga-facts a[href*='author=']")),
        description: txt(doc.querySelector(".manga-plot")),
        tags: [...doc.querySelectorAll(".manga-tags a, .manga-facts a[href*='genre=']")].map(txt),
      }),
    };
  }
  if (action === "chapters")
    return {
      chapters: [...doc.querySelectorAll(".volume-list .ch-row")]
        .map((row) => {
          const link = row.querySelector("a.ch[href]");
          const label = txt(row.querySelector(".ch-name")) || txt(link);
          const chapterId = pathId(base, attr(link, "href"));
          return {
            id: chapterId,
            number: cleanNumber(label),
            title: label,
            language: "it",
            group: "MangaWorld",
          };
        })
        .filter((chapter) => chapter.id && chapter.number)
        .sort((a, b) => Number(a.number) - Number(b.number)),
      next: null,
    };
  throw new Error("Unsupported manga resource.");
}

function pizzaMedia(source, comic) {
  const id = pathId(source.baseUrl, comic.url);
  if (!id) return null;
  return sourceMedia(source, id, {
    title: comic.title,
    cover: comic.thumbnail || comic.thumbnail_small,
    creator: [comic.author, comic.artist].filter(Boolean).join(", "),
    description: comic.description,
    tags: (comic.genres || []).map((genre) => genre.name),
  });
}

async function tuttoanimemanga(source, action, p) {
  const base = source.baseUrl;
  const api = base + "/api";
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    const data = await json(
      q
        ? api + "/search/" + encodeURIComponent(q)
        : api + "/comics",
    );
    return {
      items: (data.comics || [])
        .map((comic) => pizzaMedia(source, comic))
        .filter(Boolean),
      next: null,
    };
  }
  if (action === "pages") {
    const id = String(p.id || "");
    checkPath(id, base);
    const data = await json(api + "/" + id);
    return {
      pages: (data.chapter?.pages || [])
        .map((url, index) => ({ index, url: imageUrl(base, url) }))
        .filter((page) => page.url),
    };
  }
  const id = String(p.id || "");
  checkPath(id, base);
  const data = await json(api + "/" + id);
  const comic = data.comic;
  if (!comic) throw new Error("This manga edition is unavailable.");
  if (action === "details")
    return { media: pizzaMedia(source, comic) };
  if (action === "chapters")
    return {
      chapters: (comic.chapters || [])
        .map((chapter) => {
          const chapterId = pathId(base, chapter.url);
          const number =
            chapter.chapter != null
              ? String(chapter.chapter) +
                (chapter.subchapter != null ? "." + chapter.subchapter : "")
              : cleanNumber(chapter.full_title || chapter.full_chapter);
          return {
            id: chapterId,
            number: cleanNumber(number) || number,
            title: chapter.full_title || chapter.full_chapter || "",
            language: "it",
            group:
              (chapter.teams || [])
                .filter(Boolean)
                .map((team) => team.name)
                .join(", ") || "TuttoAnimeManga",
          };
        })
        .filter((chapter) => chapter.id && chapter.number)
        .sort((a, b) => Number(a.number) - Number(b.number)),
      next: null,
    };
  throw new Error("Unsupported manga resource.");
}

async function kiryuuDetails(source, slug) {
  const data = await json(
    source.baseUrl +
      "/wp-json/wp/v2/manga?" +
      new URLSearchParams({ slug, _embed: "1" }),
  );
  return Array.isArray(data) ? data[0] : null;
}
function kiryuuMedia(source, item) {
  const id = String(item.slug || "");
  if (!/^[A-Za-z0-9._%-]{1,200}$/.test(id)) return null;
  const media = item._embedded?.["wp:featuredmedia"]?.[0];
  const terms =
    item._embedded?.["wp:term"]?.flat()?.map((term) => term?.name) || [];
  const tags = [...new Set([...(item.genre || []), ...terms])].filter(Boolean);
  return sourceMedia(source, id, {
    title: item.title?.rendered || item.title || id,
    cover: item.yoast_head_json?.og_image?.[0]?.url || media?.source_url || "",
    creator: item["series-author"] || item.artist || "",
    description: item.content?.rendered || item.excerpt?.rendered || "",
    tags,
    url: item.link || source.baseUrl + "/manga/" + id + "/",
  });
}

async function kiryuu(source, action, p) {
  const base = source.baseUrl;
  const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
  const page = 1 + Math.floor(offset / 20);
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    const data = await json(
      base +
        "/wp-json/wp/v2/manga?" +
        new URLSearchParams({
          search: q,
          per_page: "20",
          page: String(page),
          _embed: "1",
        }),
    );
    return {
      items: (Array.isArray(data) ? data : [])
        .map((item) => kiryuuMedia(source, item))
        .filter(Boolean),
      next: Array.isArray(data) && data.length === 20 ? offset + 20 : null,
    };
  }
  if (action === "pages") {
    const id = checkPath(p.id, base);
    const doc = await html(id);
    return {
      pages: [...doc.querySelectorAll("section[data-image-data] img, .reader-area img, .chapter-images img")]
        .map((image, index) => ({
          index,
          url: imageUrl(
            base,
            attr(image, "src") ||
              attr(image, "data-src") ||
              attr(image, "data-lazy-src"),
          ),
        }))
        .filter((page) => page.url),
    };
  }
  const slug = String(p.id || "");
  if (!/^[A-Za-z0-9._%-]{1,200}$/.test(slug))
    throw new Error("Invalid manga or chapter identity.");
  const item = await kiryuuDetails(source, slug);
  if (!item) throw new Error("This manga edition is unavailable.");
  if (action === "details") return { media: kiryuuMedia(source, item) };
  if (action === "chapters") {
    const raw = await remote(
      base +
        "/wp-admin/admin-ajax.php?" +
        new URLSearchParams({
          manga_id: String(item.id),
          page: "1",
          action: "chapter_list",
        }),
      15000,
      "text/html",
      {
        userAgent: BROWSER_UA,
        headers: {
          "X-Requested-With": "XMLHttpRequest",
          Referer: item.link || base + "/",
        },
      },
    );
    const doc = parseHTML(raw).document;
    const chapters = [];
    const seen = new Set();
    for (const link of doc.querySelectorAll("a[href]")) {
      const time = link.querySelector("time");
      const parent = link.parentElement;
      if (!time && !parent?.hasAttribute?.("data-chapter-number")) continue;
      const chapterId = pathId(base, attr(link, "href"));
      if (!chapterId || seen.has(chapterId) || chapterId === slug) continue;
      seen.add(chapterId);
      const label =
        txt(link.querySelector("span")) || txt(link) || cleanNumber(chapterId);
      const number =
        cleanNumber(label) ||
        cleanNumber(parent?.getAttribute?.("data-chapter-number")) ||
        cleanNumber(chapterId.split("/").pop());
      if (!number) continue;
      chapters.push({
        id: chapterId,
        number,
        title: label,
        language: "id",
        group: "Kiryuu",
      });
    }
    chapters.sort((a, b) => Number(a.number) - Number(b.number));
    return { chapters, next: null };
  }
  throw new Error("Unsupported manga resource.");
}

const rawHtml = (url) =>
  remote(url, 15000, "text/html,application/xhtml+xml", {
    followSameOrigin: true,
    userAgent: BROWSER_UA,
  });

function decodeNuxtData(value) {
  let text = String(value || "");
  const match = text.match(
    /<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i,
  );
  if (match) text = match[1];
  if (!text.trim()) return null;
  const values = JSON.parse(text);
  const resolved = new Map();
  const resolve = (index) => {
    if (index === null || typeof index !== "number") return index;
    if (index < 0) return undefined;
    if (resolved.has(index)) return resolved.get(index);
    const raw = values[index];
    if (raw === null || typeof raw !== "object") {
      resolved.set(index, raw);
      return raw;
    }
    if (Array.isArray(raw)) {
      if (
        typeof raw[0] === "string" &&
        [
          "ShallowReactive",
          "Reactive",
          "Ref",
          "EmptyRef",
          "ShallowRef",
          "ObjectRef",
          "EmptyShallowRef",
        ].includes(raw[0])
      ) {
        const result = resolve(raw[1]);
        resolved.set(index, result);
        return result;
      }
      const out = [];
      resolved.set(index, out);
      for (const item of raw) out.push(resolve(item));
      return out;
    }
    const out = {};
    resolved.set(index, out);
    for (const [key, item] of Object.entries(raw)) out[key] = resolve(item);
    return out;
  };
  return resolve(0);
}
function nuxtPageData(doc) {
  const script = doc.querySelector("script#__NUXT_DATA__");
  const data = decodeNuxtData(script?.textContent || "");
  if (!data) throw new Error("The source changed its page format.");
  return data;
}
function metaContent(doc, selector) {
  return stripHtml(attr(doc.querySelector(selector), "content"));
}
function jsonLd(doc, type) {
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const value = JSON.parse(script.textContent || "");
      if (value?.["@type"] === type || value?.["@type"] === "ComicSeries")
        if (!type || value["@type"] === type) return value;
    } catch {}
  }
  return null;
}

function webtoonId(href, base) {
  if (typeof href !== "string" || !href) return "";
  try {
    const target = new URL(href, base + "/");
    const origin = new URL(base);
    if (target.protocol !== "https:" || target.origin !== origin.origin)
      return "";
    const parts = target.pathname.split("/").filter(Boolean);
    const titleNo = target.searchParams.get("title_no") || "";
    if (
      parts.length !== 4 ||
      parts[0] !== "fr" ||
      parts[3] !== "list" ||
      !/^[A-Za-z0-9._~%-]{1,160}$/.test(parts[1]) ||
      !/^[A-Za-z0-9._~%-]{1,160}$/.test(parts[2]) ||
      !/^\d{1,12}$/.test(titleNo)
    )
      return "";
    return parts[1] + "/" + parts[2] + "/" + titleNo;
  } catch {
    return "";
  }
}
function webtoonParts(id, chapter = false) {
  const parts = String(id || "").split("/");
  const valid =
    parts.length === (chapter ? 4 : 3) &&
    /^[A-Za-z0-9._~%-]{1,160}$/.test(parts[0] || "") &&
    /^[A-Za-z0-9._~%-]{1,160}$/.test(parts[1] || "") &&
    /^\d{1,12}$/.test(parts[2] || "") &&
    (!chapter || /^\d{1,12}$/.test(parts[3] || ""));
  if (!valid) throw new Error("Invalid manga or chapter identity.");
  return {
    genre: parts[0],
    slug: parts[1],
    titleNo: parts[2],
    episodeNo: chapter ? parts[3] : "",
  };
}
function webtoonListUrl(source, parts) {
  return (
    source.baseUrl +
    "/fr/" +
    parts.genre +
    "/" +
    parts.slug +
    "/list?title_no=" +
    parts.titleNo
  );
}
function webtoonCards(source, doc) {
  const seen = new Set();
  const items = [];
  for (const card of doc.querySelectorAll(
    "a._card_item, a.link._card_item, a._originals_title_a",
  )) {
    const id = webtoonId(attr(card, "href"), source.baseUrl);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const title =
      txt(card.querySelector(".info_text .title, .title")) ||
      attr(card.querySelector("img"), "alt");
    if (!title) continue;
    const image = card.querySelector("img");
    items.push(
      sourceMedia(source, id, {
        title,
        cover:
          attr(image, "data-src") ||
          attr(image, "data-lazy-src") ||
          attr(image, "src"),
        creator: txt(card.querySelector(".author")),
        tags: ["Webtoon"],
        url: webtoonListUrl(source, webtoonParts(id)),
      }),
    );
  }
  return items;
}
async function webtoonfr(source, action, p) {
  const base = source.baseUrl;
  const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    if (!q) {
      const doc = await html(base + "/fr/originals");
      return { items: webtoonCards(source, doc).slice(0, 60), next: null };
    }
    const page = 1 + Math.floor(offset / 24);
    const doc = await html(
      base +
        "/fr/search?" +
        new URLSearchParams({ keyword: q, page: String(page) }),
    );
    const items = webtoonCards(source, doc);
    return {
      items,
      next: items.length && page < 20 ? offset + 24 : null,
    };
  }
  if (action === "pages") {
    const parts = webtoonParts(p.id, true);
    const doc = await html(
      base +
        "/fr/" +
        parts.genre +
        "/" +
        parts.slug +
        "/ep-" +
        parts.episodeNo +
        "/viewer?title_no=" +
        parts.titleNo +
        "&episode_no=" +
        parts.episodeNo,
    );
    const urls = [];
    for (const image of doc.querySelectorAll("img._images")) {
      const raw = attr(image, "data-url") || attr(image, "src");
      if (!raw || raw.includes("bg_transparency")) continue;
      const url = imageUrl(base, raw);
      if (url) urls.push(url);
    }
    if (!urls.length)
      throw new Error("This episode is unavailable or locked on WEBTOON.");
    return {
      pages: urls.map((url, index) => ({ index, url })),
    };
  }
  const parts = webtoonParts(p.id);
  const pageUrl = webtoonListUrl(source, parts);
  const doc = await html(pageUrl);
  if (action === "details") {
    const image = doc.querySelector(".detail_header .info img, .detail_header img");
    const genre = txt(doc.querySelector(".detail_header .genre")) || parts.genre;
    return {
      media: sourceMedia(source, p.id, {
        title:
          txt(doc.querySelector(".detail_header .subj, .detail_header h1, h1")) ||
          parts.slug,
        cover:
          metaContent(doc, 'meta[property="og:image"]') ||
          attr(image, "src") ||
          attr(image, "data-src"),
        creator: metaContent(
          doc,
          'meta[property="com-linewebtoon:webtoon:author"]',
        ),
        description: metaContent(doc, 'meta[name="description"]'),
        tags: [genre, "Webtoon"],
        url: pageUrl,
      }),
    };
  }
  if (action === "chapters") {
    const raw = doc.documentElement?.outerHTML || "";
    const fullList = raw.match(/serviceEpisodeNoList\s*:\s*\[([^\]]*)\]/);
    const allNumbers = fullList
      ? [
          ...new Set(
            fullList[1]
              .split(",")
              .map((item) => item.trim().replace(/^["']|["']$/g, ""))
              .filter((number) => /^\d{1,12}$/.test(number)),
          ),
        ]
      : [];
    if (allNumbers.length) {
      return {
        chapters: allNumbers
          .map((episodeNo) => ({
            id: p.id + "/" + episodeNo,
            number: episodeNo,
            title: "",
            language: "fr",
            group: "WEBTOON",
          }))
          .sort((a, b) => Number(a.number) - Number(b.number)),
        next: null,
      };
    }
    const page = 1 + Math.floor(offset / 10);
    const pageDoc = page > 1 ? await html(pageUrl + "&page=" + page) : doc;
    const seen = new Set();
    const chapters = [];
    for (const row of pageDoc.querySelectorAll("li._episodeItem, li.detail_list_item")) {
      const link = row.querySelector("a[href*='viewer?']") || row.querySelector("a[href]");
      const href = attr(link, "href");
      if (!href || !href.includes("/viewer?")) continue;
      const episodeNo =
        attr(row, "data-episode-no") ||
        href.match(/[?&]episode_no=(\d+)/)?.[1] ||
        href.match(/\/ep-(\d+)\/viewer/)?.[1] ||
        "";
      if (!/^\d{1,12}$/.test(episodeNo)) continue;
      const id = p.id + "/" + episodeNo;
      if (seen.has(id)) continue;
      seen.add(id);
      const label = txt(row.querySelector(".subj")) || "Episode " + episodeNo;
      chapters.push({
        id,
        number: episodeNo,
        title: /^ep(?:isode)?\.?\s*\d+$/i.test(label) ? "" : label,
        language: "fr",
        group: "WEBTOON",
      });
    }
    chapters.sort((a, b) => Number(a.number) - Number(b.number));
    const total = Number(
      (txt(pageDoc.querySelector(".episode_count")).match(/\d+/) || [])[0] || 0,
    );
    return {
      chapters,
      next:
        chapters.length && (!total || offset + 10 < total)
          ? offset + 10
          : null,
    };
  }
  throw new Error("Unsupported manga resource.");
}

async function mangaskai(source, action, p) {
  const base = source.baseUrl;
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    const doc = await html(
      base + "/catalogue/" + (q ? "?q=" + encodeURIComponent(q) : ""),
    );
    const root = nuxtPageData(doc);
    const data = root?.data || {};
    const key = Object.keys(data).find((name) => name.startsWith("catalogue"));
    const catalogue = key ? data[key] : {};
    let list = catalogue?.premiers || catalogue?.tout || [];
    if (!Array.isArray(list) || !list.length) {
      const seen = new Set();
      const fallback = [];
      for (const link of doc.querySelectorAll('a.cv[href^="/manga/"]')) {
        const id = pathId(base, attr(link, "href"));
        if (!id || !/^manga\/[^/]+$/.test(id) || seen.has(id)) continue;
        seen.add(id);
        const title =
          attr(link.closest?.(".k"), "aria-label") ||
          attr(link.querySelector("img"), "alt") ||
          id.split("/").pop();
        const image = link.querySelector("img");
        const type = attr(link.querySelector(".ty"), "title");
        fallback.push(
          sourceMedia(source, id, {
            title,
            cover: attr(image, "src") || attr(image, "data-src"),
            tags: type ? [type] : [],
            url: base + "/" + id + "/",
          }),
        );
      }
      list = fallback;
      return { items: fallback, next: null };
    }
    const items = list
      .filter((item) => item && item.slug && item.t)
      .slice(0, 60)
      .map((item) => {
        const id = "manga/" + item.slug;
        return sourceMedia(source, id, {
          title: item.t,
          cover: item.c,
          tags: [item.y].filter(Boolean),
          url: base + "/" + id + "/",
        });
      });
    return { items, next: null };
  }
  const id = checkPath(p.id, base);
  const parts = String(p.id || "").split("/");
  if (
    parts.length < 2 ||
    parts.length > 3 ||
    parts[0] !== "manga" ||
    !/^[a-z0-9-]{1,200}$/.test(parts[1] || "") ||
    (parts.length === 3 && !/^chapitre-[0-9]+(?:\.[0-9]+)?$/.test(parts[2]))
  )
    throw new Error("Invalid manga or chapter identity.");
  const slug = parts[1];
  const doc = await html(id + "/");
  const root = nuxtPageData(doc);
  const data = root?.data || {};
  if (action === "pages") {
    const chapterSlug = parts[2];
    const chapterKey =
      "chapitre-" + slug + "/" + chapterSlug;
    let chapter = data[chapterKey];
    if (!chapter?.pages) {
      chapter = Object.values(data).find(
        (value) =>
          value &&
          typeof value === "object" &&
          Array.isArray(value.pages) &&
          value.chapitre?.slug === chapterSlug,
      );
    }
    let urls = Array.isArray(chapter?.pages)
      ? chapter.pages.map((page) =>
          typeof page === "string" ? page : page?.u || "",
        )
      : [];
    if (!urls.length)
      urls = [...doc.querySelectorAll(".planches img")]
        .map((image) => attr(image, "data-u") || attr(image, "src"))
        .filter((url) => url && !url.startsWith("data:"));
    return {
      pages: urls
        .map((url, index) => ({ index, url: imageUrl(base, url) }))
        .filter((page) => page.url),
    };
  }
  const fiche =
    data["fiche-" + slug]?.s ||
    Object.values(data).find(
      (value) => value?.s && value.s.slug === slug,
    )?.s;
  if (!fiche) throw new Error("This manga edition is unavailable.");
  if (action === "details") {
    const creators = [
      ...(Array.isArray(fiche.auteurs) ? fiche.auteurs : []),
      ...(Array.isArray(fiche.artistes) ? fiche.artistes : []),
    ];
    const tags = [
      ...(Array.isArray(fiche.genres)
        ? fiche.genres.map((genre) => genre?.nom || genre)
        : []),
      fiche.type,
    ].filter(Boolean);
    return {
      media: sourceMedia(source, p.id, {
        title: fiche.t || slug,
        cover: fiche.couv || fiche.mini,
        creator: [...new Set(creators)].join(", "),
        description: fiche.synopsis || "",
        tags,
        url: base + "/" + p.id + "/",
      }),
    };
  }
  if (action === "chapters") {
    return {
      chapters: (Array.isArray(fiche.chapitres) ? fiche.chapitres : [])
        .filter((chapter) => chapter?.slug)
        .map((chapter) => ({
          id: p.id + "/" + chapter.slug,
          number:
            cleanNumber(chapter.nom || "") ||
            cleanNumber(chapter.slug) ||
            String(chapter.id || ""),
          title: chapter.nom || "",
          language: "fr",
          group: "Mangas Kaï",
        }))
        .filter((chapter) => chapter.number)
        .sort((a, b) => Number(a.number) - Number(b.number)),
      next: null,
    };
  }
  throw new Error("Unsupported manga resource.");
}

function poseidonMedia(source, item) {
  const slug = String(item.slug || "");
  if (!/^[a-z0-9-]{1,160}$/.test(slug)) return null;
  return sourceMedia(source, "serie/" + slug, {
    title: item.title || slug,
    cover: source.baseUrl + "/api/covers/" + encodeURIComponent(slug) + ".webp",
    url: source.baseUrl + "/serie/" + slug,
  });
}
async function poseidonscans(source, action, p) {
  const base = source.baseUrl;
  const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    const page = 1 + Math.floor(offset / 10);
    const data = await json(
      base +
        "/api/search?" +
        new URLSearchParams({ q, page: String(page) }),
    );
    const items = (data.mangas || []).map((item) => poseidonMedia(source, item)).filter(Boolean);
    return {
      items,
      next: items.length && page < Number(data.pages || 1) ? offset + 10 : null,
    };
  }
  const parts = String(p.id || "").split("/");
  if (
    !(
      (parts.length === 2 && parts[0] === "serie") ||
      (parts.length === 4 &&
        parts[0] === "serie" &&
        parts[2] === "chapter")
    ) ||
    !/^[a-z0-9-]{1,160}$/.test(parts[1] || "") ||
    (parts.length === 4 && !/^[0-9]+(?:\.[0-9]+)?$/.test(parts[3] || ""))
  )
    throw new Error("Invalid manga or chapter identity.");
  const slug = parts[1];
  const id = checkPath(p.id, base);
  if (action === "pages") {
    const raw = await rawHtml(id);
    const seen = new Set();
    const urls = [];
    for (const match of raw.matchAll(
      /\/api\/chapters\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)\/([0-9a-f-]+)/gi,
    )) {
      if (match[1].toLowerCase() !== slug) continue;
      const url = base + match[0];
      if (seen.has(url)) continue;
      seen.add(url);
      urls.push(imageUrl(base, url));
    }
    if (!urls.length)
      throw new Error("This chapter is unavailable on Poseidon Scans.");
    return {
      pages: urls
        .filter(Boolean)
        .map((url, index) => ({ index, url })),
    };
  }
  const doc = await html(id);
  if (action === "details") {
    const data = jsonLd(doc, "ComicSeries") || {};
    const image = doc.querySelector("img");
    const rawType = (
      doc.documentElement?.outerHTML.match(
        />\s*(MANHWA|MANGA|MANHUA)\s*</i,
      ) || []
    )[1];
    const creators = [
      data.author?.name,
      data.artist?.name,
    ].filter((name) => name && !/non spécifié/i.test(name));
    return {
      media: sourceMedia(source, p.id, {
        title: data.name || txt(doc.querySelector("h1")) || slug,
        cover:
          data.image ||
          attr(image, "src") ||
          metaContent(doc, 'meta[property="og:image"]'),
        creator: [...new Set(creators)].join(", "),
        description: data.description || metaContent(doc, 'meta[name="description"]'),
        tags: [
          ...(Array.isArray(data.genre) ? data.genre : []),
          rawType ? rawType[0].toUpperCase() + rawType.slice(1).toLowerCase() : "",
        ].filter(Boolean),
        url: base + "/serie/" + slug,
      }),
    };
  }
  if (action === "chapters") {
    const seen = new Set();
    const chapters = [];
    for (const link of doc.querySelectorAll(
      `a[href*="/serie/${slug}/chapter/"]`,
    )) {
      const chapterId = pathId(base, attr(link, "href"));
      const match = chapterId.match(
        new RegExp("^serie/" + slug + "/chapter/([0-9]+(?:\\.[0-9]+)?)$"),
      );
      if (!match || seen.has(chapterId)) continue;
      seen.add(chapterId);
      const label = txt(link) || "Chapitre " + match[1];
      chapters.push({
        id: chapterId,
        number: match[1],
        title: /^chapitre\s*[\d.]+$/i.test(label) ? "" : label,
        language: "fr",
        group: "Poseidon Scans",
      });
    }
    chapters.sort((a, b) => Number(a.number) - Number(b.number));
    return { chapters, next: null };
  }
  throw new Error("Unsupported manga resource.");
}

function arabToonsType(value) {
  return value === 1 ? "Manga" : value === 2 ? "Manhwa" : value === 3 ? "Manhua" : "";
}
function arabToonsMedia(source, item) {
  const slug = String(item.slug || "");
  if (!/^[^/?#\s]{1,180}$/.test(slug)) return null;
  const type = arabToonsType(item.type);
  const genres = Array.isArray(item.genres)
    ? item.genres.map((genre) => genre?.name || genre).filter(Boolean)
    : [];
  const cover = item.cover
    ? /^https?:/i.test(item.cover)
      ? item.cover
      : "/storage/covers/md/" + encodeURIComponent(item.cover)
    : "";
  return sourceMedia(source, slug, {
    title: item.title || slug,
    cover,
    creator: [item.author, item.artist].filter(Boolean).join(", "),
    description: item.description || "",
    tags: [...genres, type],
    url: source.baseUrl + "/manga/" + slug,
  });
}
async function arabtoons(source, action, p) {
  const base = source.baseUrl;
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    if (!q) {
      const doc = await html(base + "/");
      const root = nuxtPageData(doc);
      const home = root?.data?.home || {};
      const pool = [
        ...(Array.isArray(home.featuredMangas) ? home.featuredMangas : []),
        ...(Array.isArray(home.popularMangas) ? home.popularMangas : []),
      ];
      const seen = new Set();
      const items = [];
      for (const item of pool) {
        const media = arabToonsMedia(source, item);
        if (!media || seen.has(media.sourceId)) continue;
        seen.add(media.sourceId);
        items.push(media);
        if (items.length >= 24) break;
      }
      return { items, next: null };
    }
    const data = await json(
      base + "/api/manga/search?query=" + encodeURIComponent(q),
    );
    return {
      items: (Array.isArray(data.data) ? data.data : [])
        .map((item) => arabToonsMedia(source, item))
        .filter(Boolean),
      next: null,
    };
  }
  if (action === "pages") {
    const url = checkPath(p.id, base);
    const doc = await html(url);
    const root = nuxtPageData(doc);
    let chapter = null;
    const visit = (value, depth = 0) => {
      if (!value || typeof value !== "object" || depth > 4 || chapter) return;
      if (
        Array.isArray(value.images) &&
        value.mangaDir &&
        value.chapterDir
      ) {
        chapter = value;
        return;
      }
      for (const child of Object.values(value)) visit(child, depth + 1);
    };
    visit(root);
    if (!chapter?.images?.length)
      throw new Error("This chapter is unavailable on Arab Toons.");
    const directory =
      "/storage/mangas/" +
      encodeURIComponent(chapter.mangaDir) +
      "/" +
      encodeURIComponent(chapter.chapterDir) +
      "/";
    return {
      pages: chapter.images
        .map((image, index) => ({
          index,
          url: imageUrl(
            base,
            directory + encodeURIComponent(String(image?.name || "")),
          ),
        }))
        .filter((page) => page.url),
    };
  }
  const slug = String(p.id || "");
  if (!/^[^/?#\s]{1,180}$/.test(slug))
    throw new Error("Invalid manga or chapter identity.");
  const data = await json(base + "/api/manga/" + encodeURIComponent(slug));
  const details = data.data?.mangaDetails;
  if (!details) throw new Error("This manga edition is unavailable.");
  if (action === "details") {
    const media = arabToonsMedia(source, details);
    if (!media) throw new Error("This manga edition is unavailable.");
    return {
      media: {
        ...media,
        cover: details.cover
          ? "/storage/covers/lg/" + encodeURIComponent(details.cover)
          : media.cover,
        year: Number(details.releaseYear) || 0,
      },
    };
  }
  if (action === "chapters") {
    const full = await json(base + "/api/manga/" + details.id + "/chapters");
    const items = full.data?.items || [];
    return {
      chapters: items
        .filter((chapter) => chapter?.slug != null)
        .map((chapter) => {
          const number =
            cleanNumber(String(chapter.number ?? "")) ||
            String(chapter.number ?? chapter.slug ?? "");
          return {
            id:
              "manga/" +
              encodeURIComponent(slug) +
              "/" +
              encodeURIComponent(String(chapter.slug)),
            number,
            title: chapter.title || "",
            language: "ar",
            group: "Arab Toons",
          };
        })
        .filter((chapter) => chapter.number)
        .sort((a, b) => Number(a.number) - Number(b.number)),
      next: null,
    };
  }
  throw new Error("Unsupported manga resource.");
}

function mangarabiCards(source, doc) {
  const seen = new Set();
  const items = [];
  for (const link of doc.querySelectorAll('a[href^="/manga/"]')) {
    const id = pathId(source.baseUrl, attr(link, "href"));
    if (!id || !/^manga\/[^/]+$/.test(id) || seen.has(id)) continue;
    const image = link.querySelector("img");
    const title =
      attr(image, "alt") ||
      txt(link.querySelector("h3, h2, strong")) ||
      attr(link, "title") ||
      txt(link);
    if (!title) continue;
    seen.add(id);
    items.push(
      sourceMedia(source, id, {
        title,
        cover: attr(image, "src") || attr(image, "data-src"),
        url: source.baseUrl + "/" + id,
      }),
    );
  }
  return items;
}
function mangarabiType(doc) {
  const text = txt(doc.querySelector("main, body"));
  if (text.includes("مانهوا")) return "Manhwa";
  if (text.includes("مانها") || text.includes("مانهوا صينية")) return "Manhua";
  if (text.includes("مانجا") || text.includes("مانغا")) return "Manga";
  return "";
}
async function mangarabi(source, action, p) {
  const base = source.baseUrl;
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
    const url = q
      ? base + "/search?q=" + encodeURIComponent(q)
      : base + "/manga" + (offset ? "?page=" + (1 + Math.floor(offset / 24)) : "");
    const doc = await html(url);
    return { items: mangarabiCards(source, doc), next: null };
  }
  const id = checkPath(p.id, base);
  if (action === "pages") {
    const raw = await rawHtml(id);
    const seen = new Set();
    const urls = [];
    for (const match of raw.matchAll(
      /https:\/\/reader-cdn\.mangarabi\.com\/reader\/[^"'\\\s<>]+/g,
    )) {
      const url = match[0].replace(/\\u0026/g, "&").replace(/&amp;/g, "&");
      if (seen.has(url)) continue;
      seen.add(url);
      urls.push(url);
    }
    urls.sort((a, b) => {
      const left = Number(a.match(/\/(\d+)\.(?:webp|jpe?g|png)(?:\?|$)/i)?.[1] || 0);
      const right = Number(b.match(/\/(\d+)\.(?:webp|jpe?g|png)(?:\?|$)/i)?.[1] || 0);
      return left - right;
    });
    if (!urls.length)
      throw new Error("This chapter is unavailable on Manga Arabi.");
    return {
      pages: urls
        .map((url, index) => ({ index, url: imageUrl(base, url) }))
        .filter((page) => page.url),
    };
  }
  const parts = String(p.id || "").split("/");
  if (parts.length !== 2 || parts[0] !== "manga" || !/^[^/?#\s]{1,160}$/.test(parts[1]))
    throw new Error("Invalid manga or chapter identity.");
  const slug = parts[1];
  const doc = await html(id);
  if (action === "details") {
    const data = jsonLd(doc, "ComicSeries") || {};
    const image = doc.querySelector('meta[property="og:image"]');
    const type = mangarabiType(doc);
    return {
      media: sourceMedia(source, p.id, {
        title: data.name || txt(doc.querySelector("h1")) || slug,
        cover: data.image || attr(image, "content"),
        creator: data.author?.name || "",
        description: data.description || metaContent(doc, 'meta[name="description"]'),
        tags: [
          ...(Array.isArray(data.genre) ? data.genre : []),
          type,
        ].filter(Boolean),
        year: Number(String(data.startDate || "").slice(0, 4)) || 0,
        url: base + "/" + p.id,
      }),
    };
  }
  if (action === "chapters") {
    const seen = new Set();
    let previous = -1;
    const links = new Map();
    for (let page = 1; page <= 20; page++) {
      const pageDoc =
        page === 1
          ? doc
          : await html(base + "/" + p.id + "?page=" + page);
      let added = 0;
      for (const link of pageDoc.querySelectorAll(
        `a[href*="/read/${slug}/chapter-"]`,
      )) {
        const href = attr(link, "href");
        const match = href.match(
          new RegExp("/read/" + slug + "/chapter-([0-9]+(?:\\.[0-9]+)?)"),
        );
        if (!match) continue;
        const number = match[1];
        if (links.has(number)) continue;
        links.set(number, {
          id: "read/" + slug + "/chapter-" + number,
          number,
          title: /^(?:الفصل|chapter|chapitre)\s*[\d.]+$/i.test(txt(link))
            ? ""
            : txt(link),
          language: "ar",
          group: "Manga Arabi",
        });
        added++;
      }
      if (page > 1 && (!added || page >= 20)) break;
      if (page > 1 && added && page === previous) break;
      previous = page;
    }
    return {
      chapters: [...links.values()]
        .filter((chapter) => chapter.number)
        .sort((a, b) => Number(a.number) - Number(b.number)),
      next: null,
    };
  }
  throw new Error("Unsupported manga resource.");
}

function procomicCover(item) {
  const metadata = item.metadata || {};
  const app =
    item.coverImageApp ||
    item.cover_image_app ||
    metadata.coverImageApp ||
    metadata.cover_image_app;
  const appUrl =
    typeof app === "string"
      ? app
      : app?.card?.desktop ||
        app?.card?.mobile ||
        app?.desktop ||
        app?.mobile ||
        "";
  const raw =
    appUrl ||
    item.thumbnail ||
    item.coverImage ||
    item.metadata?.coverImage ||
    "";
  if (typeof raw !== "string" || !raw) return "";
  if (
    /^https?:\/\/(?:app\.prochan\.|app\.procomic\.|cdn1\.procomic\.)/i.test(
      raw,
    )
  )
    return raw.replace(/^https?:\/\/[^/]+/i, "https://app.procomic.im");
  if (raw.startsWith("/series-cards/") || raw.startsWith("/series/"))
    return "https://app.procomic.im" + raw;
  return raw;
}
function procomicMedia(source, item) {
  const slug = String(item.slug || "");
  const id = Number(item.id);
  if (!/^[a-z0-9-]{1,180}$/.test(slug) || !Number.isInteger(id))
    return null;
  const type = String(item.type || "");
  const metadata = item.metadata || {};
  const tags = [
    type,
    ...(Array.isArray(metadata.genres) ? metadata.genres : []),
    ...(Array.isArray(metadata.tags) ? metadata.tags.slice(0, 8) : []),
  ].filter(Boolean);
  return sourceMedia(source, slug + "-" + id, {
    title: item.title || slug,
    cover: procomicCover(item),
    creator: [...new Set([metadata.author, metadata.artist].filter(Boolean))].join(", "),
    description: item.description || metadata.descriptions?.ar || "",
    tags,
    url: source.baseUrl + "/ar/" + slug + "-" + id,
    year: Number(metadata.year) || 0,
  });
}
async function procomic(source, action, p) {
  const base = source.baseUrl;
  const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    const page = 1 + Math.floor(offset / 20);
    const data = await json(
      q
        ? base +
            "/api/public/content?" +
            new URLSearchParams({ page: String(page), search: q })
        : base +
            "/api/public/series/search?" +
            new URLSearchParams({ page: String(page), limit: "20" }),
    );
    const meta = data.meta || {};
    return {
      items: (Array.isArray(data.data) ? data.data : [])
        .map((item) => procomicMedia(source, item))
        .filter(Boolean),
      next:
        Number(meta.page || page) < Number(meta.pages || page)
          ? offset + 20
          : null,
    };
  }
  const value = String(p.id || "");
  if (action === "pages") {
    const match = value.match(/^chapter\/([a-z0-9-]{1,240})$/);
    if (!match) throw new Error("Invalid manga or chapter identity.");
    const raw = await rawHtml(base + "/ar/chapter/" + match[1]);
    const seen = new Set();
    const urls = [];
    for (const item of raw.matchAll(
      /https:\/\/app\.procomic\.(?:net|im)\/chapters\/[^"'\\\s<>]+?-desktop\.avif/gi,
    )) {
      const url = item[0];
      if (seen.has(url)) continue;
      seen.add(url);
      urls.push(url);
    }
    urls.sort((a, b) => {
      const left = Number(a.match(/\/p(\d+)\//)?.[1] || 0);
      const right = Number(b.match(/\/p(\d+)\//)?.[1] || 0);
      return left - right;
    });
    if (!urls.length)
      throw new Error(
        raw.includes("التصفح الآمن")
          ? "This chapter requires signing in with safer browsing disabled on ProComic."
          : "This chapter is unavailable on ProComic.",
      );
    return {
      pages: urls
        .map((url, index) => ({ index, url: imageUrl(base, url) }))
        .filter((page) => page.url),
    };
  }
  const idMatch = value.match(/^([a-z0-9-]{1,160})-(\d{1,12})$/);
  if (!idMatch) throw new Error("Invalid manga or chapter identity.");
  const slug = idMatch[1];
  const numericId = idMatch[2];
  const details = await json(base + "/api/public/content/" + numericId);
  if (!details?.id) throw new Error("This manga edition is unavailable.");
  if (action === "details") {
    return { media: procomicMedia(source, details) };
  }
  if (action === "chapters") {
    const full = await json(
      base + "/api/public/chapters?contentId=" + numericId,
    );
    const chapters = (Array.isArray(full.chapters) ? full.chapters : [])
      .filter(
        (chapter) =>
          chapter &&
          String(chapter.language || "AR").toUpperCase() === "AR" &&
          chapter.status !== "rejected" &&
          !chapter.lockedForever &&
          !chapter.lockedByCoins &&
          !chapter.lockedByShortlink &&
          !chapter.lockedByExclusive,
      )
      .map((chapter) => {
        const number =
          cleanNumber(String(chapter.chapter_number ?? "")) ||
          String(chapter.chapter_number ?? "");
        return {
          id: "chapter/" + slug + "-" + number + "-" + chapter.id,
          number,
          title: chapter.title || "",
          language: "ar",
          group: "ProComic",
        };
      })
      .filter((chapter) => chapter.number)
      .sort((a, b) => Number(a.number) - Number(b.number));
    return { chapters, next: null };
  }
  throw new Error("Unsupported manga resource.");
}

async function mangatimeRpc(source, procedure, input = {}) {
  const entry = { json: input };
  if (input && typeof input === "object" && Object.hasOwn(input, "sort"))
    entry.meta = { values: { sort: ["undefined"] }, v: 1 };
  const data = await json(
    source.baseUrl +
      "/api/trpc/" +
      procedure +
      "?batch=1&input=" +
      encodeURIComponent(JSON.stringify({ "0": entry })),
  );
  const result = Array.isArray(data) ? data[0] : data;
  const error = result?.error?.json || result?.json;
  if (result?.error || (error?.code && error?.message))
    throw new Error(error.message || "Manga Time is unavailable.");
  const value = result?.result?.data?.json;
  if (value === undefined) throw new Error("The source changed its page format.");
  return value;
}
function mangatimeMedia(source, item) {
  const slug = String(item.slug || "");
  if (!/^[a-z0-9-]{1,160}$/.test(slug)) return null;
  const kind = String(item.kind || item.type || "");
  const genres = Array.isArray(item.genres)
    ? item.genres.map((genre) => (typeof genre === "string" ? genre : genre?.name))
    : [];
  return sourceMedia(source, slug, {
    title: item.nameAr || item.title || slug,
    cover: item.coverUrl || item.cover || "",
    creator: Array.isArray(item.authors)
      ? item.authors
          .map((author) => (typeof author === "string" ? author : author?.name))
          .filter(Boolean)
          .join(", ")
      : "",
    description: item.description || "",
    tags: [...genres, kind].filter(Boolean),
    url:
      source.baseUrl +
      (item.routePath || "/" + (kind || "series") + "/" + slug),
  });
}
async function mangatime(source, action, p) {
  const base = source.baseUrl;
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    if (!q) {
      const data = await mangatimeRpc(source, "content.getPopular", {});
      return {
        items: (Array.isArray(data?.series) ? data.series : [])
          .map((item) => mangatimeMedia(source, item))
          .filter(Boolean),
        next: null,
      };
    }
    const data = await mangatimeRpc(source, "search.unified", {
      query: q,
      mode: "page",
      tab: "all",
      literal: false,
      kinds: [],
      status: [],
      genres: [],
      sort: null,
      limit: 24,
    });
    return {
      items: (Array.isArray(data?.works?.items) ? data.works.items : [])
        .filter((item) => item && item.kind !== "novel")
        .map((item) => mangatimeMedia(source, item))
        .filter(Boolean),
      next: null,
    };
  }
  const value = String(p.id || "");
  const parts = value.split("/");
  if (
    !(
      (parts.length === 1 && /^[a-z0-9-]{1,160}$/.test(parts[0])) ||
      (parts.length === 2 &&
        /^[a-z0-9-]{1,160}$/.test(parts[0]) &&
        /^[0-9]+(?:\.[0-9]+)?$/.test(parts[1]))
    )
  )
    throw new Error("Invalid manga or chapter identity.");
  const slug = parts[0];
  if (action === "pages") {
    const pages = await mangatimeRpc(source, "content.getChapterPagesWeb", {
      seriesSlug: slug,
      chapterNumber: Number(parts[1]),
    });
    if (pages?.isPremium && pages?.isUnlocked === false)
      throw new Error("This chapter is locked on Manga Time.");
    const urls = Array.isArray(pages?.pages) ? pages.pages : [];
    if (!urls.length)
      throw new Error("This chapter is unavailable on Manga Time.");
    return {
      pages: urls
        .map((url, index) => ({ index, url: imageUrl(base, url) }))
        .filter((page) => page.url),
    };
  }
  const details = await mangatimeRpc(source, "content.getSeriesBySlug", {
    slug,
  });
  if (!details?.id) throw new Error("This manga edition is unavailable.");
  if (action === "details") {
    const media = mangatimeMedia(source, details);
    if (!media) throw new Error("This manga edition is unavailable.");
    return {
      media: {
        ...media,
        creator:
          [details.author, details.artist].filter(Boolean).join(", ") ||
          media.creator,
        year: Number(details.year) || 0,
      },
    };
  }
  if (action === "chapters") {
    const full = await mangatimeRpc(source, "content.getChapters", {
      seriesId: details.id,
      limit: -1,
      includeUnavailable: true,
    });
    return {
      chapters: (Array.isArray(full?.chapters) ? full.chapters : [])
        .filter(
          (chapter) =>
            chapter &&
            !chapter.isPremium &&
            chapter.isUnlocked !== false &&
            !chapter.isBlocked &&
            chapter.number != null,
        )
        .map((chapter) => {
          const number =
            cleanNumber(String(chapter.number ?? "")) ||
            String(chapter.number ?? "");
          return {
            id: slug + "/" + number,
            number,
            title:
              chapter.title && String(chapter.title) !== number
                ? chapter.title
                : "",
            language: "ar",
            group: "Manga Time",
          };
        })
        .filter((chapter) => chapter.number)
        .sort((a, b) => Number(a.number) - Number(b.number)),
      next: null,
    };
  }
  throw new Error("Unsupported manga resource.");
}

function teamxCards(source, doc) {
  const seen = new Set();
  const items = [];
  for (const card of doc.querySelectorAll("a.tx-card[href], .bsx > a[href]")) {
    const id = pathId(source.baseUrl, attr(card, "href"));
    if (!id || !/^series\/[^/]+$/.test(id) || seen.has(id)) continue;
    const image = card.querySelector("img");
    const title =
      txt(card.querySelector(".tx-card-title, .tt, h3")) ||
      attr(card, "title") ||
      attr(image, "alt");
    if (!title) continue;
    const typeText = txt(
      card.querySelector(".tx-type, .type"),
    );
    const type = /مانهوا|webtoon/i.test(typeText)
      ? "Manhwa"
      : /مانها|manhua/i.test(typeText)
        ? "Manhua"
        : /مانجا|manga/i.test(typeText)
          ? "Manga"
          : "";
    seen.add(id);
    items.push(
      sourceMedia(source, id, {
        title,
        cover:
          attr(image, "data-src") ||
          attr(image, "data-lazy-src") ||
          attr(image, "src"),
        tags: type ? [type] : [],
        url: source.baseUrl + "/" + id,
      }),
    );
  }
  return items;
}
function teamxType(doc) {
  const body = txt(doc.body);
  const around = txt(
    doc.querySelector(".tx-single-info, .series-info, .manga-info"),
  );
  const scope = around || body.slice(0, 3000);
  if (scope.includes("مانهوا") || body.includes("مانهوا كورية")) return "Manhwa";
  if (scope.includes("مانها")) return "Manhua";
  if (scope.includes("مانجا") || body.includes("مانجا مترجمة")) return "Manga";
  return "";
}
async function teamx(source, action, p) {
  const base = source.baseUrl;
  const offset = Math.max(0, Math.min(9900, Number(p.offset) || 0));
  if (action === "search") {
    const q = String(p.q || "").trim().slice(0, 150);
    if (!q) {
      const page = 1 + Math.floor(offset / 10);
      const doc = await html(base + "/series?page=" + page);
      const items = teamxCards(source, doc);
      return { items, next: items.length >= 10 && page < 500 ? offset + 10 : null };
    }
    const page = 1 + Math.floor(offset / 24);
    const doc = await html(
      base +
        "/search?" +
        new URLSearchParams({ keyword: q, page: String(page) }),
    );
    const items = teamxCards(source, doc);
    return { items, next: items.length >= 24 && page < 50 ? offset + 24 : null };
  }
  const id = checkPath(p.id, base);
  const parts = String(p.id || "").split("/");
  if (
    !(
      (parts.length === 2 && parts[0] === "series") ||
      (parts.length === 3 &&
        parts[0] === "series" &&
        /^\d{1,7}(?:\.[0-9]+)?$/.test(parts[2] || ""))
    ) ||
    !/^[a-z0-9-]{1,180}$/.test(parts[1] || "")
  )
    throw new Error("Invalid manga or chapter identity.");
  const slug = parts[1];
  const doc = await html(id);
  if (action === "pages") {
    const urls = [...doc.querySelectorAll("img")]
      .map((image) => attr(image, "data-src") || attr(image, "src"))
      .filter(
        (url) =>
          /^https?:\/\/cdn\.fareeqx\.com\/uploads\//i.test(url) &&
          /\.(?:jpe?g|png|webp|gif|avif)(?:\?|$)/i.test(url),
      );
    const unique = [...new Set(urls)];
    if (!unique.length)
      throw new Error("This chapter is unavailable or locked on Team X.");
    return {
      pages: unique
        .map((url, index) => ({ index, url: imageUrl(base, url) }))
        .filter((page) => page.url),
    };
  }
  if (action === "details") {
    const image = doc.querySelector('meta[property="og:image"]');
    const rawMeta = metaContent(doc, 'meta[name="description"]');
    const genres = [
      ...new Set(
        [...doc.querySelectorAll('a[href*="/genre/"]')].map((link) =>
          txt(link),
        ),
      ),
    ].filter((genre) => genre.length < 40);
    const type = teamxType(doc);
    return {
      media: sourceMedia(source, p.id, {
        title: txt(doc.querySelector("h1")) || slug,
        cover: attr(image, "content"),
        description: rawMeta.replace(/^مانجا\s+\S+\s+مترجمة\s*/i, "").trim(),
        tags: [...genres, type].filter(Boolean),
        url: base + "/" + p.id,
      }),
    };
  }
  if (action === "chapters") {
    const chapters = new Map();
    for (let page = 1; page <= 50; page++) {
      const pageDoc = page === 1 ? doc : await html(base + "/" + p.id + "?page=" + page);
      let added = 0;
      for (const link of pageDoc.querySelectorAll("a[href]")) {
        const href = attr(link, "href");
        const match = href.match(
          new RegExp("^" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "/series/" + slug + "/([0-9]+(?:\\.[0-9]+)?)/?$"),
        );
        if (!match) continue;
        const number = match[1];
        if (chapters.has(number)) continue;
        chapters.set(number, {
          id: "series/" + slug + "/" + number,
          number,
          title: /^(?:الفصل|chapter)\s*[\d.]+$/i.test(txt(link))
            ? ""
            : txt(link).slice(0, 120),
          language: "ar",
          group: "Team X",
        });
        added++;
      }
      if (page > 1 && !added) break;
    }
    return {
      chapters: [...chapters.values()].sort(
        (a, b) => Number(a.number) - Number(b.number),
      ),
      next: null,
    };
  }
  throw new Error("Unsupported manga resource.");
}

export async function worldManga(sourceId, action, p = {}) {
  const source = sourceMap.get(sourceId);
  if (!source) throw new Error("Choose an installed manga source.");
  if (sourceId in MADARA) return madara(source, action, p);
  if (sourceId === "azora") return azora(source, action, p);
  if (sourceId === "sushiscan") return sushiscan(source, action, p);
  if (sourceId === "webtoonfr") return webtoonfr(source, action, p);
  if (sourceId === "mangaskai") return mangaskai(source, action, p);
  if (sourceId === "poseidonscans") return poseidonscans(source, action, p);
  if (sourceId === "arabtoons") return arabtoons(source, action, p);
  if (sourceId === "mangarabi") return mangarabi(source, action, p);
  if (sourceId === "procomic") return procomic(source, action, p);
  if (sourceId === "mangatime") return mangatime(source, action, p);
  if (sourceId === "teamx") return teamx(source, action, p);
  if (sourceId === "ganganonline") return ganganonline(source, action, p);
  if (sourceId === "inmanga") return inmanga(source, action, p);
  if (sourceId === "mangaoni") return mangaoni(source, action, p);
  if (sourceId === "mangaworld") return mangaworld(source, action, p);
  if (sourceId === "tuttoanimemanga") return tuttoanimemanga(source, action, p);
  if (sourceId === "kiryuu") return kiryuu(source, action, p);
  throw new Error("Unsupported manga resource.");
}
