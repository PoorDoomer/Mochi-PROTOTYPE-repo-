import { parseHTML } from "linkedom";
import { readLimited, remote, safeUrl } from "./security.mjs";
import {
  genreRule,
  isoFromLanguage,
  languageMatches,
  marcForLanguage,
} from "../shared/search-catalog.ts";

const base = (id, title, kind, source, creator = "") => ({
  id,
  title,
  kind,
  source,
  creator,
  cover: "",
  year: 0,
  description: "",
  tags: [],
  total: 100,
  unit: "%",
});
const fileUrl = (origin, url) =>
  origin + "/api/opds/file?url=" + encodeURIComponent(safeUrl(url).href);
const json = async (url) => JSON.parse(await remote(url, 15000));

// Catalogs expose acquisitions separately from metadata. Deferred book files
// resolve only the selected edition, avoiding one request per search result.
export async function publicCatalog(source, q = "", origin = "", filters = {}) {
  q = String(q).trim().slice(0, 150);
  const option = (value, max) =>
    typeof value === "string" ? value.trim().slice(0, max) : "";
  const genre = option(filters?.genre, 80);
  const lang = option(filters?.lang, 20).toLowerCase();
  const sort = option(filters?.sort, 20);
  if (source === "standardebooks") {
    if (lang && !languageMatches(["en"], lang)) return [];
    const bookRule = genre ? genreRule(genre, "book") : undefined;
    const query = [q, bookRule?.subject || bookRule?.name || genre]
      .filter(Boolean)
      .join(" ");
    const { document } = parseHTML(
      await remote(
        "https://standardebooks.org/ebooks?query=" + encodeURIComponent(query),
        15000,
        "text/html",
      ),
    );
    const seen = new Set();
    return [...document.querySelectorAll("ol.ebooks-list > li")]
      .flatMap((parent) => {
        const a = parent.querySelector(
          'p > a:has(span[property="schema:name"])',
        );
        const path = (
          parent.getAttribute("about") ||
          a?.getAttribute("href") ||
          ""
        )
          .replace("https://standardebooks.org", "")
          .split(/[?#]/)[0];
        if (
          !/^\/ebooks\/[^/]+\/[^/]+(?:\/[^/]+)*$/.test(path) ||
          seen.has(path)
        )
          return [];
        const title = a
          ?.querySelector('span[property="schema:name"]')
          ?.textContent.trim();
        if (!title) return [];
        seen.add(path);
        const img = parent.querySelector('img[property="schema:image"]');
        const coverWidth = Number(img?.getAttribute("width"));
        const coverHeight = Number(img?.getAttribute("height"));
        return [
          {
            ...base(
              "standardebooks:" + path.slice(8),
              title,
              "book",
              "Standard Ebooks",
              parent.querySelector(".author")?.textContent.trim() ||
                path.split("/")[2].replaceAll("-", " "),
            ),
            cover: img?.getAttribute("src")
              ? new URL(img.getAttribute("src"), "https://standardebooks.org")
                  .href
              : "",
            ...(Number.isFinite(coverWidth) &&
            Number.isFinite(coverHeight) &&
            coverWidth > 0 &&
            coverHeight > 0
              ? { coverWidth, coverHeight }
              : {}),
            tags: [
              "Public domain",
              "EPUB",
              ...(genre ? [bookRule?.name || genre] : []),
            ],
            languages: ["en"],
            description:
              "Edited, illustrated public-domain EPUB edition. Check availability in your country.",
            url: "https://standardebooks.org" + path,
            fileType: "epub",
            textUrl:
              origin +
              "/api/books/file?source=standardebooks&id=" +
              encodeURIComponent(path.slice(8)),
          },
        ];
      })
      .slice(0, 24);
  }
  if (source === "archive") {
    const bookRule = genre ? genreRule(genre, "book") : undefined;
    const subject = (bookRule?.subject || bookRule?.name || genre).replace(
      /["\\]/g,
      " ",
    );
    const marc = lang ? marcForLanguage(lang) : "";
    const expression =
      "mediatype:texts AND format:EPUB AND NOT access-restricted-item:true" +
      (q
        ? ' AND title:("' + q.replace(/["\\]/g, " ") + '")'
        : " AND collection:gutenberg") +
      (subject ? ' AND subject:("' + subject + '")' : "") +
      (marc ? ' AND language:("' + marc + '")' : "");
    const sortOption =
      sort === "newest"
        ? "publicdate desc"
        : sort === "oldest"
          ? "publicdate asc"
          : "downloads desc";
    const d = await json(
      "https://archive.org/advancedsearch.php?" +
        new URLSearchParams({
          q: expression,
          "fl[]": "identifier,title,creator,date,description,language,downloads",
          rows: "24",
          output: "json",
          sort: sortOption,
        }),
    );
    return (d.response?.docs || []).map((m) => ({
      ...base(
        "archive:" + m.identifier,
        m.title || m.identifier,
        "book",
        "Internet Archive",
        [].concat(m.creator || []).join(", "),
      ),
      cover:
        "https://archive.org/services/img/" + encodeURIComponent(m.identifier),
      year: Number(String(m.date || "").slice(0, 4)) || 0,
      popularity: Number(m.downloads) || 0,
      description: [
        String([].concat(m.description || []).join(" "))
          .replace(/<[^>]*>/g, "")
          .trim(),
        "Unrestricted Internet Archive EPUB; collection and license terms vary.",
      ]
        .filter(Boolean)
        .join(" ")
        .slice(0, 2000),
      tags: [
        "Unrestricted Internet Archive EPUB",
        ...(genre ? [bookRule?.name || genre] : []),
      ],
      languages: [
        ...new Set(
          []
            .concat(m.language || [])
            .map((value) => isoFromLanguage(value))
            .filter(Boolean),
        ),
      ],
      url: "https://archive.org/details/" + encodeURIComponent(m.identifier),
      fileType: "epub",
      textUrl:
        origin +
        "/api/books/file?source=archive&id=" +
        encodeURIComponent(m.identifier),
    }));
  }
  if (source === "arxiv") {
    const paperRule = genre ? genreRule(genre, "paper") : undefined;
    const subject = paperRule?.subject || paperRule?.name || genre;
    const term = [q, subject]
      .filter(Boolean)
      .map((value) => 'all:"' + String(value).replace(/["\\]/g, " ") + '"')
      .join(" AND ");
    let sortBy = "submittedDate",
      sortOrder = "descending";
    if (sort === "score" || sort === "popular") {
      if (term) {
        sortBy = "relevance";
        sortOrder = "descending";
      }
    } else if (sort === "oldest") sortOrder = "ascending";
    else if (sort === "title" && term) {
      sortBy = "relevance";
      sortOrder = "descending";
    }
    const { document } = parseHTML(
      await remote(
        "https://export.arxiv.org/api/query?" +
          new URLSearchParams({
            search_query: term || "cat:cs.LG",
            start: "0",
            max_results: "24",
            sortBy,
            sortOrder,
          }),
        15000,
        "application/atom+xml",
      ),
    );
    return [...document.querySelectorAll("entry")]
      .map((e) => {
        const id = e.querySelector("id")?.textContent.split("/abs/")[1] || "";
        const tags = [
          ...new Set([
            ...[...document.querySelectorAll("category")]
              .map((c) => c.getAttribute("term"))
              .filter(Boolean)
              .slice(0, 5),
            ...(genre ? [paperRule?.name || genre] : []),
          ]),
        ];
        return {
          ...base(
            "arxiv:" + id.replace(/v\d+$/, ""),
            e.querySelector("title")?.textContent.replace(/\s+/g, " ").trim() ||
              id,
            "paper",
            "arXiv",
            [...e.querySelectorAll("author name")]
              .map((a) => a.textContent)
              .join(", "),
          ),
          canonicalId: "arxiv:" + id.replace(/v\d+$/, ""),
          identifiers: { arxiv: id.replace(/v\d+$/, "") },
          year:
            Number(e.querySelector("published")?.textContent.slice(0, 4)) || 0,
          description: e.querySelector("summary")?.textContent.trim() || "",
          tags,
          url: "https://arxiv.org/abs/" + id,
          fileType: "pdf",
          textUrl: fileUrl(origin, "https://arxiv.org/pdf/" + id),
        };
      })
      .filter((m) => m.identifiers.arxiv);
  }
  if (source === "openalex") {
    const paperRule = genre ? genreRule(genre, "paper") : undefined;
    const term = [q, paperRule?.subject || paperRule?.name || genre]
      .filter(Boolean)
      .join(" ");
    const sortMap = {
      score: "cited_by_count:desc",
      popular: "cited_by_count:desc",
      newest: "publication_date:desc",
      oldest: "publication_date:asc",
      title: "display_name:asc",
    };
    const d = await json(
      "https://api.openalex.org/works?" +
        new URLSearchParams({
          filter: "is_oa:true",
          ...(term ? { search: term } : {}),
          "per-page": "24",
          sort: sortMap[sort] || "publication_date:desc",
        }),
    );
    return (d.results || [])
      .filter((m) => {
        try {
          return (
            !!m.best_oa_location?.pdf_url &&
            !!safeUrl(m.best_oa_location.pdf_url)
          );
        } catch {
          return false;
        }
      })
      .map((m) => {
        const doi = m.doi?.replace(/^https:\/\/doi.org\//, "");
        const citations = Number(m.cited_by_count) || 0;
        return {
          ...base(
            doi
              ? "doi:" + doi.toLowerCase()
              : "openalex:" + m.id.split("/").at(-1),
            m.title,
            "paper",
            "OpenAlex",
            (m.authorships || [])
              .slice(0, 6)
              .map((a) => a.author.display_name)
              .join(", "),
          ),
          identifiers: doi ? { doi } : undefined,
          year: m.publication_year || 0,
          citations,
          popularity: citations,
          ratingSource: "OpenAlex citations",
          tags: [
            ...new Set([
              "Open access",
              ...(genre ? [paperRule?.name || genre] : []),
              ...(m.concepts || []).slice(0, 4).map((c) => c.display_name),
            ]),
          ],
          languages: m.language
            ? [isoFromLanguage(m.language)].filter(Boolean)
            : [],
          description: "Open-access PDF located by OpenAlex.",
          url: m.doi || m.primary_location?.landing_page_url,
          fileType: "pdf",
          textUrl: fileUrl(origin, m.best_oa_location.pdf_url),
        };
      });
  }
  if (source === "europepmc") {
    const paperRule = genre ? genreRule(genre, "paper") : undefined;
    const subject = paperRule?.subject || paperRule?.name || genre;
    const term = [q, subject]
      .filter(Boolean)
      .map((value) => '"' + String(value).replace(/["\\]/g, " ") + '"')
      .join(" AND ");
    const marc = lang ? marcForLanguage(lang) : "";
    const query =
      "OPEN_ACCESS:Y AND HAS_FT:Y" +
      (term ? " AND (" + term + ")" : "") +
      (marc ? ' AND LANG:"' + marc + '"' : "");
    const sortOption =
      sort === "score" || sort === "popular"
        ? "CITED desc"
        : sort === "oldest"
          ? "FIRST_PDATE_D asc"
          : "FIRST_PDATE_D desc";
    const d = await json(
      "https://www.ebi.ac.uk/europepmc/webservices/rest/search?" +
        new URLSearchParams({
          query,
          format: "json",
          pageSize: "24",
          resultType: "core",
          sort: sortOption,
        }),
    );
    return (d.resultList?.result || [])
      .filter((m) => /^PMC\d+$/.test(m.pmcid || ""))
      .map((m) => {
        const citations = Number(m.citedByCount) || 0;
        return {
          ...base(
            m.doi ? "doi:" + m.doi.toLowerCase() : "pmc:" + m.pmcid,
            m.title,
            "paper",
            "Europe PMC",
            m.authorString || "",
          ),
          identifiers: m.doi ? { doi: m.doi } : undefined,
          year: Number(m.pubYear) || 0,
          citations,
          popularity: citations,
          ratingSource: "Europe PMC citations",
          description: (
            m.abstractText || "Open-access full text from Europe PMC."
          ).replace(/<[^>]*>/g, ""),
          tags: [
            "Open access",
            "Biomedicine",
            ...(genre ? [paperRule?.name || genre] : []),
          ],
          languages: m.language
            ? [isoFromLanguage(m.language)].filter(Boolean)
            : [],
          url: "https://europepmc.org/articles/" + m.pmcid,
          fileType: "txt",
          textUrl: origin + "/api/papers/fulltext?id=" + m.pmcid,
        };
      });
  }
  throw new Error("Choose an available public catalog.");
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_BOOK_BYTES = 100 * 1024 * 1024;
const MAX_INTERSTITIAL_BYTES = 512 * 1024;
const MAX_DOWNLOAD_REDIRECTS = 4;
const MAX_TOKEN_HOPS = 2;
const PAGE_NOT_EPUB =
  "The source returned a page instead of an EPUB. Try another edition.";

function metaRefreshTarget(html, base) {
  try {
    const { document } = parseHTML(html);
    for (const meta of document.querySelectorAll("meta")) {
      if (
        (meta.getAttribute("http-equiv") || "").trim().toLowerCase() !==
        "refresh"
      )
        continue;
      const content = meta.getAttribute("content") || "";
      const match =
        /^\s*\d+(?:\.\d+)?\s*;\s*url\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))/i.exec(
          content,
        );
      const target = match ? (match[1] ?? match[2] ?? match[3] ?? "") : "";
      if (target) return new URL(target, base).href;
    }
  } catch {}
  return "";
}

export async function bookFile(source, id) {
  let url;
  let expectedPath = "";
  if (source === "standardebooks") {
    if (
      !/^[a-z0-9-]+\/[a-z0-9-]+(?:\/[a-z0-9-]+){0,4}$/.test(id || "") ||
      id.length > 250
    )
      throw Error("Invalid book edition.");
    const { document } = parseHTML(
      await remote(
        "https://standardebooks.org/ebooks/" + id,
        15000,
        "text/html",
        { followSameOrigin: true },
      ),
    );
    const href = [...document.querySelectorAll("a[href]")]
      .map((a) => a.getAttribute("href"))
      .find((h) => /\.epub$/.test(h) && !/(_advanced|\.kepub)\.epub$/.test(h));
    if (!href) throw Error("This edition has no downloadable EPUB.");
    url = safeUrl(
      new URL(href, "https://standardebooks.org/ebooks/" + id).href,
    );
    if (
      url.hostname !== "standardebooks.org" ||
      !url.pathname.startsWith("/ebooks/")
    )
      throw Error("Unrecognized edition host.");
    expectedPath = url.pathname;
    url.searchParams.set("source", "download");
  } else if (source === "archive") {
    if (!/^[\w.-]{1,180}$/.test(id || "") || [".", ".."].includes(id))
      throw Error("Invalid archive identity.");
    const m = await json(
      "https://archive.org/metadata/" + encodeURIComponent(id),
    );
    if (String(m.metadata?.["access-restricted-item"]) === "true" || m.is_dark)
      throw Error(
        "This archive item requires lending access; choose a public edition.",
      );
    const file = (m.files || []).find(
      (f) =>
        /\.epub$/i.test(f.name || "") &&
        !f.private &&
        !/encrypted/i.test(f.format || ""),
    );
    if (!file)
      throw Error("This item has no unrestricted EPUB. Choose another edition.");
    url = safeUrl(
      "https://archive.org/download/" +
        encodeURIComponent(id) +
        "/" +
        encodeURIComponent(file.name),
    );
  } else throw Error("Unsupported book source.");
  let response;
  let redirects = 0;
  let tokenHops = 0;
  const isHtmlResponse = (r) =>
    /^(?:text\/html|application\/xhtml\+xml|application\/xml|text\/xml)/i.test(
      r.headers.get("content-type") || "",
    );
  while (true) {
    response = await fetch(url.href, {
      redirect: "manual",
      signal: AbortSignal.timeout(30000),
    });
    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      redirects++;
      if (redirects > MAX_DOWNLOAD_REDIRECTS)
        throw Error("The download redirects too many times.");
      if (!location) throw Error("The source returned an invalid redirect.");
      url = safeUrl(new URL(location, url).href);
      if (
        source === "archive"
          ? !(
              url.hostname === "archive.org" ||
              url.hostname.endsWith(".archive.org")
            )
          : url.hostname !== "standardebooks.org"
      )
        throw Error("The download moved to an unrecognized host.");
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw Error(
        "The edition could not be downloaded. Retry or choose another book.",
      );
    }
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > MAX_BOOK_BYTES) {
      await response.body?.cancel();
      throw Error("Book exceeds 100 MB.");
    }
    if (source === "standardebooks" && isHtmlResponse(response)) {
      let html;
      try {
        html = await readLimited(response, MAX_INTERSTITIAL_BYTES);
      } catch {
        throw Error(PAGE_NOT_EPUB);
      }
      const target = metaRefreshTarget(html, url.href);
      if (!target) throw Error(PAGE_NOT_EPUB);
      let next;
      try {
        next = safeUrl(target);
      } catch {
        throw Error("The edition moved to an unrecognized host.");
      }
      if (next.hostname !== "standardebooks.org")
        throw Error("The edition moved to an unrecognized host.");
      if (next.pathname !== expectedPath)
        throw Error("The edition moved to an unexpected address.");
      if (tokenHops >= MAX_TOKEN_HOPS)
        throw Error("The source redirects too many times.");
      tokenHops++;
      url = next;
      continue;
    }
    break;
  }
  if (isHtmlResponse(response)) {
    await response.body?.cancel();
    throw Error(PAGE_NOT_EPUB);
  }
  if (!response.body) throw Error(PAGE_NOT_EPUB);
  const reader = response.body.getReader(),
    prefix = [];
  let size = 0;
  while (size < 4) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.length;
    if (size > MAX_BOOK_BYTES) {
      await reader.cancel();
      throw Error("Book exceeds 100 MB.");
    }
    prefix.push(chunk.value);
  }
  const signature = new Uint8Array(4);
  let offset = 0;
  for (const chunk of prefix) {
    const slice = chunk.subarray(0, 4 - offset);
    signature.set(slice, offset);
    offset += slice.length;
    if (offset === 4) break;
  }
  if (
    signature[0] !== 80 ||
    signature[1] !== 75 ||
    signature[2] !== 3 ||
    signature[3] !== 4
  ) {
    await reader.cancel();
    throw Error(PAGE_NOT_EPUB);
  }
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of prefix) controller.enqueue(chunk);
      },
      async pull(controller) {
        try {
          const chunk = await reader.read();
          if (chunk.done) {
            controller.close();
            return;
          }
          size += chunk.value.length;
          if (size > MAX_BOOK_BYTES) {
            await reader.cancel();
            throw Error("Book exceeds 100 MB.");
          }
          controller.enqueue(chunk.value);
        } catch (e) {
          controller.error(e);
        }
      },
      cancel(reason) {
        return reader.cancel(reason);
      },
    }),
    {
      headers: {
        "Content-Type": "application/epub+zip",
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
