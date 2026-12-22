export const DEFAULT_PUBLIC_ORIGIN = "https://mochi.bnadm.com";

const loopback = (hostname) =>
  hostname === "127.0.0.1" ||
  hostname === "localhost" ||
  hostname === "::1" ||
  hostname === "[::1]";

export function resolvePublicOrigin(env = process.env) {
  const raw = String(
    env.VITE_MOCHI_PUBLIC_ORIGIN || env.MOCHI_PUBLIC_ORIGIN || "",
  ).trim();
  if (!raw) return DEFAULT_PUBLIC_ORIGIN;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw Error(
      "VITE_MOCHI_PUBLIC_ORIGIN / MOCHI_PUBLIC_ORIGIN must be a valid origin such as https://mochi.example.com.",
    );
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw Error(
      "VITE_MOCHI_PUBLIC_ORIGIN / MOCHI_PUBLIC_ORIGIN must be an origin only, without a path, query or credentials.",
    );
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && loopback(url.hostname))
  )
    throw Error(
      "VITE_MOCHI_PUBLIC_ORIGIN / MOCHI_PUBLIC_ORIGIN must use https:// (plain http:// is allowed only for loopback).",
    );
  return url.origin;
}

const escapeAttribute = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");

// Rewrite the canonical and social URLs shipped in index.html to the configured
// public origin. Local builds with no configured origin keep the existing
// https://mochi.bnadm.com default.
export function applyPublicOriginToHtml(html, origin) {
  const base = new URL(origin).origin;
  const escaped = escapeAttribute(base);
  if (!html.includes(DEFAULT_PUBLIC_ORIGIN))
    throw Error(
      "index.html no longer contains the default public origin URLs to rewrite.",
    );
  const updated = html.replaceAll(DEFAULT_PUBLIC_ORIGIN, escaped);
  for (const marker of [
    `rel="canonical" href="${escaped}/"`,
    `property="og:url" content="${escaped}/"`,
    `property="og:image" content="${escaped}/social-card.png"`,
    `property="og:image:secure_url" content="${escaped}/social-card.png"`,
    `name="twitter:image" content="${escaped}/social-card.png"`,
  ])
    if (!updated.includes(marker))
      throw Error(
        "index.html is missing or has changed the expected canonical/social URL tag: " +
          marker,
      );
  return updated;
}

export function injectMetaCsp(html, csp) {
  if (/http-equiv=["']Content-Security-Policy["']/i.test(html)) return html;
  if (!html.includes("<head>"))
    throw Error("index.html is missing a <head> tag for CSP injection.");
  return html.replace(
    "<head>",
    `<head><meta http-equiv="Content-Security-Policy" content="${escapeAttribute(csp)}">`,
  );
}

// Shell assets only. Catalog cover artwork and public-domain texts are large
// demo content and are runtime-cached on demand instead of on first install.
const SHELL_PUBLIC_ASSETS = new Set([
  "/assets/fredoka.woff2",
  "/assets/mochi.woff2",
  "/assets/mochi-journey.webp",
  "/assets/mochi-night.webp",
  "/assets/movietime.webp",
  "/assets/rabbit.webp",
  ...Array.from({ length: 6 }, (_, i) => `/assets/mochi-stamps-${i}.webp`),
  ...Array.from({ length: 6 }, (_, i) => `/assets/sprouts-${i}.webp`),
]);

const SHELL_TOP_LEVEL = new Set([
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/manifest.webmanifest",
]);

// Vite emits hashed JS/CSS/worker bundles under /assets/. Public static
// artwork, fonts and texts keep their unhashed names and are not matched here.
const HASHED_ASSET = /^\/assets\/.+-[a-z\d_-]{8,}\.(?:js|css|mjs)$/i;

const LAZY_ASSETS = [
  // PDF.js fetches its worker lazily when a PDF opens; the route chunk stays
  // precached so an imported PDF can still open offline after first online use.
  /^\/assets\/pdf\.worker(?:\.min)?-[^/]+\.mjs$/i,
  // Optional streaming engines are fetched/cached on first use. Local
  // MP4/WebM and book readers remain available in the offline shell.
  /^\/assets\/hls-[^/]+\.js$/i,
  /^\/assets\/shaka-player\.[^/]+\.js$/i,
];

export function shouldPrecache(pathname) {
  if (pathname === "/") return true;
  if (pathname === "/sw.js" || pathname === "/index.html") return false;
  if (pathname.startsWith("/api-docs/") || pathname.endsWith(".zip"))
    return false;
  if (SHELL_TOP_LEVEL.has(pathname)) return true;
  if (!pathname.startsWith("/assets/")) return false;
  if (LAZY_ASSETS.some((pattern) => pattern.test(pathname))) return false;
  if (HASHED_ASSET.test(pathname)) return true;
  return SHELL_PUBLIC_ASSETS.has(pathname);
}

export function precachePaths(assetPaths) {
  return [
    "/",
    ...[...new Set(assetPaths)]
      .filter((pathname) => pathname !== "/" && shouldPrecache(pathname))
      .sort(),
  ];
}
