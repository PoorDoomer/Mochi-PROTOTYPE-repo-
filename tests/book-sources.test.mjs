import { test } from "node:test";
import assert from "node:assert/strict";
import { bookFile, publicCatalog } from "../server/catalogs.mjs";
import { search } from "../server/providers.mjs";
import { findEditionsPath, resumePath } from "../src/core/workspace.ts";
import {
  matchBundledBookEdition,
  normalizeIsbn,
} from "../shared/book-editions.ts";

const EPUB_BYTES = new Uint8Array([80, 75, 3, 4, 9]);
const EDITION_ID = "lewis-carroll/alices-adventures";
const EDITION_PAGE = "https://standardebooks.org/ebooks/" + EDITION_ID;
const EPUB_PATH =
  "/ebooks/" + EDITION_ID + "/downloads/alices-adventures.epub";
const EPUB_URL = "https://standardebooks.org" + EPUB_PATH;

function editionHtml() {
  return `<html><body><a href="${EPUB_PATH}">Download EPUB</a></body></html>`;
}
function interstitial(target) {
  return `<html><head><meta http-equiv="refresh" content="0; url=${target}"></head><body>Preparing download…</body></html>`;
}

test("Standard Ebooks follows a same-origin edition redirect and one validated token interstitial", async () => {
  const original = globalThis.fetch;
  const seen = [];
  const tokenUrl = EPUB_URL + "?download-token=secret-token";
  globalThis.fetch = async (url) => {
    const href = String(url);
    seen.push(href);
    if (href === EDITION_PAGE)
      return new Response(null, {
        status: 301,
        headers: { location: "/ebooks/contributor/" + EDITION_ID },
      });
    if (href === "https://standardebooks.org/ebooks/contributor/" + EDITION_ID)
      return new Response(editionHtml(), {
        headers: { "Content-Type": "text/html" },
      });
    if (href === EPUB_URL + "?source=download")
      return new Response(interstitial(tokenUrl), {
        headers: { "Content-Type": "application/xhtml+xml" },
      });
    if (href === tokenUrl)
      return new Response(EPUB_BYTES, {
        headers: { "Content-Type": "application/epub+zip" },
      });
    return new Response("unexpected " + href, { status: 500 });
  };
  try {
    const response = await bookFile("standardebooks", EDITION_ID);
    assert.equal(response.headers.get("content-type"), "application/epub+zip");
    assert.deepEqual(
      [...new Uint8Array(await response.arrayBuffer())],
      [...EPUB_BYTES],
    );
    assert.ok(seen.includes(tokenUrl));
    assert.ok(seen.every((url) => !url.includes("evil.example")));
  } finally {
    globalThis.fetch = original;
  }
});

test("Standard Ebooks rejects token interstitials on another host or path", async () => {
  const original = globalThis.fetch;
  const cases = [
    {
      target: "https://evil.example" + EPUB_PATH + "?download-token=stolen",
      error: /unrecognized host/,
    },
    {
      target: "https://standardebooks.org/ebooks/other/book.epub",
      error: /unexpected address/,
    },
  ];
  try {
    for (const entry of cases) {
      let calls = 0;
      globalThis.fetch = async (url) => {
        calls++;
        const href = String(url);
        if (href === EDITION_PAGE)
          return new Response(editionHtml(), {
            headers: { "Content-Type": "text/html" },
          });
        if (href === EPUB_URL + "?source=download")
          return new Response(interstitial(entry.target), {
            headers: { "Content-Type": "application/xhtml+xml" },
          });
        throw new Error("Must not fetch " + href);
      };
      await assert.rejects(
        () => bookFile("standardebooks", EDITION_ID),
        entry.error,
      );
      assert.equal(calls, 2);
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("Standard Ebooks rejects token loops and HTML on the final hop", async () => {
  const original = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = async (url) => {
      calls++;
      const href = String(url);
      if (href === EDITION_PAGE)
        return new Response(editionHtml(), {
          headers: { "Content-Type": "text/html" },
        });
      const hop = Number(new URL(href).searchParams.get("hop") || 0);
      const next =
        EPUB_URL + "?download-token=hop-" + (hop + 1);
      return new Response(interstitial(next), {
        headers: { "Content-Type": "application/xhtml+xml" },
      });
    };
    await assert.rejects(
      () => bookFile("standardebooks", EDITION_ID),
      /redirects too many times/,
    );
    // Edition page + initial EPUB + two allowed token hops (the third HTML
    // response is rejected without another request).
    assert.equal(calls, 4);

    calls = 0;
    globalThis.fetch = async (url) => {
      calls++;
      const href = String(url);
      if (href === EDITION_PAGE)
        return new Response(editionHtml(), {
          headers: { "Content-Type": "text/html" },
        });
      if (href === EPUB_URL + "?source=download")
        return new Response(interstitial(EPUB_URL + "?download-token=final"), {
          headers: { "Content-Type": "application/xhtml+xml" },
        });
      if (href === EPUB_URL + "?download-token=final")
        return new Response("<html><body>Not an EPUB</body></html>", {
          headers: { "Content-Type": "application/xhtml+xml" },
        });
      throw new Error("unexpected " + href);
    };
    await assert.rejects(
      () => bookFile("standardebooks", EDITION_ID),
      /instead of an EPUB/,
    );
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = original;
  }
});

test("Internet Archive labels unrestricted EPUBs accurately and keeps lending items blocked", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes("/advancedsearch.php"))
      return new Response(
        JSON.stringify({
          response: {
            docs: [
              {
                identifier: "open-book",
                title: "An open book",
                creator: "A writer",
                date: "1920",
                description: "<p>A scanned book.</p>",
                language: ["eng"],
                downloads: 12,
              },
            ],
          },
        }),
      );
    if (href.includes("/metadata/restricted-book"))
      return new Response(
        JSON.stringify({
          metadata: { "access-restricted-item": "true" },
          files: [{ name: "book.epub" }],
        }),
      );
    return new Response("unexpected " + href, { status: 500 });
  };
  try {
    const items = await publicCatalog(
      "archive",
      "open book",
      "https://mochi.example",
    );
    assert.equal(items.length, 1);
    assert.ok(items[0].tags.includes("Unrestricted Internet Archive EPUB"));
    assert.ok(!items[0].tags.some((tag) => /public epub/i.test(tag)));
    assert.match(items[0].description, /license terms vary/i);
    await assert.rejects(
      () => bookFile("archive", "restricted-book"),
      /lending access/,
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("Open Library docs connect to bundled editions by ISBN/work key and prefer Latin titles", async () => {
  const original = globalThis.fetch;
  let requested = "";
  globalThis.fetch = async (url) => {
    requested = String(url);
    return new Response(
      JSON.stringify({
        docs: [
          {
            key: "/works/OL2625431W",
            title: "海辺のカフカ",
            author_name: ["村上春樹"],
            first_publish_year: 2001,
            cover_i: 42,
            isbn: ["9788970124971", "0099458322", "9780099458326"],
            language: ["jpn", "eng"],
            subject: ["Fiction"],
            ratings_average: 4.2,
            ratings_count: 10,
            edition_count: 61,
            editions: {
              docs: [{ key: "/books/OL8363016M", title: "Kafka on the Shore" }],
            },
          },
          {
            key: "/works/OL9001W",
            title: "海辺の題名",
            author_name: ["別の著者"],
            first_publish_year: 1999,
            isbn: ["9780000000002"],
            language: ["jpn"],
            editions: {
              docs: [{ key: "/books/OL1M", title: "Another Latin Title" }],
            },
          },
          {
            key: "/works/OL9002W",
            title: "A Work Without ISBN In Another Script",
            author_name: ["Writer"],
            isbn: ["000", "9781234567897"],
            editions: { docs: [{ title: "海辺" }] },
          },
        ],
      }),
    );
  };
  try {
    const items = await search("book", "Kafka on the Shore");
    const url = new URL(requested);
    assert.match(url.searchParams.get("fields") || "", /editions/);
    assert.equal(items[0].id, "isbn:9780099458326");
    assert.equal(items[0].title, "Kafka on the Shore");
    assert.equal(items[0].creator, "Haruki Murakami");
    assert.equal(items[0].identifiers.isbn, "9780099458326");
    assert.equal(items[1].id, "isbn:9780000000002");
    assert.equal(items[1].title, "Another Latin Title");
    // Non-bundled works still get a clean normalized ISBN id.
    assert.equal(items[2].id, "isbn:9781234567897");
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(normalizeIsbn("0099458322"), "9780099458326");
  assert.equal(
    matchBundledBookEdition({
      key: "https://openlibrary.org/works/OL2625431W",
      isbn: ["0000000000000"],
    })?.id,
    "isbn:9780099458326",
  );
});

test("metadata-only edition routes keep the requested kind", () => {
  const book = {
    id: "isbn:9780099458326",
    title: "Kafka on the Shore",
    kind: "book",
  };
  assert.equal(
    resumePath(book),
    "/search?q=Kafka%20on%20the%20Shore&kind=book",
  );
  assert.equal(
    findEditionsPath({
      title: "Attention Is All You Need",
      kind: "paper",
    }),
    "/search?q=Attention%20Is%20All%20You%20Need&kind=paper",
  );
  assert.equal(
    resumePath({ ...book, textUrl: "/assets/pride.txt" }),
    "/read/isbn%3A9780099458326",
  );
});
