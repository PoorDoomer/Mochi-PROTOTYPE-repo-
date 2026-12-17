import { safeUrl, remote, json, body } from "./security.mjs";
export function validateMangaManifest(m, endpoint) {
  if (m?.schemaVersion !== 1)
    throw Error("Unsupported manga addon schema. Expected version 1.");
  if (
    !/^[a-z][a-z0-9.-]{2,80}$/.test(m.id || "") ||
    !/^\d+\.\d+\.\d+$/.test(m.version || "") ||
    typeof m.name !== "string" ||
    m.name.length > 100
  )
    throw Error("Invalid addon identity or semantic version.");
  if (
    !Array.isArray(m.resources) ||
    ["search", "details", "chapters", "pages"].some(
      (r) => !m.resources.includes(r),
    )
  )
    throw Error("Addon must support search, details, chapters and pages.");
  if (
    !Array.isArray(m.imageHosts) ||
    !m.imageHosts.length ||
    m.imageHosts.length > 20
  )
    throw Error("Declare up to 20 image hosts.");
  for (const h of m.imageHosts) {
    if (
      safeUrl("https://" + h.host + "/").hostname !== h.host ||
      typeof h.pathPrefix !== "string" ||
      !h.pathPrefix.startsWith("/") ||
      h.pathPrefix === "/" ||
      h.pathPrefix.includes("..") ||
      h.pathPrefix.length > 200
    )
      throw Error("Use exact public image hosts and a bounded path prefix.");
  }
  const url = safeUrl(endpoint);
  if (!url.pathname.endsWith("/manifest.json") || url.search)
    throw Error("Use an HTTPS /manifest.json endpoint without a query.");
  return {
    id: m.id,
    name: m.name,
    version: m.version,
    schemaVersion: 1,
    endpoint: url.href,
    enabled: true,
    language: typeof m.language === "string" ? m.language.slice(0, 50) : "en",
    description:
      typeof m.description === "string" ? m.description.slice(0, 1000) : "",
    resources: ["search", "details", "chapters", "pages"],
    imageHosts: m.imageHosts.map((h) => ({
      host: h.host,
      pathPrefix: h.pathPrefix,
    })),
  };
}
const cache = new Map();
const pending = new Map();
export async function mangaManifest(endpoint, fresh = false) {
  const cached = cache.get(endpoint);
  if (!fresh && cached && cached.expires > Date.now()) return cached.value;
  if (pending.has(endpoint)) return pending.get(endpoint);
  if (pending.size >= 64)
    throw Error("Addon checks are busy. Try again shortly.");
  const request = (async () => {
    const value = validateMangaManifest(
      JSON.parse(await remote(endpoint)),
      endpoint,
    );
    if (!cache.has(endpoint) && cache.size >= 64)
      cache.delete(cache.keys().next().value);
    cache.set(endpoint, { value, expires: Date.now() + 300000 });
    return value;
  })();
  pending.set(endpoint, request);
  try {
    return await request;
  } finally {
    pending.delete(endpoint);
  }
}
export async function customMangaApi(request) {
  const u = new URL(request.url);
  if (u.pathname === "/api/manga/addon" && request.method === "POST") {
    const p = await body(request);
    return json(await mangaManifest(p.endpoint, true));
  }
  if (u.pathname !== "/api/manga/custom" || request.method !== "GET")
    return null;
  const m = await mangaManifest(u.searchParams.get("endpoint")),
    action = u.searchParams.get("action");
  if (!m.resources.includes(action)) throw Error("Unsupported addon resource.");
  const url = new URL(action, m.endpoint);
  for (const key of ["id", "q", "language", "offset", "quality"]) {
    const v = u.searchParams.get(key);
    if (v && v.length <= 500) url.searchParams.set(key, v);
  }
  const d = JSON.parse(await remote(url.href));
  return json(validateAddonPayload(m, action, d));
}
// Shared with sdk/manga-addon/probe.mjs: a probe reports exactly the contract
// violations the server would raise for the same addon response.
export function validateAddonPayload(m, action, d) {
  if (!d || typeof d !== "object" || Array.isArray(d))
    throw Error("Invalid addon response.");
  const text = (v, max = 2000) =>
    typeof v === "string" ? v.slice(0, max) : "";
  const media = (x) => {
    if (
      !x ||
      typeof x.id !== "string" ||
      !x.id ||
      x.id.length > 200 ||
      typeof x.title !== "string" ||
      !x.title ||
      x.title.length > 2000
    )
      throw Error("Invalid addon title.");
    return {
      id: m.id + ":" + x.id,
      sourceId: x.id,
      mangaSource: m.id,
      kind: "manga",
      source: m.name,
      title: x.title,
      tags: Array.isArray(x.tags)
        ? x.tags
            .filter((t) => typeof t === "string")
            .slice(0, 40)
            .map((t) => t.slice(0, 100))
        : [],
      total: 100,
      unit: "%",
      creator: text(x.creator) || m.name,
      description: text(x.description, 20000),
      cover: text(x.cover, 4000),
      year: Number.isInteger(x.year) ? x.year : 0,
      ...(typeof x.canonicalId === "string"
        ? { canonicalId: text(x.canonicalId, 500) }
        : {}),
    };
  };
  const out = { ...d };
  if (action === "search") {
    if (!Array.isArray(d.items) || d.items.length > 100)
      throw Error("Invalid search response.");
    out.items = d.items.map(media);
  }
  if (action === "details") out.media = media(d.media);
  if (action === "chapters") {
    if (
      !Array.isArray(d.chapters) ||
      d.chapters.length > 1000 ||
      d.chapters.some(
        (c) => !c || typeof c.id !== "string" || !c.id || c.id.length > 200,
      )
    )
      throw Error("Invalid chapter response.");
    out.chapters = d.chapters.map((c) => ({
      id: c.id,
      number:
        typeof c.number === "number" ? String(c.number) : text(c.number, 100),
      title: text(c.title, 500),
      language: text(c.language, 50) || m.language,
      group: text(c.group, 500),
      volume: text(c.volume, 100),
      pages: Number.isInteger(c.pages)
        ? Math.max(0, Math.min(300, c.pages))
        : 0,
    }));
  }
  if (
    ["search", "chapters"].includes(action) &&
    d.next !== undefined &&
    d.next !== null &&
    (!Number.isSafeInteger(d.next) || d.next < 0)
  )
    throw Error("Invalid pagination cursor.");
  if (action === "pages") {
    if (
      !Array.isArray(d.pages) ||
      d.pages.length > 300 ||
      d.pages.some((p) => !p || typeof p.url !== "string")
    )
      throw Error("Invalid page response.");
    out.pages = d.pages.map((p, i) => {
      validateAddonImage(m, p.url);
      return { index: i, url: p.url };
    });
  }
  return out;
}
export function validateAddonImage(m, value) {
  const u = safeUrl(value);
  if (
    !m.imageHosts.some(
      (h) => u.hostname === h.host && u.pathname.startsWith(h.pathPrefix),
    )
  )
    throw Error("Image is outside this addon’s declared hosts.");
  return u.href;
}
export async function customMangaImage(endpoint, value) {
  const m = await mangaManifest(endpoint),
    url = validateAddonImage(m, value),
    r = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: { Accept: "image/*" },
    });
  const type = r.headers.get("content-type") || "";
  if (!r.ok || !/^image\/(jpeg|png|webp|avif)(?:;|$)/.test(type))
    throw Error("Unavailable or unsupported addon image.");
  let count = 0;
  return new Response(
    r.body.pipeThrough(
      new TransformStream({
        transform(chunk, c) {
          count += chunk.length;
          if (count > 12 * 1024 * 1024) throw Error("Page exceeds 12 MB.");
          c.enqueue(chunk);
        },
      }),
    ),
    {
      headers: {
        "Content-Type": type,
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
