import { parseHTML } from "linkedom";
import { remote, safeUrl, secureHttpsUrl } from "./security.mjs";
export const expandedSources = [
  {
    id: "mangakatana",
    name: "MangaKatana",
    language: "English",
    website: "https://mangakatana.com",
  },
  {
    id: "mangak",
    name: "MangaK (MangaBuddy)",
    language: "English",
    website: "https://mangak.io",
  },
  {
    id: "asura",
    name: "Asura",
    language: "English · manhwa",
    website: "https://asurascans.com",
  },
];
const html = async (url) =>
  parseHTML(
    await remote(url, 15000, "text/html", { followSameOrigin: true }),
  ).document;
const htmlFollowingRedirects = html;
const json = async (url) =>
  JSON.parse(
    await remote(url, 15000, "application/json", { followSameOrigin: true }),
  );
const text = (n) => n?.textContent.trim() || "";
const attr = (n, key) => n?.getAttribute(key) || "";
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
function cleanText(value) {
  const raw = String(value ?? "");
  const strip = (input) =>
    input
      .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]*>/g, " ");
  let plain = decodeEntities(strip(raw));
  // Providers occasionally double-encode markup (&lt;p&gt;…). Decode once more
  // after stripping the outer layer so no tags or entities reach the client.
  plain = decodeEntities(strip(plain));
  return plain.replace(/\s+/g, " ").trim();
}
function media(source, id, title, cover, creator, description = "", tags = []) {
  const s = expandedSources.find((s) => s.id === source);
  return {
    id: source + ":" + id,
    sourceId: id,
    mangaSource: source,
    sourceType: "manga",
    title: cleanText(title) || "Untitled",
    cover: secureHttpsUrl(cover, s.website + "/"),
    languages: ["en"],
    creator: cleanText(creator) || s.name,
    description: cleanText(description),
    tags: [...new Set(tags.map(cleanText).filter(Boolean))].slice(0, 14),
    kind: "manga",
    source: s.name,
    year: 0,
    total: 100,
    unit: "%",
    url:
      s.website +
      (source === "mangakatana"
        ? "/manga/"
        : source === "asura"
          ? "/comics/"
          : "/") +
      id,
    ...(source === "asura" || tags.some((t) => /manhwa|webtoon/i.test(t))
      ? { format: "manhwa" }
      : {}),
  };
}
function check(value, pattern) {
  if (typeof value !== "string" || value.length > 260 || !pattern.test(value))
    throw Error("Invalid manga or chapter identity.");
  return value;
}
function chapter(source, id, number, title = "") {
  return {
    id,
    number,
    title: /^chapter\s*[\d.]+$/i.test(title) ? "" : title,
    language: "en",
    group: expandedSources.find((s) => s.id === source).name,
  };
}
const cleanNumber = (s) =>
  String(s).match(/(?:chapter[\s-]*|^c)(\d+(?:\.\d+)?)/i)?.[1] || "";
function unwrap(value) {
  if (Array.isArray(value))
    return typeof value[0] === "number" && value.length <= 2
      ? unwrap(value[1])
      : value.map(unwrap);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, unwrap(v)]),
    );
  return value ?? null;
}
function astro(doc, key) {
  for (const node of doc.querySelectorAll("[props]")) {
    const raw = attr(node, "props");
    if (!raw.includes('"' + key + '"')) continue;
    try {
      const value = unwrap(JSON.parse(raw));
      if (Object.hasOwn(value, key)) return value;
    } catch {}
  }
  throw Error("The source changed its chapter format. Try another edition.");
}
export async function expandedManga(source, action, p = {}) {
  const q = String(p.q || "").slice(0, 150),
    offset = Math.max(0, Math.min(10000, Number(p.offset) || 0));
  if (source === "mangakatana") {
    const origin = "https://mangakatana.com";
    if (action === "search") {
      const page = 1 + Math.floor(offset / 20),
        doc = await html(
          origin +
            (q
              ? "/page/" +
                page +
                "?search=" +
                encodeURIComponent(q) +
                "&search_by=book_name"
              : "/manga/page/" + page),
        );
      return {
        items: [...doc.querySelectorAll("#book_list > .item")]
          .map((n) => {
            const a = n.querySelector(".text h3 a"),
              id = attr(a, "href").split("/manga/")[1]?.split(/[?#]/)[0];
            return media(
              source,
              id,
              text(a),
              attr(n.querySelector("img"), "src"),
              text(n.querySelector(".author")),
              "",
              [...n.querySelectorAll(".genres a")].map(text),
            );
          })
          .filter((m) => m.sourceId),
        next: doc.querySelector("a.next.page-numbers") ? offset + 20 : null,
      };
    }
    const id = check(
        p.id,
        action === "pages"
          ? /^[a-z0-9-]+\.\d+\/[a-z0-9][a-z0-9.-]{0,60}$/i
          : /^[a-z0-9-]+\.\d+$/i,
      ),
      doc = await html(origin + "/manga/" + id);
    if (action === "details")
      return {
        media: media(
          source,
          id,
          text(doc.querySelector("h1.heading")),
          attr(doc.querySelector(".media .cover img"), "src"),
          text(doc.querySelector(".author")),
          text(doc.querySelector(".summary")),
          [...doc.querySelectorAll("div.genres a")].map(text),
        ),
      };
    if (action === "chapters")
      return {
        chapters: [...doc.querySelectorAll("tr")]
          .filter((n) => n.querySelector(".chapter"))
          .map((n) => {
            const a = n.querySelector(".chapter a"),
              title = text(a),
              chapterId = attr(a, "href").split("/manga/")[1];
            return chapter(
              source,
              chapterId,
              cleanNumber(title) ||
                  (chapterId ? cleanNumber(chapterId.split("/")[1]) : ""),
                title,
            );
          })
          .filter((c) => c.id && c.number)
          .reverse(),
        next: null,
      };
    if (action === "pages") {
      let urls = [];
      for (const script of doc.querySelectorAll("script")) {
        const code = script.textContent,
          name = code.match(/data-src['"],\s*(\w+)/)?.[1];
        if (!name) continue;
        const array = code.match(
          new RegExp("var\\s+" + name + "\\s*=\\s*\\[([^\\[]*)\\]"),
        )?.[1];
        if (array)
          urls = [...array.matchAll(/'([^']+)'/g)]
            .map((m) => secureHttpsUrl(m[1], origin + "/"))
            .filter(Boolean);
        if (urls.length) break;
      }
      return { pages: urls.map((url, index) => ({ url, index })) };
    }
  }
  if (source === "mangak") {
    const origin = "https://mangak.io",
      api = "https://api.mangak.io";
    if (action === "search") {
      // MangaK's search endpoint rejects an empty query (400). Use text
      // searches for this source and let the browse-oriented sources cover
      // filter-only discovery.
      if (!q) return { items: [], next: null };
      const d = await json(
        api +
          "/titles/search?" +
          new URLSearchParams({
            q,
            page: String(1 + Math.floor(offset / 24)),
            limit: "24",
            content_rating: "safe",
          }),
      );
      return {
        items: (d.data?.items || [])
          .map((m) =>
            media(
              source,
              String(m.url || m.slug || "").replace(/^\/+/, "") || m.slug,
              m.name,
              m.cover,
              (m.authors || []).map((a) => a.name).join(", "),
              m.summary,
              (m.genres || []).map((g) => g.name),
            ),
          )
          .filter((m) => m.sourceId),
        next: d.data?.pagination?.has_next ? offset + 24 : null,
      };
    }
    const id = check(
        p.id,
        action === "pages"
          ? /^[A-Za-z0-9][A-Za-z0-9-]{0,199}(?:\/[A-Za-z0-9][A-Za-z0-9-]{0,199}){1,3}$/
          : /^(?:titles\/)?[A-Za-z0-9][A-Za-z0-9-]{0,199}(?:\/[A-Za-z0-9][A-Za-z0-9-]{0,199})?$/,
      ),
      doc = await htmlFollowingRedirects(origin + "/" + id);
    const data = JSON.parse(text(doc.querySelector("script#__NEXT_DATA__")))
      .props?.pageProps;
    if (action === "pages")
      return {
        pages: (
          data?.initialChapter?.pages ||
          data?.initialChapter?.images ||
          []
        )
          .map((page, index) =>
            typeof page === "string"
              ? { url: secureHttpsUrl(page, origin + "/"), index }
              : {
                  url: secureHttpsUrl(page.url, origin + "/"),
                  index,
                  ...(page.width ? { width: page.width } : {}),
                  ...(page.height ? { height: page.height } : {}),
                },
          )
          .filter((page) => page.url),
      };
    const m = data?.initialManga;
    if (!m) throw Error("This manga edition is unavailable.");
    if (action === "details")
      return {
        media: media(
          source,
          id,
          m.name,
          m.cover,
          (m.authors || []).map((a) => a.name).join(", "),
          m.summary,
          (m.genres || []).map((g) => g.name),
        ),
      };
    if (action === "chapters") {
      check(m.id, /^[A-Za-z0-9]{1,32}$/);
      const d = await json(api + "/titles/" + m.id + "/chapters");
      const chapters = (d.data?.chapters || [])
        .map((c) =>
          chapter(
            source,
            (c.url || "/" + id + "/" + c.slug).replace(/^\//, ""),
            cleanNumber(c.name) || cleanNumber(c.slug),
            c.name,
          ),
        )
        .filter((c) => c.number);
      chapters.sort((a, b) => Number(a.number) - Number(b.number));
      return { chapters, next: null };
    }
  }
  if (source === "asura") {
    const origin = "https://asurascans.com";
    if (action === "search") {
      const d = await json(
        "https://api.asurascans.com/api/series?" +
          new URLSearchParams({
            offset: String(offset),
            limit: "20",
            search: q,
          }),
      );
      return {
        items: (d.data || []).map((m) =>
          media(
            source,
            m.public_url?.split("/comics/")[1] || m.slug,
            m.title,
            m.cover,
            m.author,
            "",
            ["Manhwa"],
          ),
        ),
        next: (d.data || []).length === 20 ? offset + 20 : null,
      };
    }
    const id = check(
        p.id,
        action === "pages"
          ? /^[a-z0-9]+(?:-[a-z0-9]+)*\/\d+(?:\.\d+)?$/
          : /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      ),
      parts = id.split("/"),
      doc = await html(
        origin +
          "/comics/" +
          parts[0] +
          (action === "pages" ? "/chapter/" + parts[1] : ""),
      );
    if (action === "pages") {
      const p = astro(doc, "pages");
      if (p.tiles || (p.pages || []).some((page) => page.tiles))
        throw Error(
          "This chapter uses tiled images which this adapter cannot yet decode. Choose another edition.",
        );
      return {
        pages: (p.pages || [])
          .map((p, index) => ({
            url: secureHttpsUrl(p.url, origin + "/"),
            index,
            width: p.width,
            height: p.height,
          }))
          .filter((page) => page.url),
      };
    }
    if (action === "details") {
      const m = astro(doc, "description");
      return {
        media: media(
          source,
          id,
          m.title,
          m.coverUrl,
          m.author || m.artist,
          m.description,
          (m.genres || []).map((g) => (typeof g === "string" ? g : g.name)),
        ),
      };
    }
    if (action === "chapters")
      return {
        chapters: astro(doc, "chapters")
          .chapters.filter(
            (c) =>
              !c.is_premium &&
              !c.is_locked &&
              (!c.early_access_until ||
                Date.parse(c.early_access_until) <= Date.now()),
          )
          .map((c) =>
            chapter(source, id + "/" + c.number, String(c.number), c.title),
          )
          .sort((a, b) => Number(a.number) - Number(b.number)),
        next: null,
      };
  }
  throw Error("Unsupported manga resource.");
}
