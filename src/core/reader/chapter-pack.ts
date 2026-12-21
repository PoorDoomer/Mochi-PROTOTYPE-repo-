/**
 * Single-file offline chapter container (.mochipack).
 *
 * Layout: 8-byte magic, u32 metadata length, UTF-8 JSON metadata (with page
 * types), then a u32 offset/length table, then contiguous page payloads. One
 * open/read gives O(1) zero-copy page slices for OPFS-backed chapters.
 */
export interface ChapterPackMeta {
  version: 1;
  mediaId: string;
  title: string;
  source: string;
  chapter: string;
  pages: { type: string }[];
}
export interface ChapterPackIndex {
  meta: ChapterPackMeta;
  pages: { type: string; offset: number; length: number }[];
  bytes: Uint8Array;
}
const MAGIC = new TextEncoder().encode("MOCHIPK1");
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function encodeChapterPack(
  meta: Omit<ChapterPackMeta, "version" | "pages">,
  pages: { type: string; bytes: Uint8Array | ArrayBuffer }[],
): Uint8Array {
  const header: ChapterPackMeta = {
    version: 1,
    mediaId: meta.mediaId,
    title: meta.title,
    source: meta.source,
    chapter: meta.chapter,
    pages: pages.map((page) => ({ type: page.type })),
  };
  const metaBytes = encoder.encode(JSON.stringify(header));
  const tableSize = pages.length * 8;
  const dataStart = 8 + 4 + metaBytes.length + tableSize;
  const buffers = pages.map((page) =>
    page.bytes instanceof Uint8Array
      ? page.bytes
      : new Uint8Array(page.bytes),
  );
  let total = dataStart;
  for (const bytes of buffers) total += bytes.byteLength;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  out.set(MAGIC, 0);
  view.setUint32(8, metaBytes.length, true);
  out.set(metaBytes, 12);
  let tableAt = 12 + metaBytes.length;
  let payloadAt = dataStart;
  for (const bytes of buffers) {
    view.setUint32(tableAt, payloadAt, true);
    view.setUint32(tableAt + 4, bytes.byteLength, true);
    tableAt += 8;
    out.set(bytes, payloadAt);
    payloadAt += bytes.byteLength;
  }
  return out;
}

export function parseChapterPack(
  buffer: Uint8Array | ArrayBuffer,
): ChapterPackIndex {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < 12) throw new Error("Truncated Mochi chapter pack.");
  for (let i = 0; i < MAGIC.length; i++)
    if (bytes[i] !== MAGIC[i]) throw new Error("Not a Mochi chapter pack.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const metaLength = view.getUint32(8, true);
  if (metaLength <= 0 || 12 + metaLength > bytes.byteLength)
    throw new Error("Invalid chapter pack metadata.");
  const meta = JSON.parse(
    decoder.decode(bytes.subarray(12, 12 + metaLength)),
  ) as ChapterPackMeta;
  if (meta.version !== 1 || !Array.isArray(meta.pages))
    throw new Error("Unsupported chapter pack version.");
  if (meta.pages.length > 1000)
    throw new Error("Chapter pack exceeds the page limit.");
  let tableAt = 12 + metaLength;
  if (tableAt + meta.pages.length * 8 > bytes.byteLength)
    throw new Error("Truncated chapter pack table.");
  const pages = meta.pages.map((pageMeta, index) => {
    const offset = view.getUint32(tableAt + index * 8, true);
    const length = view.getUint32(tableAt + index * 8 + 4, true);
    if (offset + length > bytes.byteLength || offset < tableAt)
      throw new Error("Invalid chapter pack page bounds.");
    return {
      type: typeof pageMeta.type === "string" ? pageMeta.type : "image/jpeg",
      offset,
      length,
    };
  });
  return { meta, pages, bytes };
}

export function packPageSlice(pack: ChapterPackIndex, index: number) {
  const page = pack.pages[index];
  if (!page) return undefined;
  return {
    type: page.type,
    bytes: pack.bytes.subarray(page.offset, page.offset + page.length),
  };
}
