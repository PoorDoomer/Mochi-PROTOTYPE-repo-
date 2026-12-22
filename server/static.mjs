export const STATIC_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' blob: https:; media-src 'self' blob: https:; frame-src 'self' blob: https:; worker-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'";

const HASHED_ASSET = /^\/assets\/.*-[a-z\d_-]{8,}\.[a-z\d]+$/i;

export function staticCacheControl(pathname, type) {
  if (
    String(type).startsWith("text/html") ||
    pathname === "/sw.js" ||
    String(pathname).endsWith(".zip")
  )
    return "no-cache";
  return HASHED_ASSET.test(pathname)
    ? "public, max-age=31536000, immutable"
    : "public, max-age=86400";
}

export function staticHeaders(pathname, type, options = {}) {
  return {
    "Content-Type": type,
    "Cache-Control": staticCacheControl(pathname, type),
    ...(options.length === undefined
      ? {}
      : { "Content-Length": String(options.length) }),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Content-Security-Policy": STATIC_CSP,
  };
}
