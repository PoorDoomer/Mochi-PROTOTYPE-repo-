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
  for (const id of [
    "webtoonfr",
    "mangaskai",
    "poseidonscans",
    "3asq",
    "arabtoons",
    "mangarabi",
    "procomic",
    "mangatime",
    "teamx",
  ])
    assert.ok(worldSources.some((source) => source.id === id), id);
  for (const source of worldSources) {
    assert.match(source.id, /^[a-z0-9]+$/);
    assert.ok(source.website.startsWith("https://"));
    assert.ok(source.languages.length > 0);
  }
});

function nuxtHtml(root) {
  const values = [["ShallowReactive", 1]];
  const put = (value) => {
    if (value === null || typeof value === "string" || typeof value === "boolean")
      return value;
    if (typeof value === "number") {
      values.push(value);
      return values.length - 1;
    }
    const index = values.push(null) - 1;
    if (Array.isArray(value)) {
      values[index] = value.map(put);
    } else {
      const object = {};
      for (const [key, item] of Object.entries(value)) {
        if (item !== undefined) object[key] = put(item);
      }
      values[index] = object;
    }
    return index;
  };
  put(root);
  return html(
    '<script id="__NUXT_DATA__" type="application/json">' +
      JSON.stringify(values) +
      "</script>",
  );
}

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

test("WEBTOON Français parses official search, browse, details, chapters and viewer pages", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const value = String(url);
    if (value.includes("/fr/search?"))
      return html(
        '<a href="https://www.webtoons.com/fr/romance/one-story/list?title_no=7950" class="link _card_item">' +
          '<img src="https://webtoon-phinf.pstatic.net/cover.jpg">' +
          '<div class="info_text"><strong class="title">Une Histoire</strong><div class="author">Auteur</div></div></a>',
      );
    if (value.includes("/fr/originals"))
      return html(
        '<a href="https://www.webtoons.com/fr/fantasy/original-story/list?title_no=42" class="link _originals_title_a">' +
          '<img src="https://webtoon-phinf.pstatic.net/original.jpg"><div class="info_text"><strong class="title">Original</strong></div></a>',
      );
    if (value.includes("/ep-1/viewer"))
      return html(
        '<div id="_imageList">' +
          '<img class="_images" src="https://webtoons-static.pstatic.net/image/bg_transparency.png" data-url="https://webtoon-phinf.pstatic.net/p1.jpg?type=q90">' +
          '<img class="_images" data-url="https://webtoon-phinf.pstatic.net/p2.jpg?type=q90"></div>',
      );
    if (value.includes("/list?title_no=7950"))
      return html(
        '<meta property="og:image" content="https://swebtoon-phinf.pstatic.net/cover.jpg">' +
          '<meta name="description" content="Un résumé officiel.">' +
          '<meta property="com-linewebtoon:webtoon:author" content="Auteur">' +
          '<h2 class="genre g_romance">Romance</h2><h1 class="subj">Une Histoire</h1>' +
          '<span class="episode_count">2 épisodes</span>' +
          '<ul><li class="_episodeItem detail_list_item" data-episode-no="2">' +
          '<a href="https://www.webtoons.com/fr/romance/one-story/ep-2/viewer?title_no=7950&episode_no=2"><span class="subj"><span>Ep. 2</span></span></a></li>' +
          '<li class="_episodeItem detail_list_item" data-episode-no="1">' +
          '<a href="https://www.webtoons.com/fr/romance/one-story/ep-1/viewer?title_no=7950&episode_no=1"><span class="subj"><span>Ep. 1</span></span></a></li></ul>' +
          '<script>window.__episodeListState__ = { episodeListParam: { serviceEpisodeNoList: [2,1] } };</script>',
      );
    return html("<html></html>");
  });
  const search = await mangaResource("webtoonfr", "search", { q: "one" });
  assert.equal(search.items.length, 1);
  assert.equal(search.items[0].sourceId, "romance/one-story/7950");
  assert.equal(search.items[0].format, "manhwa");
  assert.deepEqual(search.items[0].languages, ["fr"]);
  const browse = await mangaResource("webtoonfr", "search", { q: "" });
  assert.equal(browse.items[0].sourceId, "fantasy/original-story/42");
  const details = await mangaResource("webtoonfr", "details", {
    id: "romance/one-story/7950",
  });
  assert.equal(details.media.title, "Une Histoire");
  assert.equal(details.media.creator, "Auteur");
  assert.equal(details.media.cover, "https://swebtoon-phinf.pstatic.net/cover.jpg");
  const chapters = await mangaResource("webtoonfr", "chapters", {
    id: "romance/one-story/7950",
  });
  assert.deepEqual(
    chapters.chapters.map((chapter) => chapter.id),
    ["romance/one-story/7950/1", "romance/one-story/7950/2"],
  );
  assert.equal(chapters.next, null);
  const pages = await mangaResource("webtoonfr", "pages", {
    id: "romance/one-story/7950/1",
  });
  assert.deepEqual(
    pages.pages.map((page) => page.url),
    [
      "https://webtoon-phinf.pstatic.net/p1.jpg?type=q90",
      "https://webtoon-phinf.pstatic.net/p2.jpg?type=q90",
    ],
  );
  assert.equal(
    mangaImageUrl("https://webtoon-phinf.pstatic.net/p1.jpg"),
    "https://webtoon-phinf.pstatic.net/p1.jpg",
  );
  await assert.rejects(() =>
    mangaResource("webtoonfr", "details", { id: "romance/one-story/not-a-number" }),
  );
});

test("Mangas Kaï decodes Nuxt payloads for catalogue, details, chapters and pages", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const value = String(url);
    if (value.includes("/catalogue/"))
      return nuxtHtml({
        data: {
          "catalogue-q=overgeared": {
            premiers: [
              {
                id: 1101,
                t: "Overgeared",
                slug: "overgeared",
                c: "/i/mangas/c.jpg",
                y: "manhwa",
              },
            ],
          },
        },
      });
    if (value.includes("/chapitre-0/"))
      return nuxtHtml({
        data: {
          "chapitre-overgeared/chapitre-0": {
            pages: [
              { u: "/p/page-a.webp", w: 800, h: 4375 },
              { u: "/p/page-b.webp", w: 800, h: 1875 },
            ],
          },
        },
      });
    if (value.includes("/manga/overgeared/"))
      return nuxtHtml({
        data: {
          "fiche-overgeared": {
            s: {
              id: 1101,
              t: "Overgeared",
              slug: "overgeared",
              couv: "/i/mangas/c/288/1/w960.webp",
              mini: "/i/mangas/c/288/1/c360.webp",
              type: "manhwa",
              genres: [{ nom: "Action" }, { nom: "Fantasy" }],
              auteurs: ["LEE Dong Wook"],
              artistes: ["Team Argo"],
              synopsis: "Résumé Kaï.",
              chapitres: [
                { id: 22582312, nom: "Chapitre 337", slug: "chapitre-337" },
                { id: 22636, nom: "Chapitre 0", slug: "chapitre-0" },
              ],
            },
          },
        },
      });
    return html("<html></html>");
  });
  const search = await mangaResource("mangaskai", "search", {
    q: "overgeared",
  });
  assert.equal(search.items.length, 1);
  assert.equal(search.items[0].sourceId, "manga/overgeared");
  assert.equal(search.items[0].format, "manhwa");
  const details = await mangaResource("mangaskai", "details", {
    id: "manga/overgeared",
  });
  assert.equal(details.media.title, "Overgeared");
  assert.equal(details.media.creator, "LEE Dong Wook, Team Argo");
  assert.equal(details.media.description, "Résumé Kaï.");
  const chapters = await mangaResource("mangaskai", "chapters", {
    id: "manga/overgeared",
  });
  assert.deepEqual(
    chapters.chapters.map((chapter) => chapter.id),
    ["manga/overgeared/chapitre-0", "manga/overgeared/chapitre-337"],
  );
  const pages = await mangaResource("mangaskai", "pages", {
    id: "manga/overgeared/chapitre-0",
  });
  assert.deepEqual(
    pages.pages.map((page) => page.url),
    ["https://mangaskai.com/p/page-a.webp", "https://mangaskai.com/p/page-b.webp"],
  );
  assert.equal(
    mangaImageUrl("https://mangaskai.com/p/page-a.webp"),
    "https://mangaskai.com/p/page-a.webp",
  );
  await assert.rejects(() =>
    mangaResource("mangaskai", "pages", { id: "manga/overgeared/../../admin" }),
  );
});

test("Poseidon Scans uses JSON search, JSON-LD details and extensionless chapter images", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const value = String(url);
    if (value.includes("/api/search?"))
      return json({
        mangas: [
          {
            id: "m1",
            title: "Reine",
            slug: "reine",
            coverImage: "storage/covers/reine.webp",
            _count: { chapters: 2 },
          },
        ],
        total: 1,
        pages: 1,
      });
    if (value.endsWith("/serie/reine/chapter/1"))
      return html(
        '<div>/api/chapters/reine/cm123/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee</div>' +
          '<div>/api/chapters/reine/cm123/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee</div>' +
          '<div>/api/chapters/previews/cm123/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee</div>',
      );
    if (value.endsWith("/serie/reine"))
      return html(
        '<html><body>' +
          '<script type="application/ld+json">' +
          JSON.stringify({
            "@context": "https://schema.org",
            "@type": "ComicSeries",
            name: "Reine",
            description: "Synopsis Poseidon.",
            image: "https://poseidon-scans.net/api/covers/reine.webp",
            author: { "@type": "Person", name: "Non spécifié" },
            artist: { "@type": "Person", name: "Blue-Deep" },
            genre: ["Romance", "Action"],
          }) +
          "</script><h1>Reine</h1><dl><dt>Type</dt><dd>MANHWA</dd></dl>" +
          '<a href="/serie/reine/chapter/2">Chapitre 2</a>' +
          '<a href="/serie/reine/chapter/1">Chapitre 1</a></body></html>',
      );
    return html("<html></html>");
  });
  const search = await mangaResource("poseidonscans", "search", { q: "reine" });
  assert.equal(search.items[0].sourceId, "serie/reine");
  assert.equal(
    search.items[0].cover,
    "https://poseidon-scans.net/api/covers/reine.webp",
  );
  const details = await mangaResource("poseidonscans", "details", {
    id: "serie/reine",
  });
  assert.equal(details.media.title, "Reine");
  assert.equal(details.media.creator, "Blue-Deep");
  assert.equal(details.media.format, "manhwa");
  assert.equal(details.media.description, "Synopsis Poseidon.");
  const chapters = await mangaResource("poseidonscans", "chapters", {
    id: "serie/reine",
  });
  assert.deepEqual(chapters.chapters.map((chapter) => chapter.number), ["1", "2"]);
  const pages = await mangaResource("poseidonscans", "pages", {
    id: "serie/reine/chapter/1",
  });
  assert.deepEqual(
    pages.pages.map((page) => page.url),
    [
      "https://poseidon-scans.net/api/chapters/reine/cm123/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    ],
  );
  assert.equal(
    mangaImageUrl(
      "https://poseidon-scans.net/api/chapters/reine/cm123/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    ),
    "https://poseidon-scans.net/api/chapters/reine/cm123/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  );
  assert.throws(() =>
    mangaImageUrl("https://poseidon-scans.net/api/admin/users"),
  );
});

test("3Asq uses AJAX chapter fragments and Arabic metadata through the Madara adapter", async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const value = String(url);
    seen.push({ value, method: init.method || "GET" });
    if (value.includes("post_type=wp-manga"))
      return html(
        '<div class="c-tabs-item__content"><div class="post-title"><h3><a href="https://3asq.online/manga/dear-anemone/">Dear Anemone</a></h3></div>' +
          '<img data-src="https://3asq.online/cover.jpg"><div class="genres"><a>مانجا</a></div></div>',
      );
    if (value.includes("/manga/dear-anemone/ajax/chapters/"))
      return html(
        '<ul class="main version-chap">' +
          '<li class="wp-manga-chapter"><a href="https://3asq.online/manga/dear-anemone/17/">17 - الفجر.</a></li>' +
          '<li class="wp-manga-chapter"><a href="https://3asq.online/manga/dear-anemone/8/">8 - فتاة الذئب.</a></li></ul>',
      );
    if (value.includes("/manga/dear-anemone/8"))
      return html(
        '<div class="reading-content"><img class="wp-manga-chapter-img" data-src="https://3asq.online/wp-content/uploads/p1.jpg"></div>',
      );
    if (value.includes("/manga/dear-anemone"))
      return html(
        '<h1 class="post-title">Dear Anemone</h1>' +
          '<div class="summary_image"><img data-src="https://3asq.online/cover.jpg"></div>' +
          '<div class="summary_content">3.7 تقييم</div>' +
          '<div class="manga-excerpt summary__content">Synopsis arabe.</div>' +
          '<div class="author-content"><a>Matsui,Rin</a></div>' +
          '<div class="genres-content"><a>أكشن</a><a>رعب</a></div>',
      );
    return html("<html></html>");
  });
  const search = await mangaResource("3asq", "search", { q: "one" });
  assert.equal(search.items[0].sourceId, "manga/dear-anemone");
  assert.deepEqual(search.items[0].languages, ["ar"]);
  const details = await mangaResource("3asq", "details", {
    id: "manga/dear-anemone",
  });
  assert.equal(details.media.title, "Dear Anemone");
  assert.equal(details.media.description, "Synopsis arabe.");
  assert.equal(details.media.creator, "Matsui,Rin");
  assert.deepEqual(details.media.tags, ["أكشن", "رعب"]);
  const chapters = await mangaResource("3asq", "chapters", {
    id: "manga/dear-anemone",
  });
  assert.deepEqual(chapters.chapters.map((chapter) => chapter.number), ["8", "17"]);
  assert.ok(seen.some((entry) => entry.value.includes("/ajax/chapters/?t=1")));
  assert.ok(!seen.some((entry) => entry.value.includes("admin-ajax.php")));
  const pages = await mangaResource("3asq", "pages", {
    id: "manga/dear-anemone/8",
  });
  assert.deepEqual(
    pages.pages.map((page) => page.url),
    ["https://3asq.online/wp-content/uploads/p1.jpg"],
  );
  assert.equal(
    mangaImageUrl("https://3asq.online/wp-content/uploads/p1.jpg"),
    "https://3asq.online/wp-content/uploads/p1.jpg",
  );
});

test("Arab Toons reads API search, details, chapter list and Nuxt chapter images", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const value = String(url);
    if (value.includes("/api/manga/search?"))
      return json({
        data: [
          {
            id: 77,
            title: "nana for one",
            cover: "cover.webp",
            slug: "nana-for-one",
            type: 1,
            rating: 0,
          },
        ],
      });
    if (value.includes("/api/manga/77/chapters"))
      return json({
        data: {
          items: [
            { id: 2, slug: "2", number: 2, title: null },
            { id: 1, slug: "الفصل-1", number: 1, title: null },
          ],
        },
      });
    if (value.includes("/api/manga/nana-for-one"))
      return json({
        data: {
          mangaDetails: {
            id: 77,
            title: "Nana",
            slug: "nana-for-one",
            cover: "cover.webp",
            description: "Résumé.",
            author: "Auteur",
            artist: "Auteur",
            type: 2,
            releaseYear: "2026",
            genres: [{ id: 1, name: "خيال" }],
          },
        },
      });
    if (value.includes("/manga/nana-for-one/"))
      return nuxtHtml({
        data: {
          "chapter-nana-for-one-الفصل-1": {
            mangaDir: "mdir",
            chapterDir: "cdir",
            images: [{ name: "001.webp" }, { name: "002.webp" }],
          },
        },
      });
    if (value === "https://arabtoons.net/")
      return nuxtHtml({
        data: {
          home: {
            featuredMangas: [],
            popularMangas: [
              {
                id: 77,
                title: "Nana",
                slug: "nana-for-one",
                cover: "cover.webp",
                type: 2,
              },
            ],
          },
        },
      });
    return html("<html></html>");
  });
  const search = await mangaResource("arabtoons", "search", { q: "one" });
  assert.equal(search.items.length, 1);
  assert.equal(search.items[0].sourceId, "nana-for-one");
  assert.equal(
    search.items[0].cover,
    "https://arabtoons.net/storage/covers/md/cover.webp",
  );
  assert.deepEqual(search.items[0].languages, ["ar"]);
  const browse = await mangaResource("arabtoons", "search", { q: "" });
  assert.equal(browse.items[0].sourceId, "nana-for-one");
  const details = await mangaResource("arabtoons", "details", {
    id: "nana-for-one",
  });
  assert.equal(details.media.title, "Nana");
  assert.equal(details.media.format, "manhwa");
  assert.equal(details.media.description, "Résumé.");
  assert.equal(details.media.year, 2026);
  const chapters = await mangaResource("arabtoons", "chapters", {
    id: "nana-for-one",
  });
  assert.deepEqual(chapters.chapters.map((chapter) => chapter.number), ["1", "2"]);
  assert.equal(
    chapters.chapters[0].id,
    "manga/nana-for-one/%D8%A7%D9%84%D9%81%D8%B5%D9%84-1",
  );
  const pages = await mangaResource("arabtoons", "pages", {
    id: chapters.chapters[0].id,
  });
  assert.deepEqual(
    pages.pages.map((page) => page.url),
    [
      "https://arabtoons.net/storage/mangas/mdir/cdir/001.webp",
      "https://arabtoons.net/storage/mangas/mdir/cdir/002.webp",
    ],
  );
  assert.equal(
    mangaImageUrl("https://arabtoons.net/storage/mangas/mdir/cdir/001.webp"),
    "https://arabtoons.net/storage/mangas/mdir/cdir/001.webp",
  );
});

test("Manga Arabi parses search, JSON-LD details, paginated chapters and reader CDN pages", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const value = String(url);
    if (value.includes("/search?q=one"))
      return html(
        '<div><a href="/manga/one-piece"><img src="https://cdn.mangarabi.com/cover.jpg" alt="One Piece"></a></div>' +
          '<div><a href="/manga/one-piece">One Piece</a></div>' +
          '<div><a href="/manga/other"><img src="https://cdn.mangarabi.com/other.jpg" alt="Other"></a></div>',
      );
    if (value.includes("page=2"))
      return html(
        '<a href="/read/one-piece/chapter-1">الفصل 1</a>' +
          '<a href="/read/one-piece/chapter-3">الفصل 3</a>',
      );
    if (value.includes("page=3")) return html("<html></html>");
    if (value.endsWith("/read/one-piece/chapter-1"))
      return html(
        '<img src="https://reader-cdn.mangarabi.com/reader/ch/002.webp?t=abc">' +
          '<img src="https://reader-cdn.mangarabi.com/reader/ch/001.webp?t=abc">',
      );
    if (value.endsWith("/manga/one-piece"))
      return html(
        "<html><body><h1>One Piece</h1>" +
          '<script type="application/ld+json">' +
          JSON.stringify({
            "@context": "https://schema.org",
            "@type": "ComicSeries",
            name: "One Piece",
            description: "Synopsis Arabi.",
            image: "https://cdn.mangarabi.com/series/x/cover.webp",
            genre: ["أكشن", "مغامرة"],
            author: { "@type": "Person", name: "Oda" },
            startDate: "1997",
          }) +
          "</script><div>مانهوا</div>" +
          '<a href="/read/one-piece/chapter-2">الفصل 2</a>' +
          '<a href="/read/one-piece/chapter-1">الفصل 1</a>' +
          '<a href="/manga/one-piece?page=2#chapters">2</a></body></html>',
      );
    return html("<html></html>");
  });
  const search = await mangaResource("mangarabi", "search", { q: "one" });
  assert.equal(search.items.length, 2);
  assert.equal(search.items[0].sourceId, "manga/one-piece");
  assert.equal(search.items[0].title, "One Piece");
  const details = await mangaResource("mangarabi", "details", {
    id: "manga/one-piece",
  });
  assert.equal(details.media.title, "One Piece");
  assert.equal(details.media.creator, "Oda");
  assert.equal(details.media.description, "Synopsis Arabi.");
  assert.equal(details.media.format, "manhwa");
  assert.equal(details.media.year, 1997);
  const chapters = await mangaResource("mangarabi", "chapters", {
    id: "manga/one-piece",
  });
  assert.deepEqual(
    chapters.chapters.map((chapter) => chapter.id),
    [
      "read/one-piece/chapter-1",
      "read/one-piece/chapter-2",
      "read/one-piece/chapter-3",
    ],
  );
  const pages = await mangaResource("mangarabi", "pages", {
    id: "read/one-piece/chapter-1",
  });
  assert.deepEqual(
    pages.pages.map((page) => page.url),
    [
      "https://reader-cdn.mangarabi.com/reader/ch/001.webp?t=abc",
      "https://reader-cdn.mangarabi.com/reader/ch/002.webp?t=abc",
    ],
  );
  assert.equal(
    mangaImageUrl("https://reader-cdn.mangarabi.com/reader/ch/001.webp"),
    "https://reader-cdn.mangarabi.com/reader/ch/001.webp",
  );
});

test("ProComic maps API search/details/chapters and app reader images", async (t) => {
  const item = {
    id: 956,
    title: "The Good Student",
    slug: "the-good-student",
    description: "Résumé ProComic.",
    type: "manhwa",
    thumbnail: "https://app.procomic.net/series-cards/956/cover.avif",
    metadata: {
      author: "Auteur",
      genres: ["Action", "Drama"],
      tags: [],
    },
  };
  t.mock.method(globalThis, "fetch", async (url) => {
    const value = String(url);
    if (value.includes("/api/public/series/search?"))
      return json({
        data: [item],
        meta: { page: 1, pages: 1, total: 1, limit: 20 },
      });
    if (value.includes("/api/public/content?"))
      return json({
        data: [item],
        meta: { page: 1, pages: 1, total: 1, limit: 20 },
      });
    if (value.endsWith("/api/public/content/956"))
      return json({
        id: 956,
        title: "The Good Student",
        slug: "the-good-student",
        description: "Résumé ProComic.",
        type: "manhwa",
        thumbnail: "https://app.procomic.net/series-cards/956/cover.avif",
        metadata: {
          author: "Auteur",
          artist: "Artiste",
          genres: ["Action", "Drama"],
          tags: ["School"],
          year: "2026",
        },
      });
    if (value.includes("/api/public/chapters?contentId=956"))
      return json({
        chapters: [
          {
            id: 270306,
            content_id: 956,
            chapter_number: "1",
            title: "بداية",
            language: "AR",
            status: "approved",
          },
          {
            id: 270308,
            content_id: 956,
            chapter_number: "2",
            language: "AR",
            status: "approved",
            lockedByCoins: true,
          },
        ],
      });
    if (value.endsWith("/ar/chapter/the-good-student-1-270306"))
      return html(
        '<script>self.__next_f.push([1,"appImages":[{"desktop":"https://app.procomic.net/chapters/956/270306/p2/two-desktop.avif"},{"desktop":"https://app.procomic.net/chapters/956/270306/p1/one-desktop.avif"}]"])</script>',
      );
    return html("<html></html>");
  });
  const search = await mangaResource("procomic", "search", { q: "good student" });
  assert.equal(search.items.length, 1);
  assert.equal(search.items[0].sourceId, "the-good-student-956");
  assert.equal(search.items[0].format, "manhwa");
  assert.equal(
    search.items[0].cover,
    "https://app.procomic.im/series-cards/956/cover.avif",
  );
  const browse = await mangaResource("procomic", "search", { q: "" });
  assert.equal(browse.items[0].sourceId, "the-good-student-956");
  const details = await mangaResource("procomic", "details", {
    id: "the-good-student-956",
  });
  assert.equal(details.media.title, "The Good Student");
  assert.equal(details.media.creator, "Auteur, Artiste");
  assert.equal(details.media.description, "Résumé ProComic.");
  const chapters = await mangaResource("procomic", "chapters", {
    id: "the-good-student-956",
  });
  assert.equal(chapters.chapters.length, 1);
  assert.equal(chapters.chapters[0].id, "chapter/the-good-student-1-270306");
  const pages = await mangaResource("procomic", "pages", {
    id: chapters.chapters[0].id,
  });
  assert.deepEqual(
    pages.pages.map((page) => page.url),
    [
      "https://app.procomic.net/chapters/956/270306/p1/one-desktop.avif",
      "https://app.procomic.net/chapters/956/270306/p2/two-desktop.avif",
    ],
  );
  assert.equal(
    mangaImageUrl("https://app.procomic.net/chapters/956/270306/p1/one-desktop.avif"),
    "https://app.procomic.net/chapters/956/270306/p1/one-desktop.avif",
  );
});

test("Manga Time uses tRPC for search, details, chapters and pages", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const value = String(url);
    if (value.includes("search.unified"))
      return json([
        {
          result: {
            data: {
              json: {
                works: {
                  items: [
                    {
                      id: "s1",
                      slug: "one-punch-man",
                      kind: "manga",
                      type: "manga",
                      title: "One Punch Man",
                      nameAr: "ون بنش مان",
                      coverUrl: "/uploads/series/s1.webp",
                      genres: ["أكشن"],
                      routePath: "/manga/one-punch-man",
                      authors: [{ name: "ONE" }],
                    },
                    { id: "n1", slug: "novel-one", kind: "novel", title: "Novel" },
                  ],
                },
              },
            },
          },
        },
      ]);
    if (value.includes("content.getPopular"))
      return json([
        {
          result: {
            data: {
              json: {
                series: [
                  {
                    id: "s1",
                    slug: "one-punch-man",
                    title: "One Punch Man",
                    nameAr: "ون بنش مان",
                    coverUrl: "/uploads/series/s1.webp",
                    type: "manga",
                    genres: ["أكشن"],
                  },
                ],
              },
            },
          },
        },
      ]);
    if (value.includes("content.getSeriesBySlug"))
      return json([
        {
          result: {
            data: {
              json: {
                id: "s1",
                title: "One Punch Man",
                nameAr: "ون بنش مان",
                slug: "one-punch-man",
                type: "manga",
                description: "وصف مانجا تايم.",
                coverUrl: "/uploads/series/s1.webp",
                genres: ["أكشن"],
                author: "ONE",
                artist: "Murata",
                year: "2025",
              },
            },
          },
        },
      ]);
    if (value.includes("content.getChapters"))
      return json([
        {
          result: {
            data: {
              json: {
                chapters: [
                  {
                    id: "c1",
                    number: 1,
                    title: "1",
                    isPremium: false,
                    isUnlocked: true,
                    isBlocked: false,
                  },
                  {
                    id: "c2",
                    number: 2,
                    title: "2",
                    isPremium: true,
                    isUnlocked: false,
                    isBlocked: false,
                  },
                  {
                    id: "c3",
                    number: 3,
                    title: "3",
                    isPremium: false,
                    isUnlocked: true,
                    isBlocked: false,
                  },
                ],
              },
            },
          },
        },
      ]);
    if (value.includes("content.getChapterPagesWeb"))
      return json([
        {
          result: {
            data: {
              json: {
                isPremium: false,
                isUnlocked: true,
                pages: [
                  "https://mangatime.org/uploads/chapters/c1/001.webp",
                  "https://mangatime.org/uploads/chapters/c1/002.webp",
                ],
              },
            },
          },
        },
      ]);
    return html("<html></html>");
  });
  const search = await mangaResource("mangatime", "search", { q: "one" });
  assert.equal(search.items.length, 1);
  assert.equal(search.items[0].sourceId, "one-punch-man");
  assert.equal(search.items[0].title, "ون بنش مان");
  assert.equal(search.items[0].creator, "ONE");
  assert.equal(
    search.items[0].cover,
    "https://mangatime.org/uploads/series/s1.webp",
  );
  const browse = await mangaResource("mangatime", "search", { q: "" });
  assert.equal(browse.items[0].sourceId, "one-punch-man");
  const details = await mangaResource("mangatime", "details", {
    id: "one-punch-man",
  });
  assert.equal(details.media.creator, "ONE, Murata");
  assert.equal(details.media.year, 2025);
  assert.equal(details.media.description, "وصف مانجا تايم.");
  const chapters = await mangaResource("mangatime", "chapters", {
    id: "one-punch-man",
  });
  assert.deepEqual(
    chapters.chapters.map((chapter) => chapter.id),
    ["one-punch-man/1", "one-punch-man/3"],
  );
  const pages = await mangaResource("mangatime", "pages", {
    id: "one-punch-man/1",
  });
  assert.deepEqual(
    pages.pages.map((page) => page.url),
    [
      "https://mangatime.org/uploads/chapters/c1/001.webp",
      "https://mangatime.org/uploads/chapters/c1/002.webp",
    ],
  );
  assert.equal(
    mangaImageUrl("https://mangatime.org/uploads/chapters/c1/001.webp"),
    "https://mangatime.org/uploads/chapters/c1/001.webp",
  );
});

test("Team X parses search and browse cards, details, pages of chapters and CDN pages", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const value = String(url);
    if (value.includes("/search?"))
      return html(
        '<div class="tx-grid">' +
          '<a href="https://fareeqx.com/series/execution-officer" class="tx-card">' +
          '<div class="tx-card-poster"><img src="https://cdn.fareeqx.com/images/manga/cover.jpg" alt="Executioner"></div>' +
          '<div class="tx-card-body"><h3 class="tx-card-title">Executioner</h3><span class="tx-type">مانهوا كورية</span></div></a>' +
          '<a href="https://fareeqx.com/series/one-hundred-million-inspirations" class="tx-card">' +
          '<div class="tx-card-poster"><img src="https://cdn.fareeqx.com/images/manga/cover2.webp" alt="One Hundred Million Inspirations"></div>' +
          '<div class="tx-card-body"><h3 class="tx-card-title">One Hundred Million Inspirations</h3><span class="tx-type">مانها صيني</span></div></a></div>',
      );
    if (value.endsWith("/series?page=1"))
      return html(
        '<div class="bsx"><a href="https://fareeqx.com/series/execution-officer" title="Executioner">' +
          '<div class="limit"><span class="type">مانهوا كورية</span><img src="https://cdn.fareeqx.com/images/manga/cover.jpg"></div>' +
          '<div class="bigor"><div class="tt">Executioner</div></div></a></div>',
      );
    if (value.includes("/series/execution-officer?page="))
      return html(
        '<a href="https://fareeqx.com/series/execution-officer/2">الفصل 2</a>' +
          '<a href="https://fareeqx.com/series/execution-officer/1">الفصل 1</a>',
      );
    if (value.endsWith("/series/execution-officer/1"))
      return html(
        '<img src="https://cdn.fareeqx.com/uploads/manga_x/1/001.webp">' +
          '<img src="https://i.ibb.co/x/watermark.png">' +
          '<img data-src="https://cdn.fareeqx.com/uploads/manga_x/1/002.webp">',
      );
    if (value.endsWith("/series/execution-officer"))
      return html(
        "<html><body><h1>Executioner</h1>" +
          '<meta property="og:image" content="https://cdn.fareeqx.com/images/manga/cover.jpg">' +
          '<meta name="description" content="مانجا Executioner مترجمةExecutioner الأشرار">' +
          '<div>النوع: مانهوا كورية</div>' +
          '<a href="https://fareeqx.com/series/execution-officer/2">الفصل 2</a>' +
          '<a href="https://fareeqx.com/series/execution-officer/1">الفصل 1</a></body></html>',
      );
    return html("<html></html>");
  });
  const search = await mangaResource("teamx", "search", { q: "one" });
  assert.equal(search.items.length, 2);
  assert.equal(search.items[0].sourceId, "series/execution-officer");
  assert.equal(search.items[0].format, "manhwa");
  assert.equal(search.items[1].format, "manhua");
  const browse = await mangaResource("teamx", "search", { q: "" });
  assert.equal(browse.items[0].sourceId, "series/execution-officer");
  const details = await mangaResource("teamx", "details", {
    id: "series/execution-officer",
  });
  assert.equal(details.media.title, "Executioner");
  assert.equal(details.media.format, "manhwa");
  assert.match(details.media.description, /الأشرار/);
  const chapters = await mangaResource("teamx", "chapters", {
    id: "series/execution-officer",
  });
  assert.deepEqual(
    chapters.chapters.map((chapter) => chapter.id),
    ["series/execution-officer/1", "series/execution-officer/2"],
  );
  const pages = await mangaResource("teamx", "pages", {
    id: "series/execution-officer/1",
  });
  assert.deepEqual(
    pages.pages.map((page) => page.url),
    [
      "https://cdn.fareeqx.com/uploads/manga_x/1/001.webp",
      "https://cdn.fareeqx.com/uploads/manga_x/1/002.webp",
    ],
  );
  assert.equal(
    mangaImageUrl("https://cdn.fareeqx.com/uploads/manga_x/1/001.webp"),
    "https://cdn.fareeqx.com/uploads/manga_x/1/001.webp",
  );
  assert.throws(() => mangaImageUrl("https://i.ibb.co/x/watermark.png"));
});
