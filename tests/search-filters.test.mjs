import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canonicalLanguage,
  genreGroupsForKind,
  genreMatches,
  genresForKind,
  kindsForGenre,
  languageMatches,
  languages,
  marcForLanguage,
} from "../shared/search-catalog.ts";
import { search } from "../server/providers.mjs";
import { mangaResource } from "../server/manga.mjs";

test("search genres are type-specific, grouped and more exhaustive", () => {
  const manga = genresForKind("manga");
  const book = genresForKind("book");
  const paper = genresForKind("paper");
  const screen = genresForKind("movie");
  assert.ok(manga.includes("Seinen"));
  assert.ok(manga.includes("Shounen"));
  assert.ok(manga.includes("Manhwa"));
  assert.ok(!book.includes("Seinen"));
  assert.ok(!paper.includes("Manhwa"));
  assert.ok(book.includes("Magical Realism"));
  assert.ok(paper.includes("Machine Learning"));
  assert.ok(screen.includes("Film-Noir"));
  assert.ok(genreGroupsForKind("manga").some((group) => group.label === "Demographics"));
  assert.ok(genreGroupsForKind("manga").some((group) => group.label === "Format"));
  assert.strictEqual(genreGroupsForKind("manga").length, 4);
});

test("genre and language matching understand provider aliases", () => {
  assert.equal(genreMatches(["Science Fiction"], "Sci-Fi"), true);
  assert.equal(genreMatches(["Dark Fantasy"], "Fantasy"), true);
  assert.equal(genreMatches(["Boys' Love"], "Yaoi"), true);
  assert.equal(genreMatches(["Romance"], "Seinen"), false);
  assert.deepEqual(kindsForGenre("Seinen").sort(), ["anime", "manga"]);
  assert.equal(genreMatches(["Seinen"], "Seinen"), true);
  assert.ok(languages().length >= 60);
  assert.equal(canonicalLanguage("fre"), "fr");
  assert.equal(marcForLanguage("fr"), "fre");
  assert.equal(languageMatches(["jpn"], "ja"), true);
  assert.equal(languageMatches(["eng"], "en"), true);
  assert.equal(languageMatches(["ja"], "en"), false);
});

test("filtered Kitsu searches send the category and platform sort, then map rating/categories", async () => {
  const original = globalThis.fetch;
  let seen = "";
  globalThis.fetch = async (url) => {
    seen = String(url);
    return new Response(
      JSON.stringify({
        data: [
          {
            id: "10",
            type: "manga",
            attributes: {
              canonicalTitle: "Berserk",
              startDate: "1989-08-25",
              averageRating: "94",
              userCount: 50000,
              chapterCount: 376,
            },
            relationships: {
              mappings: {
                data: [{ id: "m1", type: "mappings" }],
              },
              categories: {
                data: [
                  { id: "c1", type: "categories" },
                  { id: "c2", type: "categories" },
                ],
              },
            },
          },
        ],
        included: [
          {
            id: "m1",
            type: "mappings",
            attributes: {
              externalSite: "myanimelist/manga",
              externalId: "2",
            },
          },
          {
            id: "c1",
            type: "categories",
            attributes: { title: "Action" },
          },
          {
            id: "c2",
            type: "categories",
            attributes: { title: "Seinen" },
          },
        ],
      }),
      { headers: { "Content-Type": "application/vnd.api+json" } },
    );
  };
  try {
    const items = await search("manga", "", 0, {
      genre: "Seinen",
      sort: "score",
    });
    const url = new URL(seen);
    assert.equal(url.searchParams.get("filter[categories]"), "seinen");
    assert.equal(url.searchParams.get("sort"), "-averageRating");
    assert.match(url.searchParams.get("include"), /categories/);
    assert.equal(items.length, 1);
    assert.equal(items[0].id, "mal:manga:2");
    assert.equal(items[0].score, "9.4");
    assert.equal(items[0].popularity, 50000);
    assert.ok(items[0].tags.includes("Seinen"));
  } finally {
    globalThis.fetch = original;
  }
});

test("MangaDex single-filter search supports demographic, translation language and rating order", async () => {
  const original = globalThis.fetch;
  let seen = "";
  globalThis.fetch = async (url) => {
    seen = String(url);
    return new Response(
      JSON.stringify({
        result: "ok",
        data: [
          {
            id: "11111111-1111-1111-1111-111111111111",
            attributes: {
              title: { en: "Vinland Saga" },
              description: { en: "A revenge story." },
              availableTranslatedLanguages: ["en", "fr"],
              publicationDemographic: "seinen",
              originalLanguage: "ja",
              year: 2005,
              tags: [
                {
                  attributes: {
                    name: { en: "Action" },
                  },
                },
              ],
            },
            relationships: [],
          },
        ],
        limit: 24,
        total: 1,
      }),
      { headers: { "Content-Type": "application/json" } },
    );
  };
  try {
    const result = await mangaResource("mangadex", "search", {
      q: "",
      genre: "Seinen",
      lang: "fr",
      sort: "score",
    });
    const url = new URL(seen);
    assert.equal(url.searchParams.get("publicationDemographic[]"), "seinen");
    assert.equal(url.searchParams.get("availableTranslatedLanguage[]"), "fr");
    assert.equal(url.searchParams.get("order[rating]"), "desc");
    assert.equal(url.searchParams.get("title"), null);
    assert.equal(result.items.length, 1);
    assert.ok(result.items[0].tags.includes("Seinen"));
    assert.ok(result.items[0].languages.includes("fr"));
    assert.equal(result.items[0].format, "manga");
  } finally {
    globalThis.fetch = original;
  }
});

test("Open Library filter-only searches query subject and language, and expose reader rating", async () => {
  const original = globalThis.fetch;
  let seen = "";
  globalThis.fetch = async (url) => {
    seen = String(url);
    return new Response(
      JSON.stringify({
        docs: [
          {
            key: "/works/OL1W",
            title: "The Hobbit",
            author_name: ["J. R. R. Tolkien"],
            first_publish_year: 1937,
            cover_i: 1,
            isbn: ["9780261102217"],
            language: ["eng", "fre"],
            subject: ["Fantasy fiction"],
            ratings_average: 4.6,
            ratings_count: 120,
            edition_count: 300,
          },
        ],
      }),
    );
  };
  try {
    const items = await search("book", "", 0, {
      genre: "Fantasy",
      lang: "en",
      sort: "score",
    });
    const url = new URL(seen);
    assert.equal(
      url.searchParams.get("q"),
      'subject:"fantasy" AND language:eng',
    );
    assert.equal(url.searchParams.get("sort"), "editions");
    assert.equal(url.searchParams.get("limit"), "40");
    assert.equal(items.length, 1);
    assert.equal(items[0].score, "4.6");
    assert.equal(items[0].popularity, 300);
    assert.ok(items[0].languages.includes("en"));
    assert.ok(items[0].languages.includes("fr"));
    assert.ok(items[0].tags.includes("Fantasy"));
  } finally {
    globalThis.fetch = original;
  }
});
