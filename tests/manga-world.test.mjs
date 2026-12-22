import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mangaResource,
  mangaImageUrl,
} from "../server/manga.mjs";
import { worldManga, worldSources } from "../server/manga-world.mjs";

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const html = (value, status = 200) =>
  new Response(value, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
const nextData = (value) =>
  html(
    '<script id="__NEXT_DATA__" type="application/json">' +
      JSON.stringify({ props: { pageProps: { data: value } } }) +
      "</script>",
  );

test("multilingual source catalog covers major reading languages", () => {
  const languages = new Set(worldSources.map((source) => source.language));
  for (const expected of ["Arabic", "French", "Japanese", "Spanish", "Italian", "Indonesian"])
    assert.ok(languages.has(expected) || [...languages].some((l) => l.startsWith(expected)));
  assert.ok(worldSources.some((source) => source.id === "ganganonline"));
  assert.ok(worldSources.some((source) => source.id === "kiryuu"));
  for (const source of worldSources) {
    assert.match(source.id, /^[a-z]+$/);
    assert.ok(source.website.startsWith("https://"));
    assert.ok(source.languages.length > 0);
  }
});

test("Madara sources parse search, details, Ajax chapters and reader images", async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const value = String(url);
    seen.push({ value, method: init.method || "GET", body: init.body });
    if (init.method === "POST" && value.includes("/wp-admin/admin-ajax.php"))
      return html(`
        <li class="wp-manga-chapter"><a href="https://starzmanga.org/manga/star-one/chapter-1/">Chapter 1</a></li>
        <li class="wp-manga-chapter"><a href="https://starzmanga.org/manga/star-one/chapter-2/">Chapter 2</a></li>
      `);
    if (value.includes("/manga/star-one/chapter-"))
      return html(`
        <script>ts_reader.run({"images":["https://starz.starzmanga.org/i/1.jpg","https://starz.starzmanga.org/i/2.jpg"]});</script>
      `);
    if (value.includes("/manga/star-one"))
      return html(`
        <h1 class="post-title">نجمة</h1>
        <div class="summary_image"><img data-src="https://starzmanga.org/cover.jpg"></div>
        <div class="author-content"><a>مؤلف</a></div>
        <div class="genres-content"><a>Manhwa</a></div>
        <div class="description-summary">قصة عربية</div>
        <input class="rating-post-id" value="12">
      `);
    if (value.includes("post_type=wp-manga"))
      return html(`
        <div class="c-tabs-item__content">
          <div class="post-title"><h3><a href="https://starzmanga.org/manga/star-one/">نجمة</a></h3></div>
          <img data-src="https://starzmanga.org/cover.jpg">
          <div class="genres"><a>Manhwa</a></div>
        </div>
      `);
    return html("<html></html>");
  });
  const search = await mangaResource("mangastarz", "search", { q: "نجمة" });
  assert.equal(search.items.length, 1);
  assert.equal(search.items[0].sourceId, "manga/star-one");
  assert.deepEqual(search.items[0].languages, ["ar"]);
  assert.equal(search.items[0].format, "manhwa");
  const details = await mangaResource("mangastarz", "details", {
    id: "manga/star-one",
  });
  assert.equal(details.media.title, "نجمة");
  assert.equal(details.media.creator, "مؤلف");
  const chapters = await mangaResource("mangastarz", "chapters", {
    id: "manga/star-one",
  });
  assert.deepEqual(
    chapters.chapters.map((chapter) => chapter.number),
    ["1", "2"],
  );
  assert.ok(seen.some((entry) => entry.method === "POST" && entry.body.includes("manga=12")));
  const pages = await mangaResource("mangastarz", "pages", {
    id: "manga/star-one/chapter-1",
  });
  assert.equal(pages.pages.length, 2);
  assert.equal(
    pages.pages[0].url,
    "https://starz.starzmanga.org/i/1.jpg",
  );
  assert.equal(
    mangaImageUrl("https://starz.starzmanga.org/i/1.jpg"),
    "https://starz.starzmanga.org/i/1.jpg",
  );
  assert.throws(() =>
    mangaImageUrl("https://starzmanga.org/admin/users"),
  );
  await assert.rejects(() =>
    mangaResource("mangastarz", "pages", { id: "manga/../admin" }),
  );
});

test("MangaThemesia (SushiScan) parses search, chapters and base64 reader payloads", async (t) => {
  const encoded = Buffer.from(
    'ts_reader.run({"images":["https://sushiscan.net/p1.jpg","https://sushiscan.net/p2.jpg"]})',
  ).toString("base64");
  t.mock.method(globalThis, "fetch", async (url) => {
    const value = String(url);
    if (value.includes("/page/1/?s="))
      return html(`
        <div class="listupd"><div class="bs"><div class="bsx">
          <a href="https://sushiscan.net/manga/fr-one/" title="Titre FR"><img data-src="https://sushiscan.net/c.jpg"></a>
        </div></div></div>
      `);
    if (value.includes("/manga/fr-one/chapitre-1"))
      return html(`<div id="readerarea"></div><script src="data:text/javascript;base64,${encoded}"></script>`);
    if (value.includes("/manga/fr-one"))
      return html(`
        <h1 class="entry-title">Titre FR</h1>
        <div class="thumb"><img src="https://sushiscan.net/c.jpg"></div>
        <div class="entry-content" itemprop="description">Résumé</div>
        <div id="chapterlist"><ul>
          <li><a href="https://sushiscan.net/manga/fr-one/chapitre-1/"><span class="chapternum">Chapitre 1</span></a></li>
        </ul></div>
      `);
    return html("<html></html>");
  });
  const search = await mangaResource("sushiscan", "search", { q: "Titre" });
  assert.equal(search.items[0].title, "Titre FR");
  assert.deepEqual(search.items[0].languages, ["fr"]);
  const chapters = await mangaResource("sushiscan", "chapters", {
    id: "manga/fr-one",
  });
  assert.equal(chapters.chapters[0].number, "1");
  const pages = await mangaResource("sushiscan", "pages", {
    id: "manga/fr-one/chapitre-1",
  });
  assert.deepEqual(
    pages.pages.map((page) => page.url),
    ["https://sushiscan.net/p1.jpg", "https://sushiscan.net/p2.jpg"],
  );
});

test("Gangan Online parses NextData for Japanese official titles, chapters and pages", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const value = String(url);
    if (value.includes("/search/result?keyword="))
      return nextData({
        sections: [
          {
            titleLinks: [
              { titleId: 1599, header: "作品", imageUrl: "/cover.webp" },
              { titleId: 2, header: "小説", imageUrl: "/novel.webp", isNovel: true },
            ],
          },
        ],
      });
    if (value.includes("/title/1599/chapter/133130"))
      return nextData({
        pages: [
          { image: { imageUrl: "/secure/page1.webp" } },
          { linkImage: { imageUrl: "/secure/page2.webp" } },
        ],
      });
    if (value.includes("/title/1599"))
      return html(
        '<script id="__NEXT_DATA__">' +
          JSON.stringify({
            props: {
              pageProps: {
                data: {
                  default: {
                    titleName: "作品",
                    author: "作者",
                    description: "説明",
                    imageUrl: "/cover.webp",
                    chapters: [
                      { id: 133130, status: 4, mainText: "第3.5話", subText: "ゲスト" },
                      { id: 999, status: 1, mainText: "非公開" },
                    ],
                  },
                },
              },
            },
          }) +
          "</script>",
      );
    if (value.endsWith("/rensai"))
      return nextData({
        titleSections: [{ titles: [{ titleId: 1599, header: "作品", imageUrl: "/cover.webp" }] }],
      });
    return html("<html></html>");
  });
  const search = await mangaResource("ganganonline", "search", { q: "作品" });
  assert.equal(search.items.length, 1);
  assert.equal(search.items[0].sourceId, "1599");
  const details = await mangaResource("ganganonline", "details", { id: "1599" });
  assert.equal(details.media.title, "作品");
  const chapters = await mangaResource("ganganonline", "chapters", { id: "1599" });
  assert.deepEqual(chapters.chapters.map((chapter) => chapter.id), ["1599/133130"]);
  const pages = await mangaResource("ganganonline", "pages", {
    id: "1599/133130",
  });
  assert.deepEqual(
    pages.pages.map((page) => page.url),
    [
      "https://www.ganganonline.com/secure/page1.webp",
      "https://www.ganganonline.com/secure/page2.webp",
    ],
  );
});

test("MangaWorld parses Italian archive, chapters and reader pages", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const value = String(url);
    if (value.includes("/archive?"))
      return html(`
        <div class="archive-grid"><article class="archive-card">
          <div class="card-cover"><img src="https://cdn.mangaworld.me/cover.jpg"></div>
          <div class="card-title"><a href="https://www.mangaworld.me/manga/2906/test" title="Test ITA">Test ITA</a></div>
        </article></div>
      `);
    if (value.includes("/manga/2906/test/read/abc"))
      return html(`<img class="reader-page" src="https://cdn.mangaworld.me/chapters/1.jpg">`);
    if (value.includes("/manga/2906/test"))
      return html(`
        <div class="manga-info">
          <h1 class="manga-title">Test ITA</h1>
          <div class="manga-facts"><a href="?author=x">Autore</a></div>
          <div class="manga-plot">Trama</div>
        </div>
        <div class="manga-cover"><img src="https://cdn.mangaworld.me/cover.jpg"></div>
        <div class="volume-list"><div class="ch-row">
          <a class="ch" href="https://www.mangaworld.me/manga/2906/test/read/abc?style=pages"><span class="ch-name">Capitolo 1</span></a>
        </div></div>
      `);
    return html("<html></html>");
  });
  const search = await mangaResource("mangaworld", "search", { q: "Test" });
  assert.equal(search.items[0].sourceId, "manga/2906/test");
  const chapters = await mangaResource("mangaworld", "chapters", {
    id: "manga/2906/test",
  });
  assert.equal(chapters.chapters[0].number, "1");
  const pages = await mangaResource("mangaworld", "pages", {
    id: "manga/2906/test/read/abc",
  });
  assert.equal(pages.pages[0].url, "https://cdn.mangaworld.me/chapters/1.jpg");
});

test("TuttoAnimeManga reads PizzaReader JSON and Kiryuu uses the WordPress API", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const value = String(url);
    if (value.endsWith("/api/comics") || value.endsWith("/api/search/Comic"))
      return json({
        comics: [
          {
            title: "Comic IT",
            thumbnail: "https://tuttoanimemanga.net/c.jpg",
            url: "/comics/comic-it",
          },
        ],
      });
    if (value.endsWith("/api/comics/comic-it"))
      return json({
        comic: {
          title: "Comic IT",
          author: "Autore",
          description: "Storia",
          url: "/comics/comic-it",
          genres: [{ name: "Azione" }],
          chapters: [
            {
              full_title: "Ch.1",
              chapter: 1,
              subchapter: null,
              url: "/read/comic-it/it/ch/1",
              teams: [{ name: "Team" }],
            },
          ],
        },
      });
    if (value.endsWith("/api/read/comic-it/it/ch/1"))
      return json({
        chapter: {
          pages: ["https://tuttoanimemanga.net/storage/001.png"],
        },
      });
    if (value.includes("/wp-json/wp/v2/manga?")) {
      const params = new URL(value).searchParams;
      if (params.get("search") !== null)
        return json([
          {
            id: 852557,
            slug: "id-one",
            title: { rendered: "Judul" },
            content: { rendered: "<p>Deskripsi</p>" },
            link: "https://v8.kiryuu.to/manga/id-one/",
          },
        ]);
      return json([
        {
          id: 852557,
          slug: "id-one",
          title: { rendered: "Judul" },
          content: { rendered: "<p>Deskripsi</p>" },
          link: "https://v8.kiryuu.to/manga/id-one/",
        },
      ]);
    }
    if (value.includes("action=chapter_list"))
      return html(`
        <div data-chapter-number="1"><a href="https://v8.kiryuu.to/manga/id-one/chapter-1/"><span>Chapter 1</span><time datetime="2026-01-01"></time></a></div>
      `);
    if (value.includes("/manga/id-one/chapter-1"))
      return html(`<section data-image-data><img src="https://v8.kiryuu.to/wp-content/uploads/p1.jpg"></section>`);
    return html("<html></html>");
  });
  const search = await mangaResource("tuttoanimemanga", "search", { q: "Comic" });
  assert.equal(search.items[0].sourceId, "comics/comic-it");
  const details = await mangaResource("tuttoanimemanga", "details", {
    id: "comics/comic-it",
  });
  assert.equal(details.media.creator, "Autore");
  const chapters = await mangaResource("tuttoanimemanga", "chapters", {
    id: "comics/comic-it",
  });
  assert.equal(chapters.chapters[0].number, "1");
  const pages = await mangaResource("tuttoanimemanga", "pages", {
    id: "read/comic-it/it/ch/1",
  });
  assert.equal(pages.pages[0].url, "https://tuttoanimemanga.net/storage/001.png");

  const idSearch = await mangaResource("kiryuu", "search", { q: "Judul" });
  assert.equal(idSearch.items[0].sourceId, "id-one");
  const idChapters = await mangaResource("kiryuu", "chapters", { id: "id-one" });
  assert.equal(idChapters.chapters[0].id, "manga/id-one/chapter-1");
  const idPages = await mangaResource("kiryuu", "pages", {
    id: "manga/id-one/chapter-1",
  });
  assert.equal(idPages.pages[0].url, "https://v8.kiryuu.to/wp-content/uploads/p1.jpg");
});

test("MangaDex search passes the selected translated language", async (t) => {
  let seen = "";
  t.mock.method(globalThis, "fetch", async (url) => {
    seen = String(url);
    return new Response(JSON.stringify({ data: [], limit: 24, total: 0 }), {
      headers: { "Content-Type": "application/json" },
    });
  });
  await mangaResource("mangadex", "search", { q: "one", lang: "ar" });
  assert.match(seen, /availableTranslatedLanguage%5B%5D=ar/);
  const arabic = await import("../src/providers/manga.ts").catch(() => null);
  if (arabic) {
    assert.equal(arabic.isRtlLanguage("ar"), true);
    assert.equal(arabic.isRtlLanguage("en"), false);
  }
});

test("InManga and MangaOni adapters handle form search and encoded pages", async (t) => {
  const encoded = Buffer.from(
    'https://manga-oni.com/img/||["01.jpg","02.jpg"]',
  ).toString("base64");
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const value = String(url);
    if (value.includes("/manga/getMangasConsultResult"))
      return html(`
        <a href="https://inmanga.com/ver/manga/es-one/42">
          <img data-src="https://cdn1.intomanga.com/cover.jpg">
          <h4 class="m0">Español</h4>
        </a>
      `);
    if (value.includes("/chapter/getall"))
      return json({
        data: {
          success: true,
          result: [
            { identification: "chap-a", friendlyChapterNumber: "1", number: 1 },
          ],
        },
      });
    if (value.includes("/chapter/chapterIndexControls"))
      return html(`
        <input id="ChapterIdentification" value="chap-a">
        <input id="MangaIdentification" value="42">
        <img class="ImageContainer" id="p1">
      `);
    if (value.includes("/ver/manga/es-one/42"))
      return html(`
        <div class="col-md-9"><h1>Español</h1><div class="panel-body">Resumen</div></div>
        <div class="col-md-3"><div class="panel widget"><img src="https://cdn1.intomanga.com/cover.jpg"></div></div>
      `);
    if (value.includes("manga-oni.com/buscar"))
      return html(`
        <div id="article-div"><div><a href="https://manga-oni.com/serie/es-oni">Oni ES</a><img data-src="https://manga-oni.com/cover.jpg"></div></div>
      `);
    if (value.includes("manga-oni.com/serie/es-oni/cap/1"))
      return html(`<script>var unicap = '${encoded}';</script>`);
    if (value.includes("manga-oni.com/serie/es-oni"))
      return html(`
        <h1>Oni ES</h1>
        <img src="https://manga-oni.com/cover.jpg">
        <div id="info-i">Autor: Alguien</div>
        <div id="sinopsis">Historia</div>
        <div id="c_list"><a href="https://manga-oni.com/serie/es-oni/cap/1"><span data-num="1">Capítulo 1</span></a></div>
      `);
    return html("<html></html>");
  });
  const search = await mangaResource("inmanga", "search", { q: "es" });
  assert.equal(search.items[0].sourceId, "ver/manga/es-one/42");
  assert.equal(search.items[0].languages[0], "es");
  const chapters = await mangaResource("inmanga", "chapters", {
    id: "ver/manga/es-one/42",
  });
  assert.equal(chapters.chapters[0].number, "1");
  const pages = await mangaResource("inmanga", "pages", { id: "chap-a" });
  assert.equal(
    pages.pages[0].url,
    "https://cdn1.intomanga.com/i/m/42/c/chap-a/o/p1.jpg",
  );
  const oni = await mangaResource("mangaoni", "search", { q: "Oni" });
  assert.equal(oni.items[0].sourceId, "serie/es-oni");
  const oniPages = await mangaResource("mangaoni", "pages", {
    id: "serie/es-oni/cap/1",
  });
  assert.deepEqual(
    oniPages.pages.map((page) => page.url),
    ["https://manga-oni.com/img/01.jpg", "https://manga-oni.com/img/02.jpg"],
  );
});
