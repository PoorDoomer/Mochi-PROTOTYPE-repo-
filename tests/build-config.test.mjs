import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  DEFAULT_PUBLIC_ORIGIN,
  applyPublicOriginToHtml,
  injectMetaCsp,
  precachePaths,
  resolvePublicOrigin,
  shouldPrecache,
} from "../scripts/build-helpers.mjs";

test("public origin resolves from build env with safe default and validation", () => {
  assert.equal(resolvePublicOrigin({}), DEFAULT_PUBLIC_ORIGIN);
  assert.equal(
    resolvePublicOrigin({
      VITE_MOCHI_PUBLIC_ORIGIN: "",
      MOCHI_PUBLIC_ORIGIN: "  ",
    }),
    DEFAULT_PUBLIC_ORIGIN,
  );
  assert.equal(
    resolvePublicOrigin({ VITE_MOCHI_PUBLIC_ORIGIN: "https://mochi.example.com/" }),
    "https://mochi.example.com",
  );
  assert.equal(
    resolvePublicOrigin({ MOCHI_PUBLIC_ORIGIN: "https://selfhost.example" }),
    "https://selfhost.example",
  );
  assert.equal(
    resolvePublicOrigin({
      VITE_MOCHI_PUBLIC_ORIGIN: "https://vite.example",
      MOCHI_PUBLIC_ORIGIN: "https://server.example",
    }),
    "https://vite.example",
  );
  assert.equal(
    resolvePublicOrigin({ MOCHI_PUBLIC_ORIGIN: "http://127.0.0.1:8788" }),
    "http://127.0.0.1:8788",
  );
  for (const invalid of [
    "not-a-url",
    "https://mochi.example.com/path",
    "https://mochi.example.com/?x=1",
    "https://user:pass@mochi.example.com",
    "http://mochi.example.com",
    "ftp://mochi.example.com",
  ])
    assert.throws(
      () => resolvePublicOrigin({ VITE_MOCHI_PUBLIC_ORIGIN: invalid }),
      /MOCHI_PUBLIC_ORIGIN/,
      invalid,
    );
});

test("built index.html rewrites canonical and social URLs and keeps CSP injection", async () => {
  const template = await readFile("index.html", "utf8");
  const defaultHtml = applyPublicOriginToHtml(template, DEFAULT_PUBLIC_ORIGIN);
  assert.equal(defaultHtml, template);
  const origin = "https://mochi.example.test";
  const html = applyPublicOriginToHtml(template, origin);
  for (const marker of [
    `<link rel="canonical" href="${origin}/" />`,
    `<meta property="og:url" content="${origin}/" />`,
    `<meta property="og:image" content="${origin}/social-card.png" />`,
    `<meta property="og:image:secure_url" content="${origin}/social-card.png" />`,
    `<meta name="twitter:image" content="${origin}/social-card.png" />`,
  ])
    assert.ok(html.includes(marker), marker);
  assert.ok(!html.includes("https://mochi.bnadm.com"));
  const csp = "default-src 'self'; script-src 'self'";
  const withCsp = injectMetaCsp(html, csp);
  assert.ok(
    withCsp.includes(
      `<head><meta http-equiv="Content-Security-Policy" content="${csp}">`,
    ),
  );
  assert.ok(withCsp.includes(`rel="canonical" href="${origin}/"`));
  assert.equal(injectMetaCsp(withCsp, csp), withCsp);
});

test("service worker precache keeps the shell and skips lazy or demo payloads", () => {
  const assetPaths = [
    "/",
    "/index.html",
    "/sw.js",
    "/theme-boot.js",
    "/icon.svg",
    "/icon-192.png",
    "/icon-512.png",
    "/manifest.webmanifest",
    "/social-card.png",
    "/social-card.svg",
    "/opds-example.json",
    "/mochi-source.zip",
    "/addon-starter.zip",
    "/api-docs/index.html",
    "/api-docs/swagger-ui-bundle.js",
    "/assets/index-abcdef12.js",
    "/assets/index-abcdef12.css",
    "/assets/Reader-abcdef12.js",
    "/assets/pdf-abcdef12.js",
    "/assets/decode.worker-abcdef12.js",
    "/assets/pdf.worker.min-abcdef12.mjs",
    "/assets/hls-abcdef12.js",
    "/assets/shaka-player.dash-abcdef12.js",
    "/assets/fredoka.woff2",
    "/assets/mochi.woff2",
    "/assets/mochi-journey.webp",
    "/assets/mochi-night.webp",
    "/assets/movietime.webp",
    "/assets/rabbit.webp",
    "/assets/mochi-stamps-0.webp",
    "/assets/mochi-stamps-5.webp",
    "/assets/sprouts-0.webp",
    "/assets/sprouts-5.webp",
    "/assets/alice.txt",
    "/assets/pride.txt",
    "/assets/frieren.jpg",
    "/assets/berserk.jpg",
    "/assets/catalog-anime-death-note.svg",
    "/assets/delivery.svg",
    "/assets/delivery-1.svg",
    "/assets/library-night.webp",
    "/assets/hero.jpg",
  ];
  const result = precachePaths(assetPaths);
  assert.equal(result[0], "/");
  for (const expected of [
    "/theme-boot.js",
    "/icon.svg",
    "/icon-192.png",
    "/icon-512.png",
    "/manifest.webmanifest",
    "/assets/index-abcdef12.js",
    "/assets/index-abcdef12.css",
    "/assets/Reader-abcdef12.js",
    "/assets/pdf-abcdef12.js",
    "/assets/decode.worker-abcdef12.js",
    "/assets/pdf.worker.min-abcdef12.mjs",
    "/assets/fredoka.woff2",
    "/assets/mochi.woff2",
    "/assets/mochi-journey.webp",
    "/assets/mochi-night.webp",
    "/assets/movietime.webp",
    "/assets/rabbit.webp",
    "/assets/mochi-stamps-0.webp",
    "/assets/mochi-stamps-5.webp",
    "/assets/sprouts-0.webp",
    "/assets/sprouts-5.webp",
  ])
    assert.ok(result.includes(expected), expected);
  for (const excluded of [
    "/index.html",
    "/sw.js",
    "/social-card.png",
    "/social-card.svg",
    "/opds-example.json",
    "/mochi-source.zip",
    "/addon-starter.zip",
    "/api-docs/index.html",
    "/api-docs/swagger-ui-bundle.js",
    "/assets/hls-abcdef12.js",
    "/assets/shaka-player.dash-abcdef12.js",
    "/assets/alice.txt",
    "/assets/pride.txt",
    "/assets/frieren.jpg",
    "/assets/berserk.jpg",
    "/assets/catalog-anime-death-note.svg",
    "/assets/delivery.svg",
    "/assets/delivery-1.svg",
    "/assets/library-night.webp",
    "/assets/hero.jpg",
  ])
    assert.ok(!result.includes(excluded), excluded);
  assert.equal(new Set(result).size, result.length);
  assert.equal(shouldPrecache("/assets/unknown.svg"), false);
  assert.equal(shouldPrecache("/assets/pdf.worker.min-abcdef12.mjs"), true);
});
