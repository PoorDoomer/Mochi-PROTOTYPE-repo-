const CACHE = "__MOCHI_CACHE__";
const IMAGE_CACHE = CACHE + "-images";
const IMAGE_CACHE_MAX_ENTRIES = 120;
const PRECACHE = /* __MOCHI_PRECACHE__ */ [
  "/",
  "/icon.svg",
  "/manifest.webmanifest",
  "/assets/alice.txt",
  "/assets/pride.txt",
];
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith("mochi-") &&
                key !== CACHE &&
                key !== IMAGE_CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);

function isCacheableImage(response) {
  return (
    response.ok &&
    response.status === 200 &&
    (response.headers.get("content-type") || "").startsWith("image/") &&
    !/no-store/i.test(response.headers.get("cache-control") || "")
  );
}

// In-memory LRU key order avoids an O(N) cache.keys() disk scan on every
// page write. Rebuilt once when a restarted worker first touches the cache.
let imageOrder = null;
let imageOrderCache = null;
async function loadImageOrder(cache) {
  if (imageOrder && imageOrderCache === cache) return imageOrder;
  imageOrderCache = cache;
  imageOrder = (await cache.keys()).map((request) => request.url);
  return imageOrder;
}

async function storePageImage(cache, url, response) {
  // Re-insert so the most recently used page stays at the tail of the LRU.
  await cache.delete(url);
  await cache.put(url, response);
  const order = await loadImageOrder(cache);
  const existing = order.indexOf(url);
  if (existing >= 0) order.splice(existing, 1);
  order.push(url);
  while (order.length > IMAGE_CACHE_MAX_ENTRIES)
    await cache.delete(order.shift());
}

// Slow background validation: a cached page is served with zero network
// involvement, and conditional revalidation only runs for old responses a
// bounded number of times per URL per worker lifetime.
const revalidatedAt = new Map();
const REVALIDATE_AFTER_MS = 6 * 60 * 60 * 1000;
function shouldRevalidate(url, cached) {
  if (!cached.headers.get("etag")) return false;
  const stamp = Date.parse(cached.headers.get("date") || "");
  if (Number.isFinite(stamp) && Date.now() - stamp < REVALIDATE_AFTER_MS)
    return false;
  const last = revalidatedAt.get(url) || 0;
  if (Date.now() - last < REVALIDATE_AFTER_MS) return false;
  if (revalidatedAt.size > 256) revalidatedAt.clear();
  revalidatedAt.set(url, Date.now());
  return true;
}

async function revalidatePageImage(cache, url, cached, accept) {
  const etag = cached.headers.get("etag");
  if (!etag) return;
  try {
    const response = await fetch(url, {
      headers: { Accept: accept || "*/*", "If-None-Match": etag },
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 304) return;
    if (isCacheableImage(response))
      await storePageImage(cache, url, response.clone());
  } catch {
    // Offline or upstream failure keeps the cached page available.
  }
}

function pageImageResponse(event, request, url) {
  let background = Promise.resolve();
  const response = (async () => {
    let cache;
    try {
      cache = await caches.open(IMAGE_CACHE);
    } catch {
      return fetch(request);
    }
    const cacheKey = url.href;
    const cached = await cache.match(cacheKey, { ignoreVary: true });
    if (cached) {
      if (shouldRevalidate(cacheKey, cached))
        background = revalidatePageImage(
          cache,
          cacheKey,
          cached,
          request.headers.get("accept") || "",
        ).catch(() => {});
      return cached;
    }
    try {
      const result = await fetch(request);
      if (isCacheableImage(result))
        background = storePageImage(
          cache,
          cacheKey,
          result.clone(),
        ).catch(() => {});
      return result;
    } catch {
      return new Response("Not available offline", { status: 503 });
    }
  })();
  event.respondWith(response);
  event.waitUntil(
    response.then(
      () => background,
      () => background,
    ),
  );
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== location.origin ||
    url.pathname.includes("signin-with") ||
    url.pathname.includes("signout-with") ||
    url.pathname.endsWith(".zip")
  )
    return;
  if (
    url.pathname === "/api/manga/image" &&
    request.cache !== "no-store" &&
    url.searchParams.get("sw") !== "bypass" &&
    url.searchParams.get("priority") !== "low" &&
    !request.headers.has("range")
  ) {
    pageImageResponse(event, request, url);
    return;
  }
  if (url.pathname.startsWith("/api/")) return;
  event.respondWith(
    (async () => {
      const key = request.mode === "navigate" ? "/" : request;
      const cache = await caches.open(CACHE);
      const cached = await cache.match(key);
      if (cached && url.pathname.startsWith("/assets/")) return cached;
      if (cached && request.mode === "navigate") {
        // Serve the precached shell immediately for a warm cold-open, then
        // refresh it in the background when the network is available.
        void fetch(
          new Request(request, { signal: AbortSignal.timeout(5000) }),
        )
          .then(async (response) => {
            if (
              response.ok &&
              !url.searchParams.has("setup") &&
              !/no-store/i.test(response.headers.get("cache-control") || "") &&
              response.headers.get("content-type")?.startsWith("text/html") &&
              !url.pathname.startsWith("/api-docs")
            )
              await cache.put(key, response.clone());
          })
          .catch(() => {});
        return cached;
      }
      try {
        const response = await fetch(
          new Request(request, { signal: AbortSignal.timeout(2500) }),
        );
        if (
          response.ok &&
          !url.searchParams.has("setup") &&
          !/no-store/i.test(response.headers.get("cache-control") || "") &&
          (request.mode !== "navigate" ||
            (response.headers.get("content-type")?.startsWith("text/html") &&
              !url.pathname.startsWith("/api-docs")))
        ) {
          const copy = response.clone();
          event.waitUntil(cache.put(key, copy));
        }
        return response;
      } catch {
        if (cached) return cached;
        if (request.mode === "navigate")
          return (
            (await cache.match("/")) ||
            new Response("Open Mochi online once to prepare offline mode.", {
              status: 503,
            })
          );
        return new Response("Not available offline", { status: 503 });
      }
    })(),
  );
});
