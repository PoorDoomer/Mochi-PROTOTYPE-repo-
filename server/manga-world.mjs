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
  if (!/\.(?:jpe?g|png|webp|gif|avif)$/i.test(url.pathname)) return false;
  const host = url.hostname.toLowerCase();
  for (const allowed of byImageHost.keys()) {
    if (host === allowed || host.endsWith("." + allowed)) return true;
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
const stripHtml = (value) =>
  String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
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
function sourceMedia(source, id, { title, cover, creator = "", description = "", tags = [], url }) {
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
    year: 0,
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
  let links = [...doc.querySelectorAll(MADARA_CHAPTER_LINK)].filter(sameSeries);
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
        const response = parseHTML(
          await post(
            source.baseUrl + "/wp-admin/admin-ajax.php",
            "action=manga_get_chapters&manga=" + encodeURIComponent(postId),
            { Referer: pageUrl },
          ),
        ).document;
        links = [...response.querySelectorAll(MADARA_CHAPTER_LINK)].filter(
          (link) => {
            const href = pathId(source.baseUrl, attr(link, "href"));
            return !href || !pageId || href.startsWith(pageId + "/");
          },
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
          doc.querySelector(".description-summary, .summary_content, .summary__content"),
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

export async function worldManga(sourceId, action, p = {}) {
  const source = sourceMap.get(sourceId);
  if (!source) throw new Error("Choose an installed manga source.");
  if (sourceId in MADARA) return madara(source, action, p);
  if (sourceId === "azora") return azora(source, action, p);
  if (sourceId === "sushiscan") return sushiscan(source, action, p);
  if (sourceId === "ganganonline") return ganganonline(source, action, p);
  if (sourceId === "inmanga") return inmanga(source, action, p);
  if (sourceId === "mangaoni") return mangaoni(source, action, p);
  if (sourceId === "mangaworld") return mangaworld(source, action, p);
  if (sourceId === "tuttoanimemanga") return tuttoanimemanga(source, action, p);
  if (sourceId === "kiryuu") return kiryuu(source, action, p);
  throw new Error("Unsupported manga resource.");
}
