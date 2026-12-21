import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { openCinema } from "../server/open-cinema.mjs";

async function loadTs(entryPoint) {
  const result = await build({
    entryPoints: [entryPoint],
    bundle: true,
    write: false,
    format: "esm",
  });
  return import(
    "data:text/javascript;base64," +
      Buffer.from(result.outputFiles[0].text).toString("base64")
  );
}

const artwork = await loadTs("src/core/artwork.ts");
const stremio = await loadTs("src/providers/stremio.ts");

test("metadata artwork URLs accept only HTTPS or same-origin root paths", () => {
  assert.equal(
    artwork.safeArtworkUrl(
      "https://images.metahub.space/logo/medium/tt1254207/img",
    ),
    "https://images.metahub.space/logo/medium/tt1254207/img",
  );
  assert.equal(
    artwork.safeArtworkUrl("/assets/logo-sintel.svg"),
    "/assets/logo-sintel.svg",
  );
  assert.equal(
    artwork.safeArtworkUrl("/api/manga/image?url=https%3A%2F%2Fcdn.test%2Fa.png"),
    "/api/manga/image?url=https%3A%2F%2Fcdn.test%2Fa.png",
  );
  for (const unsafe of [
    "",
    "   ",
    "http://cdn.test/logo.png",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
    "file:///tmp/logo.png",
    "//cdn.test/logo.png",
    "/\\evil.test/logo.png",
    "https://user:secret@cdn.test/logo.png",
    "https://cdn.test/logo with space.png",
    "https://cdn.test/" + "a".repeat(4001),
    null,
    42,
  ])
    assert.equal(artwork.safeArtworkUrl(unsafe), undefined, String(unsafe));
});

test("artwork is extracted from Stremio meta responses without trusting bad fields", () => {
  assert.deepEqual(
    artwork.artworkFromMeta({
      meta: {
        logo: "https://cdn.test/logo.png",
        background: "http://cdn.test/backdrop.png",
      },
    }),
    { logo: "https://cdn.test/logo.png" },
  );
  assert.deepEqual(
    artwork.artworkFromMeta({
      logo: "javascript:alert(1)",
      background: "/assets/tt1254207.jpg",
    }),
    { background: "/assets/tt1254207.jpg" },
  );
  assert.deepEqual(artwork.artworkFromMeta({ meta: null }), {});
  assert.deepEqual(artwork.artworkFromMeta(null), {});
});

test("resolved artwork merges with media and the backdrop falls back to the cover", () => {
  const media = {
    id: "imdb:tt1",
    title: "Star Garden",
    kind: "movie",
    cover: "/assets/star.jpg",
    logo: "https://cdn.test/old-logo.png",
  };
  const merged = artwork.withArtwork(media, {
    logo: "https://cdn.test/new-logo.png",
  });
  assert.equal(merged.logo, "https://cdn.test/new-logo.png");
  assert.equal(artwork.withArtwork(media, {}), media);
  assert.equal(
    artwork.withArtwork(media, { background: "javascript:bad" }).background,
    undefined,
  );
  assert.equal(artwork.mediaBackdrop(media), "/assets/star.jpg");
  assert.equal(
    artwork.mediaBackdrop({
      title: "Star Garden",
      cover: "/assets/star.jpg",
      background: "https://cdn.test/backdrop.jpg",
    }),
    "https://cdn.test/backdrop.jpg",
  );
});

test("catalog addons keep safe logo and backdrop artwork only", () => {
  const addon = { id: "example.test", name: "Example" };
  const rows = stremio.catalogItems(
    [
      {
        id: "tt1",
        name: "With art",
        type: "movie",
        logo: "https://cdn.test/logo.png",
        background: "javascript:alert(1)",
      },
      {
        id: "tt2",
        name: "Unsafe logo",
        type: "movie",
        logo: "http://cdn.test/logo.png",
        background: "https://cdn.test/backdrop.jpg",
      },
    ],
    addon,
    "movie",
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].logo, "https://cdn.test/logo.png");
  assert.equal("background" in rows[0], false);
  assert.equal("logo" in rows[1], false);
  assert.equal(rows[1].background, "https://cdn.test/backdrop.jpg");
});

test("bundled open films ship local transparent logos and backdrops", () => {
  const catalog = openCinema("catalog", "movie", "");
  assert.equal(catalog.metas.length, 3);
  for (const film of catalog.metas) {
    assert.match(film.logo, /^\/assets\/logo-[\w-]+\.svg$/);
    assert.match(film.background, /^\/assets\/[\w.-]+$/);
    assert.equal("file" in film, false);
    assert.equal("localPoster" in film, false);
  }
  const meta = openCinema("meta", "movie", "tt1727587").meta;
  assert.equal(meta.logo, "/assets/logo-sintel.svg");
  assert.equal(meta.background, "/assets/tt1727587.jpg");
});
