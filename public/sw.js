const CACHE = "__MOCHI_CACHE__";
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
            .filter((k) => k.startsWith("mochi-") && k !== CACHE)
            .slice(0, -1)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.includes("signin-with") ||
    url.pathname.includes("signout-with") ||
    url.pathname.endsWith(".zip")
  )
    return;
  event.respondWith(
    (async () => {
      const key = event.request.mode === "navigate" ? "/" : event.request;
      const cache = await caches.open(CACHE);
      const cached = await cache.match(key);
      if (cached && url.pathname.startsWith("/assets/")) return cached;
      try {
        const response = await fetch(
          new Request(event.request, { signal: AbortSignal.timeout(5000) }),
        );
        if (
          response.ok &&
          !url.searchParams.has("setup") &&
          !/no-store/i.test(response.headers.get("cache-control") || "") &&
          (event.request.mode !== "navigate" ||
            (response.headers.get("content-type")?.startsWith("text/html") &&
              !url.pathname.startsWith("/api-docs")))
        ) {
          const copy = response.clone();
          event.waitUntil(cache.put(key, copy));
        }
        return response;
      } catch {
        if (cached) return cached;
        if (event.request.mode === "navigate")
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
