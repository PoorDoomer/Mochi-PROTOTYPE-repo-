export function safeUrl(value) {
  let u;
  try {
    if (typeof value !== "string" || value.length > 4096) throw new Error();
    u = new URL(value.replace(/^stremio:\/\//, "https://"));
  } catch {
    throw new Error("Enter a valid HTTPS URL.");
  }
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    (u.port && u.port !== "443")
  )
    throw new Error("Use a public HTTPS URL without credentials.");
  // A trailing dot is a valid absolute DNS name for the same host; strip it
  // before the private-name checks so "localhost." cannot bypass them.
  const host = u.hostname.toLowerCase().replace(/\.+$/, "");
  if (
    !host ||
    !host.includes(".") ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) ||
    host.includes(":") ||
    host === "metadata.google.internal"
  )
    throw new Error("Private network addresses are not supported.");
  return u;
}
// Normalize upstream asset/page links to public HTTPS before they reach the
// browser. Legacy sources sometimes emit http:// or protocol-relative URLs,
// which would otherwise fail mixed-content and safeUrl checks.
export function secureHttpsUrl(value, base) {
  if (typeof value !== "string") return "";
  const raw = value.trim();
  if (!raw || /^(?:data|blob):/i.test(raw)) return "";
  try {
    const u = new URL(raw.startsWith("//") ? "https:" + raw : raw, base);
    if (u.protocol === "http:") u.protocol = "https:";
    if (u.protocol !== "https:" || u.username || u.password) return "";
    return u.href;
  } catch {
    return "";
  }
}

export class SourceHttpError extends Error {
  constructor(status) {
    super("Source returned " + status + ". Try again later.");
    this.status = status;
  }
}
export async function remote(
  url,
  timeoutMs = 12000,
  accept = "application/json, application/atom+xml, text/plain",
  options = {},
) {
  const start = safeUrl(url);
  const signal = AbortSignal.timeout(timeoutMs);
  let current = start;
  const method = String(
    options.method || (options.body === undefined ? "GET" : "POST"),
  ).toUpperCase();
  const headers = {
    Accept: accept,
    "User-Agent":
      options.userAgent || "Mozilla/5.0 (compatible; Mochi/4.1)",
    ...(options.contentType ? { "Content-Type": options.contentType } : {}),
    ...(options.headers && typeof options.headers === "object"
      ? Object.fromEntries(
          Object.entries(options.headers).filter(
            ([name, value]) =>
              typeof name === "string" &&
              typeof value === "string" &&
              /^[A-Za-z0-9-]+$/.test(name),
          ),
        )
      : {}),
  };
  for (let hop = 0; hop <= (options.followSameOrigin ? 3 : 0); hop++) {
    const r = await fetch(current.href, {
      method,
      headers,
      ...(method === "GET" || method === "HEAD" || options.body === undefined
        ? {}
        : { body: options.body }),
      signal,
      redirect: "manual",
    });
    if (r.status >= 300 && r.status < 400) {
      const location = r.headers.get("location");
      await r.body?.cancel().catch(() => {});
      if (!options.followSameOrigin || !location)
        throw new Error("This source redirects. Use its final HTTPS endpoint.");
      const next = safeUrl(new URL(location, current).href);
      if (next.hostname !== start.hostname || (next.port && next.port !== "443"))
        throw new Error("This source redirects to an untrusted host.");
      current = next;
      continue;
    }
    if (!r.ok) throw new SourceHttpError(r.status);
    const length = Number(r.headers.get("content-length") || 0);
    if (length > 4 * 1024 * 1024)
      throw new Error("The source response is too large.");
    return readLimited(r, 4 * 1024 * 1024);
  }
  throw new Error("This source redirects too many times.");
}
export async function readLimited(message, limit) {
  const reader = message.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit)
        throw new Error("The response or request is too large.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(data);
}
export const json = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    },
  });
export function clean(value, max = 5000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
export function identity(request, env) {
  const url = new URL(request.url);
  const local =
    env.DEV_AUTH === "true" &&
    ["127.0.0.1", "localhost"].includes(url.hostname);
  const signed =
    local && request.headers.get("cookie")?.includes("mochi-dev-user=1");
  const id =
    request.headers.get("oai-authenticated-user-id") ||
    (signed ? "local-owner" : null);
  if (!id) return null;
  const email =
    request.headers.get("oai-authenticated-user-email") ||
    (signed ? "owner@mochi.test" : "");
  let name =
    request.headers.get("oai-authenticated-user-full-name") ||
    email.split("@")[0] ||
    "Mochi friend";
  if (
    request.headers.get("oai-authenticated-user-full-name-encoding") ===
    "percent-encoded-utf-8"
  ) {
    try {
      name = decodeURIComponent(name);
    } catch {}
  }
  return {
    id,
    email,
    name,
    admin:
      !!env.ADMIN_EMAIL &&
      email.toLowerCase() === env.ADMIN_EMAIL.toLowerCase(),
  };
}
export async function body(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 50000) throw new Error("This request is too large.");
  const value = await readLimited(request, 50000);
  if (value.length > 50000) throw new Error("This request is too large.");
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error();
    return parsed;
  } catch {
    throw new Error("Invalid request data.");
  }
}
