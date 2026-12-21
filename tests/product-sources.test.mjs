import { test } from "node:test";
import assert from "node:assert/strict";
import { mangaResource, mangaImage } from "../server/manga.mjs";
import { publicCatalog, bookFile } from "../server/catalogs.mjs";
import { openDatabase } from "../server/local/sqlite.mjs";
import {
  postComment,
  readDiscussion,
  changeComment,
  discussionTarget,
} from "../server/discussions.mjs";
import {
  chapterScope,
  episodeScope,
  discussionWork,
  exactEdition,
} from "../shared/media-identity.ts";

test("semantic part identity shares translations without merging chapter fractions or seasons", () => {
  assert.equal(chapterScope("001.50"), "chapter:1.5");
  assert.equal(chapterScope("9007199254740993"), "chapter:9007199254740993");
  assert.notEqual(chapterScope("1.000000000000000001"), chapterScope("1"));
  assert.notEqual(chapterScope("1"), chapterScope("1.5"));
  assert.notEqual(episodeScope(1, 2), episodeScope(2, 2));
  assert.equal(chapterScope("special"), "");
  assert.equal(
    exactEdition(
      { title: "Solo Leveling" },
      { title: "Unrelated popular manga" },
    ),
    false,
  );
  assert.equal(
    exactEdition(
      { title: "Yotsubato!" },
      { title: "よつばと", alternateTitles: ["Yotsubato"] },
    ),
    true,
  );
  const m = { kind: "manga", title: "Solo Leveling", id: "asura:one" };
  assert.equal(discussionWork(m), discussionWork({ ...m, id: "mangak:other" }));
  assert.notEqual(
    discussionWork({ kind: "book", title: "A Story", creator: "A", id: "one" }),
    discussionWork({ kind: "book", title: "A Story", creator: "B", id: "two" }),
  );
});
test("comments have atomic room creation, source-independent pagination, escaping and moderation locks", async () => {
  const db = openDatabase(":memory:", "drizzle");
  try {
    const target = {
      work: "title:manga:sololeveling",
      scope: "chapter:1.5",
      title: "Solo Leveling",
      body: "<img src=x onerror=alert(1)>",
      spoiler: true,
    };
    const user = { id: "reader", name: "Reader" };
    const results = await Promise.all([
      postComment(target, db, user),
      postComment(target, db, { id: "other", name: "Another reader" }),
    ]);
    assert.deepEqual(
      results.map((r) => r.status),
      [201, 201],
    );
    assert.equal(
      db.raw
        .prepare("SELECT COUNT(*) AS n FROM threads WHERE channel='comments'")
        .get().n,
      1,
    );
    for (let i = 0; i < 34; i++)
      await postComment({ ...target, body: "Comment " + i }, db, user);
    const url = new URL(
      "http://localhost/api/discussions?" + new URLSearchParams(target),
    );
    const first = await (await readDiscussion(url, db)).json();
    assert.equal(first.comments.length, 30);
    assert.ok(first.next);
    url.searchParams.set("cursor", first.next);
    const second = await (await readDiscussion(url, db)).json();
    assert.equal(
      new Set([...first.comments, ...second.comments].map((c) => c.id)).size,
      36,
    );
    db.raw
      .prepare("UPDATE threads SET locked=1 WHERE id=?")
      .run(first.thread.id);
    assert.equal((await postComment(target, db, user)).status, 403);
    assert.equal(
      db.raw.prepare("SELECT COUNT(*) AS n FROM replies").get().n,
      36,
    );
    assert.throws(() =>
      discussionTarget({ ...target, scope: "chapter:../../x" }),
    );
    assert.throws(() => discussionTarget({ ...target, work: "a".repeat(301) }));
  } finally {
    db.close();
  }
});
test("MangaK derives chapter numbers from names rather than internal sort order", async () => {
  const old = globalThis.fetch;
  globalThis.fetch = async (url) =>
    url.includes("/chapters")
      ? new Response(
          JSON.stringify({
            data: {
              chapters: [
                {
                  name: "Chapter 2",
                  number: 4,
                  url: "/solo-leveling/chapter-2",
                },
                {
                  name: "Chapter 1",
                  number: 3,
                  url: "/solo-leveling/chapter-1",
                },
              ],
            },
          }),
        )
      : new Response(
          '<script id="__NEXT_DATA__">' +
            JSON.stringify({
              props: { pageProps: { initialManga: { id: "VYPXzEYz" } } },
            }) +
            "</script>",
        );
  try {
    assert.deepEqual(
      (
        await mangaResource("mangak", "chapters", { id: "solo-leveling" })
      ).chapters.map((c) => c.number),
      ["1", "2"],
    );
  } finally {
    globalThis.fetch = old;
  }
});
test("Asura excludes locked releases and rejects tiled pages instead of displaying scrambled content", async () => {
  const old = globalThis.fetch;
  const props = {
    chapters: [1, 2, 3].map((n) => ({
      number: n,
      is_locked: n === 2,
      early_access_until: n === 3 ? "2999-01-01T00:00:00Z" : null,
    })),
    pages: [
      {
        url: "https://cdn.asurascans.com/asura-images/chapters/a.webp",
        tiles: [1, 0],
      },
    ],
  };
  const encode = (v) =>
    Array.isArray(v)
      ? [1, v.map(encode)]
      : v && typeof v === "object"
        ? [
            0,
            Object.fromEntries(
              Object.entries(v).map(([k, v]) => [k, encode(v)]),
            ),
          ]
        : [0, v];
  globalThis.fetch = async () =>
    new Response(
      '<astro-island props="' +
        JSON.stringify(
          Object.fromEntries(
            Object.entries(props).map(([k, v]) => [k, encode(v)]),
          ),
        ).replaceAll('"', "&quot;") +
        '"></astro-island>',
    );
  try {
    assert.equal(
      (await mangaResource("asura", "chapters", { id: "garden-123" })).chapters
        .length,
      1,
    );
    await assert.rejects(
      () => mangaResource("asura", "pages", { id: "garden-123/1" }),
      /tiled/,
    );
  } finally {
    globalThis.fetch = old;
  }
});
test("new sources reject path injection before contacting any upstream", async () => {
  const old = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw Error("unexpected");
  };
  try {
    for (const source of ["asura", "mangak", "mangakatana"])
      for (const id of [
        "../admin",
        "https://evil.example",
        "garden/1?secret=x",
        "%2e%2e",
      ])
        await assert.rejects(() => mangaResource(source, "pages", { id }));
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = old;
  }
});
test("image proxy normalizes real JPEG signatures but rejects HTML and spoofed raster types", async () => {
  const old = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(new Uint8Array([255, 216, 255, 0, 1]), {
      headers: { "Content-Type": "application/octet-stream" },
    });
  try {
    assert.equal(
      (
        await mangaImage("https://i1.mangakatana.com/token/test.jpg")
      ).headers.get("content-type"),
      "image/jpeg",
    );
    globalThis.fetch = async () =>
      new Response("<html>challenge</html>", {
        headers: { "Content-Type": "image/jpeg" },
      });
    await assert.rejects(
      () => mangaImage("https://i1.mangakatana.com/token/test.jpg"),
      /non-image/,
    );
  } finally {
    globalThis.fetch = old;
  }
});
test("public EPUB acquisitions validate signature, reject restricted archive editions and off-host redirects", async () => {
  const old = globalThis.fetch;
  try {
    globalThis.fetch = async (url) =>
      url.includes("/metadata/")
        ? new Response(
            JSON.stringify({
              metadata: { "access-restricted-item": "true" },
              files: [{ name: "book.epub" }],
            }),
          )
        : new Response("unexpected");
    await assert.rejects(() => bookFile("archive", "book"), /lending/);
    globalThis.fetch = async (url) =>
      url.includes("/metadata/")
        ? new Response(JSON.stringify({ files: [{ name: "book.epub" }] }))
        : new Response("", {
            status: 302,
            headers: { location: "https://evil.example/secret" },
          });
    await assert.rejects(
      () => bookFile("archive", "book"),
      /unrecognized host/,
    );
    globalThis.fetch = async (url) =>
      url.includes("/metadata/")
        ? new Response(JSON.stringify({ files: [{ name: "book.epub" }] }))
        : new Response("<html>not an EPUB</html>");
    await assert.rejects(
      () => bookFile("archive", "book"),
      /instead of an EPUB/,
    );
    globalThis.fetch = async (url) =>
      url.includes("/metadata/")
        ? new Response(JSON.stringify({ files: [{ name: "book.epub" }] }))
        : new Response(new Uint8Array([80, 75, 3, 4, 1]));
    assert.equal(
      (await (await bookFile("archive", "book")).arrayBuffer()).byteLength,
      5,
    );
  } finally {
    globalThis.fetch = old;
  }
});
test("Standard Ebooks cards preserve titles and authors and skip navigation links", async () => {
  const old = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      `<a href="/ebooks/random/nav">Navigation</a><ol class="ebooks-list"><li about="/ebooks/lewis-carroll/alices-adventures"><img property="schema:image" src="/cover.jpg" width="224" height="335"><p><a href="/ebooks/lewis-carroll/alices-adventures"><span property="schema:name">Alice’s Adventures</span></a></p><p class="author">Lewis Carroll</p></li></ol>`,
    );
  try {
    const items = await publicCatalog(
      "standardebooks",
      "alice",
      "https://mochi.example",
    );
    assert.equal(items.length, 1);
    assert.equal(items[0].title, "Alice’s Adventures");
    assert.equal(items[0].creator, "Lewis Carroll");
    assert.equal(items[0].coverWidth, 224);
    assert.equal(items[0].coverHeight, 335);
  } finally {
    globalThis.fetch = old;
  }
});

test("Kitsu cards carry real poster dimensions when the API exposes them", async () => {
  const old = globalThis.fetch;
  const { searchKitsu } = await import("../server/providers.mjs");
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        data: [
          {
            id: "1",
            type: "anime",
            attributes: {
              canonicalTitle: "Cowboy Bebop",
              titles: { en: "Cowboy Bebop" },
              synopsis: "Bounty hunters in space.",
              startDate: "1998-04-03",
              averageRating: "82",
              episodeCount: 26,
              posterImage: {
                large: "https://media.kitsu.app/anime/poster_images/1/large.jpg",
                original:
                  "https://media.kitsu.app/anime/poster_images/1/original.jpg",
                meta: {
                  dimensions: {
                    large: { width: 550, height: 780 },
                    medium: { width: 390, height: 554 },
                  },
                },
              },
            },
          },
        ],
      }),
      { headers: { "Content-Type": "application/vnd.api+json" } },
    );
  try {
    const items = await searchKitsu("anime", "bebop");
    assert.equal(items.length, 1);
    assert.equal(
      items[0].cover,
      "https://media.kitsu.app/anime/poster_images/1/large.jpg",
    );
    assert.equal(items[0].coverWidth, 550);
    assert.equal(items[0].coverHeight, 780);
  } finally {
    globalThis.fetch = old;
  }
});

test("comment retries are idempotent and semantic scopes normalize at the API boundary", async () => {
  const db = openDatabase(":memory:", "drizzle");
  try {
    const requestId = crypto.randomUUID(),
      p = {
        work: "manga:canonical",
        scope: "chapter:001.50",
        title: "Story",
        body: "One intentional comment.",
        requestId,
      },
      user = { id: "reader", name: "Reader" };
    const responses = await Promise.all([
      postComment(p, db, user),
      postComment(p, db, user),
    ]);
    assert.deepEqual(
      responses.map((r) => r.status),
      [201, 201],
    );
    assert.equal(
      db.raw.prepare("SELECT COUNT(*) AS n FROM replies").get().n,
      1,
    );
    assert.equal(
      db.raw.prepare("SELECT scope FROM threads").get().scope,
      "chapter:1.5",
    );
    assert.equal(
      (await postComment(p, db, { id: "attacker", name: "Attacker" })).status,
      409,
    );
    assert.equal(
      (await postComment({ ...p, spoiler: true }, db, user)).status,
      409,
    );
    const rooms = db.raw.prepare("SELECT COUNT(*) AS n FROM threads").get().n;
    await assert.rejects(
      postComment({ ...p, work: "new-room", requestId: "bad" }, db, user),
    );
    assert.equal(
      db.raw.prepare("SELECT COUNT(*) AS n FROM threads").get().n,
      rooms,
    );
  } finally {
    db.close();
  }
});
test("MangaK images use their own source referrer", async () => {
  const old = globalThis.fetch;
  let referer;
  globalThis.fetch = async (_url, opts) => {
    referer = opts.headers.Referer;
    return new Response(
      new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]),
    );
  };
  try {
    await mangaImage("https://rx.qvzri.org/r/p/a/b/page.webp");
    assert.equal(referer, "https://mangak.io/");
    await mangaImage("https://tx.tvzkf.org/r/p/a/b/page.webp");
    assert.equal(referer, "https://mangak.io/");
  } finally {
    globalThis.fetch = old;
  }
});
test("MangaK follows same-origin title redirects and reads canonical article pages", async () => {
  const old = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, options) => {
    seen.push({
      url: String(url),
      redirect: options?.redirect,
      userAgent: options?.headers?.["User-Agent"],
    });
    if (String(url) === "https://mangak.io/legacy-one")
      return new Response(null, {
        status: 301,
        headers: { location: "/titles/r8GJlZ2P-one" },
      });
    if (String(url).endsWith("/chapters"))
      return new Response(JSON.stringify({ data: { chapters: [] } }));
    return new Response(
      '<script id="__NEXT_DATA__">' +
        JSON.stringify({
          props: {
            pageProps: {
              initialManga: {
                id: "r8GJlZ2P",
                name: "One",
                cover: "",
                authors: [],
                genres: [],
                summary: "",
              },
              initialChapter: {
                pages: [
                  {
                    url: "https://rx.qvzrc.org/r/p/a/b/1.webp",
                    width: 1200,
                    height: 929,
                  },
                ],
                images: ["https://rx.qvzra.org/r/p/a/b/0.webp"],
              },
            },
          },
        }) +
        "</script>",
    );
  };
  try {
    const details = await mangaResource("mangak", "details", {
      id: "legacy-one",
    });
    assert.equal(details.media.title, "One");
    assert.equal(seen[0].redirect, "manual");
    assert.equal(seen[1].url, "https://mangak.io/titles/r8GJlZ2P-one");
    const pages = await mangaResource("mangak", "pages", {
      id: "titles/r8GJlZ2P-one/9Yrdo9V2-vol-11-chapter-71",
    });
    assert.equal(pages.pages.length, 1);
    assert.equal(pages.pages[0].url, "https://rx.qvzrc.org/r/p/a/b/1.webp");
    assert.equal(pages.pages[0].width, 1200);
    assert.equal(pages.pages[0].height, 929);
  } finally {
    globalThis.fetch = old;
  }
});
test("MangaDex requests use an API-compatible user agent", async () => {
  const old = globalThis.fetch;
  let agent;
  globalThis.fetch = async (_url, options) => {
    agent = options.headers["User-Agent"];
    return new Response(JSON.stringify({ data: [], limit: 24, total: 0 }));
  };
  try {
    await mangaResource("mangadex", "search", { q: "one" });
    assert.equal(agent, "Mochi/2.0");
  } finally {
    globalThis.fetch = old;
  }
});

test("MangaKatana genres come from the title, never the site's global menu", async () => {
  const old = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      '<ul class="genres"><a>Manhwa</a><a>Webtoon</a></ul><h1 class="heading">Yotsubato!</h1><div class="genres"><a>Comedy</a><a>Slice of Life</a></div>',
    );
  try {
    const { media } = await mangaResource("mangakatana", "details", {
      id: "yotsubato.2098",
    });
    assert.deepEqual(media.tags, ["Comedy", "Slice of Life"]);
    assert.equal(media.format, undefined);
  } finally {
    globalThis.fetch = old;
  }
});

test("Cinemeta browsing uses its fixed catalog host without forwarding query credentials", async () => {
  const { search, resource } = await import("../server/providers.mjs");
  const old = globalThis.fetch,
    seen = [];
  globalThis.fetch = async (url) => {
    seen.push(url);
    return new Response(JSON.stringify({ metas: [] }));
  };
  try {
    await search("series", "");
    await resource({
      endpoint: "https://v3-cinemeta.strem.io/manifest.json",
      resource: "catalog",
      type: "series",
      id: "top",
    });
    assert.deepEqual(seen, [
      "https://cinemeta-catalogs.strem.io/top/catalog/series/top.json",
      "https://cinemeta-catalogs.strem.io/top/catalog/series/top.json",
    ]);
    await resource({
      endpoint: "https://v3-cinemeta.strem.io/manifest.json?key=config",
      resource: "catalog",
      type: "series",
      id: "top",
    });
    assert.equal(new URL(seen.at(-1)).hostname, "v3-cinemeta.strem.io");
    await search("series", "one");
    assert.equal(new URL(seen.at(-1)).hostname, "v3-cinemeta.strem.io");
  } finally {
    globalThis.fetch = old;
  }
});
test("comment edits and deletes stay author-only inside open discussion rooms", async () => {
  const db = openDatabase(":memory:", "drizzle");
  try {
    const author = { id: "reader", name: "Reader" };
    const other = { id: "other", name: "Other" };
    const room = {
      work: "manga:room-one",
      scope: "chapter:1",
      title: "Room",
      body: "First comment.",
    };
    const created = await (await postComment(room, db, author)).json();
    const change = (p, user) => changeComment(p, db, user);
    const edit = (p = {}) => ({
      work: room.work,
      scope: room.scope,
      id: created.id,
      action: "edit",
      body: "Edited by the author.",
      ...p,
    });
    // Another reader, a guest and a different room cannot change the comment.
    assert.equal((await change(edit(), other)).status, 403);
    await assert.rejects(() => change(edit(), null));
    assert.equal((await change(edit({ scope: "chapter:2" }), author)).status, 403);
    assert.equal((await change(edit({ work: "manga:room-two" }), author)).status, 403);
    assert.equal((await change(edit({ id: "unknown" }), author)).status, 403);
    await assert.rejects(
      () => change(edit({ action: "publish" }), author),
      /Invalid comment change/,
    );
    await assert.rejects(() => change(edit({ body: "x" }), author));
    assert.equal(
      db.raw.prepare("SELECT body FROM replies WHERE id=?").get(created.id).body,
      "First comment.",
    );
    // The author can edit an unlocked room, not a locked one.
    assert.equal((await change(edit(), author)).status, 200);
    db.raw
      .prepare("UPDATE threads SET locked=1 WHERE id=?")
      .run(created.threadId);
    assert.equal((await change(edit({ body: "Locked edit." }), author)).status, 403);
    assert.equal((await change(edit({ action: "delete" }), author)).status, 403);
    db.raw
      .prepare("UPDATE threads SET locked=0 WHERE id=?")
      .run(created.threadId);
    const url = new URL(
      "http://localhost/api/discussions?" + new URLSearchParams(room),
    );
    const afterEdit = await (await readDiscussion(url, db, author)).json();
    assert.equal(afterEdit.comments[0].body, "Edited by the author.");
    assert.equal((await change(edit({ action: "delete" }), author)).status, 200);
    const gone = await (await readDiscussion(url, db, author)).json();
    assert.equal(gone.comments.length, 0);
    assert.equal((await change(edit(), author)).status, 403);
  } finally {
    db.close();
  }
});
test("anime metadata search paginates through Jikan and Kitsu", async () => {
  const { search, searchKitsu } = await import("../server/providers.mjs");
  const original = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    if (String(url).includes("api.jikan.moe"))
      return new Response(JSON.stringify({ data: [] }));
    return new Response(JSON.stringify({ data: [], included: [] }));
  };
  try {
    await search("anime", "", 2);
    assert.match(urls.at(-1), /[?&]page=3(?:&|$)/);
    await searchKitsu("anime", "one", 3);
    assert.match(urls.at(-1), /page%5Boffset%5D=60/);
  } finally {
    globalThis.fetch = original;
  }
});
test("the bundled catalogue offers a broad anime shelf with local covers", async () => {
  const { readFile, access } = await import("node:fs/promises");
  const source = await readFile("src/core/catalog.ts", "utf8");
  const anime = [...source.matchAll(/id: "mal:anime:\d+"[\s\S]*?cover: "([^"]+)"/g)];
  assert.ok(anime.length >= 20, "expected at least 20 bundled anime titles");
  for (const match of anime.slice(0, 20))
    await access("public" + match[1]);
});
