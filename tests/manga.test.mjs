import { test } from "node:test";
import assert from "node:assert/strict";
import { mangaResource, mangaImageUrl } from "../server/manga.mjs";
test("MangaFreak search prefers title links and includes each author result", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(`
    <div class="manga_search_item">
      <a href="/Manga/Yotsubato"><img src="https://images.mangafreak.me/manga_images/yotsubato.jpg"></a>
      <h3><a href="/Manga/Yotsubato">Yotsubato!</a></h3>
    </div>
    <div class="mangaka_search_item">
      <div class="mangaka_manga_item"><img src="/covers/first.jpg"><h5><a href="/Manga/First_Work">First work</a></h5></div>
      <div class="mangaka_manga_item"><img src="/covers/second.jpg"><h5><a href="/Manga/Second_Work">Second work</a></h5></div>
    </div>
    <div class="ranking_item"><a href="/Manga/Ranked"><img src="/covers/ranked.jpg"></a><h5><a href="/Manga/Ranked">Ranked work</a></h5></div>
  `);
  try {
    const result = await mangaResource("mangafreak", "search", {
      q: "Yotsuba",
    });
    assert.deepEqual(
      result.items.map((m) => [m.sourceId, m.title]),
      [
        ["Yotsubato", "Yotsubato!"],
        ["First_Work", "First work"],
        ["Second_Work", "Second work"],
        ["Ranked", "Ranked work"],
      ],
    );
    assert.equal(
      result.items[0].cover,
      "https://images.mangafreak.me/manga_images/yotsubato.jpg",
    );
  } finally {
    globalThis.fetch = original;
  }
});
test("MangaFreak keeps genuine zero-chapter content empty", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      '<div class="manga_series_list"><table><thead><th>Title</th></thead></table></div>',
    );
  try {
    assert.deepEqual(
      await mangaResource("mangafreak", "chapters", { id: "Unpublished" }),
      { chapters: [], next: null },
    );
  } finally {
    globalThis.fetch = original;
  }
});
test("MangaFreak accepts fractional chapters without allowing malformed paths", async () => {
  const original = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url) => {
    requests.push(url);
    return new Response(
      '<img id="gohere" src="https://images.mangafreak.me/mangas/garden/garden_1_5_1.jpg">',
    );
  };
  try {
    const result = await mangaResource("mangafreak", "pages", {
      id: "Read1_Garden_1.5",
    });
    assert.equal(result.pages.length, 1);
    assert.equal(requests[0], "https://ww3.mangafreak.me/Read1_Garden_1.5");
    for (const id of [
      "Read1_Garden_1..5",
      "Read1_Garden_1.5/../admin",
      "Read1_Garden_1.5?secret=1",
      "Read1_Garden_1.5#fragment",
      "Read1_" + "a".repeat(180) + "_1.5",
    ])
      await assert.rejects(() => mangaResource("mangafreak", "pages", { id }));
    assert.equal(
      requests.length,
      1,
      "Malformed identities must not reach the source",
    );
  } finally {
    globalThis.fetch = original;
  }
});
test("manga adapters reject unknown sources, path injection and arbitrary image hosts", async () => {
  await assert.rejects(() => mangaResource("unknown", "pages", { id: "x" }));
  for (const source of ["mangadex", "mangapill", "weebcentral"])
    for (const id of [
      "../admin",
      "https://evil.example",
      "x?secret=1",
      "%2e%2e",
    ])
      await assert.rejects(() => mangaResource(source, "pages", { id }));
  for (const url of [
    "https://evil.example/a.jpg",
    "https://cdn.readdetectiveconan.com/admin",
    "https://uploads.mangadex.org/api",
    "https://official.lowee.us.other.example/manga/a.png",
    "https://tx.tvzkf.org.evil.example/r/p/a/b.png",
    "http://uploads.mangadex.org/data/a.jpg",
  ])
    assert.throws(() => mangaImageUrl(url));
  for (const url of [
    "https://official.lowee.us/manga/test/001.png",
    "https://scans-hot.planeptune.us/manga/test/001.png",
    "https://scans.planeptune.us/manga/test/001.png",
    "https://tx.tvzkf.org/r/p/a/b/page.webp",
  ])
    assert.equal(mangaImageUrl(url), url);
});
test("MangaFreak skips empty ranking rows, reads lazy posters and never treats a missing poster as the site root", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(`
    <div class="ranking_item"><img src="/placeholder.gif" data-src="//images.mangafreak.me/manga_images/one_piece.jpg"><div class="ranking_item_info"><a href="/Manga/One_Piece"><h3 class="title">One Piece</h3></a><div>Sensei Name - Oda, Eiichiro</div></div></div>
    <div class="ranking_item"><a href="/Manga/"></a></div>
    <div class="ranking_item"><a href="/Manga/Empty">Empty</a></div>
  `),
  );
  const { items } = await mangaResource("mangafreak", "search");
  assert.equal(items.length, 2);
  assert.equal(items[0].creator, "Oda, Eiichiro");
  assert.equal(
    items[0].cover,
    "https://images.mangafreak.me/manga_images/one_piece.jpg",
  );
  assert.equal(items[1].cover, "");
});
test("MangaKatana accepts versioned chapter ids and upgrades legacy http page urls", async () => {
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    return new Response(`
      <script>
        obj.attr('data-src', thzq[i]);
        var thzq=['http://i1.mangakatana.com/token/test/1.jpg','https://i1.mangakatana.com/token/test/2.jpg'];
      </script>
    `);
  };
  try {
    const result = await mangaResource("mangakatana", "pages", {
      id: "one.4457/v1c1.1",
    });
    assert.equal(seen[0], "https://mangakatana.com/manga/one.4457/v1c1.1");
    assert.deepEqual(
      result.pages.map((page) => page.url),
      [
        "https://i1.mangakatana.com/token/test/1.jpg",
        "https://i1.mangakatana.com/token/test/2.jpg",
      ],
    );
    await assert.rejects(
      () => mangaResource("mangakatana", "pages", { id: "one.4457/../admin" }),
    );
  } finally {
    globalThis.fetch = original;
  }
});
test("MangaFreak page ids accept lettered chapter suffixes", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      '<img id="gohere" src="https://images.mangafreak.me/mangas/garden/garden_1a_1.jpg">',
    );
  try {
    const result = await mangaResource("mangafreak", "pages", {
      id: "Read1_Garden_1a",
    });
    assert.equal(result.pages.length, 1);
    assert.equal(
      result.pages[0].url,
      "https://images.mangafreak.me/mangas/garden/garden_1a_1.jpg",
    );
  } finally {
    globalThis.fetch = original;
  }
});
