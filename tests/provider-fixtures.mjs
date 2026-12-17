import { readFile } from "node:fs/promises";
const json = (d) =>
  new Response(JSON.stringify(d), {
    headers: { "Content-Type": "application/json" },
  });
export async function fixtureOutbound(request) {
  const u = new URL(request.url),
    auth = request.headers.get("authorization") || "",
    key = request.headers.get("zotero-api-key");
  if (
    process.env.MOCHI_QA_OFFLINE === "1" &&
    u.hostname === "gutendex.com" &&
    u.pathname === "/books/" &&
    !u.searchParams.get("search")
  )
    return json({
      results: [
        {
          id: 11,
          title: "Alice in Wonderland",
          copyright: false,
          authors: [{ name: "Carroll, Lewis" }],
          formats: {},
          subjects: ["Public-domain test edition"],
        },
      ],
    });
  if (
    process.env.MOCHI_QA_OFFLINE === "1" &&
    u.hostname === "www.gutenberg.org" &&
    u.pathname === "/cache/epub/11/pg11.txt"
  )
    return new Response(
      "Alice was beginning to get very tired of sitting by her sister on the bank.",
      { headers: { "Content-Type": "text/plain" } },
    );
  if (u.hostname === "addon-fixture.mochi.test") {
    if (u.pathname === "/manifest.json")
      return json({
        schemaVersion: 1,
        id: "org.mochi.qa",
        name: "QA Manga",
        version: "1.0.0",
        resources: ["search", "details", "chapters", "pages"],
        imageHosts: [
          { host: "addon-fixture.mochi.test", pathPrefix: "/images/" },
        ],
      });
    const m = {
      id: "garden",
      title: "A Little Garden",
      creator: "Mochi QA",
      description: "Original test story",
      tags: ["QA"],
    };
    if (u.pathname === "/search") return json({ items: [m], next: null });
    if (u.pathname === "/details") return json({ media: m });
    if (u.pathname === "/chapters")
      return json({
        chapters: [
          {
            id: "one",
            number: "1",
            title: "Hello",
            language: "en",
            group: "Garden",
          },
          {
            id: "two",
            number: "2",
            title: "Tomorrow",
            language: "en",
            group: "Garden",
          },
        ],
        next: null,
      });
    if (u.pathname === "/pages")
      return json({
        pages: [1, 2].map((n, index) => ({
          index,
          url: "https://addon-fixture.mochi.test/images/" + n + ".png",
        })),
      });
    if (u.pathname.startsWith("/images/"))
      return new Response(await readFile("tests/fixtures/page.png"), {
        headers: { "Content-Type": "image/png" },
      });
  }
  if (u.hostname === "opds-fixture.mochi.test") {
    if (u.pathname === "/private" && auth !== "Basic " + btoa("reader:secret"))
      return new Response("Unauthorized", { status: 401 });
    if (u.pathname === "/book.epub")
      return new Response(await readFile("tests/fixtures/little-book.epub"), {
        headers: { "Content-Type": "application/epub+zip" },
      });
    if (u.pathname === "/pdf")
      return new Response(await readFile("tests/fixtures/little.pdf"), {
        headers: { "Content-Type": "application/pdf" },
      });
    if (u.pathname === "/page2")
      return json({
        metadata: { title: "Page two" },
        publications: [
          {
            metadata: { title: "OPDS Garden", author: [{ name: "Mochi" }] },
            links: [
              {
                rel: "http://opds-spec.org/acquisition/open-access",
                type: "application/epub+zip",
                href: "/book.epub",
              },
            ],
          },
        ],
      });
    return new Response(
      '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xml:base="https://opds-fixture.mochi.test/"><title>Garden catalog</title><link rel="next" href="page2"/><entry><title>Garden collection</title><link type="application/opds+json" href="page2"/></entry></feed>',
      { headers: { "Content-Type": "application/atom+xml" } },
    );
  }
  if (
    auth === "Bearer mochi-qa-anilist" &&
    u.hostname === "graphql.anilist.co"
  ) {
    const p = await request.json();
    if (p.query.includes("Viewer"))
      return json({ data: { Viewer: { id: 1, name: "QA reader" } } });
    if (p.query.includes("SaveMediaListEntry"))
      return json({
        data: {
          SaveMediaListEntry: {
            id: 123,
            progress: p.variables.progress,
            status: p.variables.status,
          },
        },
      });
    return json({
      data: {
        MediaListCollection: {
          lists: [
            {
              entries: [
                {
                  id: 1,
                  progress: 3,
                  status: "CURRENT",
                  media: {
                    id: 1,
                    idMal: 1,
                    type: p.variables.type,
                    title: { english: "QA " + p.variables.type },
                    coverImage: { large: "" },
                    genres: [],
                    episodes: 26,
                    chapters: 20,
                  },
                },
              ],
            },
          ],
        },
      },
    });
  }
  if (auth === "Bearer mochi-qa-mal" && u.hostname === "api.myanimelist.net") {
    if (u.pathname === "/v2/users/@me")
      return json({ id: 1, name: "QA reader" });
    if (request.method === "PATCH") {
      const p = new URLSearchParams(await request.text());
      return json(Object.fromEntries(p));
    }
    return json({
      data: [
        {
          node: { id: 1, title: "QA MAL", num_episodes: 26 },
          list_status: { status: "watching", num_episodes_watched: 4 },
        },
      ],
    });
  }
  if (key === "mochi-qa-zotero" && u.hostname === "api.zotero.org")
    return json([
      {
        data: {
          key: "QA123456",
          title: "QA reference",
          DOI: "10.1234/test",
          creators: [],
          tags: [],
        },
      },
    ]);
  return null;
}
