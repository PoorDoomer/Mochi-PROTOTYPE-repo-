// Never send a user's addon endpoint or a signed URL to an image fallback.
// The server still applies its independent host, size and file type checks.
export function coverCandidates(raw: string, origin: () => string): string[] {
  if (!raw || typeof raw !== "string") return [];
  if (/^\/assets\/[\w.-]+$/.test(raw) || raw.startsWith("blob:")) return [raw];
  if (raw.startsWith("//")) raw = "https:" + raw;
  if (raw.length > 4096 || !URL.canParse(raw)) return [];
  const u = new URL(raw);
  if (u.protocol !== "https:" || u.username || u.password || u.port) return [];
  const urls = [u.href];
  if (
    !u.search &&
    !u.hash &&
    ((u.hostname === "images.mangafreak.me" &&
      u.pathname.startsWith("/manga_images/")) ||
      (u.hostname === "uploads.mangadex.org" &&
        u.pathname.startsWith("/covers/")) ||
      (u.hostname === "cdn.readdetectiveconan.com" &&
        /^\/file\/mangap(?:ill)?\//.test(u.pathname)))
  )
    urls.push(
      origin() + "/api/manga/image?" + new URLSearchParams({ url: u.href }),
    );
  return urls;
}
