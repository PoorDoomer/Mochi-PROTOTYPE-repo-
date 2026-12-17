import { parseHTML } from "linkedom";
import { remote } from "./security.mjs";

export function browserTorrentUrl(infoHash, path) {
  if (typeof infoHash !== "string" || !/^[a-f0-9]{40}$/i.test(infoHash))
    throw Error("The addon returned an invalid torrent hash.");
  const url = new URL("https://webtor.io/" + infoHash.toLowerCase());
  if (path) {
    if (
      typeof path !== "string" ||
      path.length > 2048 ||
      /[\u0000-\u001f\\]/.test(path) ||
      path.split("/").some((p) => p === ".." || p === ".")
    )
      throw Error("Invalid torrent file path.");
    url.searchParams.set("file", path);
    url.searchParams.set("pwd", path.slice(0, path.lastIndexOf("/")) || "/");
  }
  return url.href;
}

/** Resolve only an exact supplied filename; never reinterpret fileIdx as a sorted list index. */
export async function browserTorrent(p) {
  const base = browserTorrentUrl(p.infoHash);
  if (
    p.filename !== undefined &&
    (typeof p.filename !== "string" ||
      p.filename.length > 2048 ||
      /[\u0000-\u001f]/.test(p.filename))
  )
    throw Error("Invalid torrent filename.");
  if (
    p.fileIdx !== undefined &&
    (!Number.isSafeInteger(p.fileIdx) || p.fileIdx < 0)
  )
    throw Error("Invalid torrent file index.");
  if (!p.filename) return { url: base, requiresSelection: true };
  try {
    const html = await remote(base, 8000, "text/html");
    if (html.length > 512 * 1024) throw Error("Torrent metadata is too large.");
    const { document } = parseHTML(html);
    const paths = [
      ...new Set(
        Array.from(document.querySelectorAll("[data-path],[data-status-file]"))
          .slice(0, 2000)
          .flatMap((el) => [
            el.getAttribute("data-path"),
            el.getAttribute("data-status-file"),
          ])
          .filter(Boolean),
      ),
    ];
    const wanted = p.filename.replace(/^\/+/, "");
    const exact = paths.filter((path) => path.replace(/^\/+/, "") === wanted);
    const matches = exact.length
      ? exact
      : paths.filter((path) => path.split("/").at(-1) === wanted);
    if (matches.length === 1)
      return {
        url: browserTorrentUrl(p.infoHash, matches[0]),
        requiresSelection: false,
        selectedPath: matches[0],
      };
  } catch {
    /* Browser can reach the service directly even when the relay cannot. */
  }
  return { url: base, requiresSelection: true };
}
