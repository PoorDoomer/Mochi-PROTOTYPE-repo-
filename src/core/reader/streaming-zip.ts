/**
 * Random-access streaming ZIP reader for local CBZ / EPUB blobs.
 *
 * Reads only the end-of-central-directory tail and the central directory up
 * front. Individual entries are sliced directly from the Blob and inflated in
 * the browser's native DecompressionStream (`deflate-raw`) one at a time, so a
 * multi-hundred-megabyte comic opens in milliseconds with near-zero heap.
 */

export interface ZipEntryInfo {
  name: string;
  compression: 0 | 8;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  crc32: number;
  lastModified?: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const MAX_ENTRIES = 4096;
const MAX_ENTRY_SIZE = 64 * 1024 * 1024;
const MAX_EXPANDED_SIZE = 2 * 1024 * 1024 * 1024;

function unsafePath(name: string) {
  return /^(?:\/|[a-z]:)|(?:^|\/)\.\.(?:\/|$)|\\/i.test(name);
}

function decodeName(bytes: Uint8Array, utf8Flag: boolean) {
  if (utf8Flag) return new TextDecoder("utf-8").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("latin1").decode(bytes);
  }
}

async function readSlice(blob: Blob, start: number, end: number) {
  if (start < 0 || end < start || end > blob.size)
    throw new Error("This archive is truncated or corrupt.");
  return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

function view(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

async function inflateRaw(
  bytes: Uint8Array,
  totalSize?: number,
  onProgress?: (loaded: number, total: number) => void,
): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined")
    throw new Error("This browser cannot stream-decompress ZIP entries.");
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  const stream = source.pipeThrough(
    new DecompressionStream("deflate-raw") as TransformStream<
      Uint8Array,
      Uint8Array
    >,
  );
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  onProgress?.(0, totalSize && totalSize > 0 ? totalSize : bytes.byteLength);
  try {
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      if (!step.value?.length) continue;
      size += step.value.length;
      if (size > MAX_ENTRY_SIZE)
        throw new Error(
          "This archive exceeds Mochi’s safe reading limits (64 MB expanded entry).",
        );
      chunks.push(step.value);
      onProgress?.(
        size,
        totalSize && totalSize > 0 ? totalSize : Math.max(size, bytes.byteLength),
      );
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export class StreamingZipArchive {
  private readonly blob: Blob;
  private readonly index: Map<string, ZipEntryInfo>;
  private readonly list: ZipEntryInfo[];
  private readonly cache = new Map<string, Promise<Uint8Array>>();
  private cacheBytes = 0;
  private readonly cacheLimit: number;

  constructor(
    blob: Blob,
    entries: ZipEntryInfo[],
    options: { cacheLimitBytes?: number } = {},
  ) {
    this.blob = blob;
    this.list = entries;
    this.index = new Map(entries.map((entry) => [entry.name, entry]));
    this.cacheLimit = options.cacheLimitBytes ?? 24 * 1024 * 1024;
  }

  get size() {
    return this.blob.size;
  }

  entries() {
    return this.list.map((entry) => ({ ...entry }));
  }

  names() {
    return this.list.map((entry) => entry.name);
  }

  has(name: string) {
    return this.index.has(name);
  }

  info(name: string) {
    const entry = this.index.get(name);
    return entry ? { ...entry } : undefined;
  }

  async read(
    name: string,
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<Uint8Array> {
    const existing = this.cache.get(name);
    if (existing) {
      if (onProgress)
        void existing
          .then((bytes) => {
            onProgress(bytes.byteLength, bytes.byteLength);
          })
          .catch(() => {});
      return existing;
    }
    const entry = this.index.get(name);
    if (!entry) throw new Error("Missing archive entry: " + name);
    const task = this.readEntry(entry, onProgress);
    this.cache.set(name, task);
    void task
      .then((bytes) => {
        this.cacheBytes += bytes.byteLength;
        while (this.cacheBytes > this.cacheLimit && this.cache.size > 1) {
          const oldest = this.cache.keys().next().value;
          if (oldest === undefined || oldest === name) break;
          const oldTask = this.cache.get(oldest);
          this.cache.delete(oldest);
          void oldTask
            ?.then((oldBytes) => {
              this.cacheBytes = Math.max(
                0,
                this.cacheBytes - oldBytes.byteLength,
              );
            })
            .catch(() => {});
        }
      })
      .catch(() => {
        if (this.cache.get(name) === task) this.cache.delete(name);
      });
    return task;
  }

  async blobFor(name: string): Promise<Blob> {
    const entry = this.index.get(name);
    const bytes = await this.read(name);
    const type = /\.png$/i.test(name)
      ? "image/png"
      : /\.webp$/i.test(name)
        ? "image/webp"
        : /\.gif$/i.test(name)
          ? "image/gif"
          : /\.jpe?g$/i.test(name)
            ? "image/jpeg"
            : entry?.name.toLowerCase().endsWith(".svg")
              ? "image/svg+xml"
              : "application/octet-stream";
    return new Blob([bytes as BlobPart], { type });
  }

  async text(name: string) {
    return new TextDecoder().decode(await this.read(name));
  }

  private async readEntry(
    entry: ZipEntryInfo,
    onProgress?: (loaded: number, total: number) => void,
  ) {
    const header = await readSlice(
      this.blob,
      entry.localHeaderOffset,
      entry.localHeaderOffset + 30,
    );
    if (header.byteLength < 30 || view(header).getUint32(0, true) !== LOCAL_SIGNATURE)
      throw new Error("This archive has an invalid local header.");
    const v = view(header);
    const nameLength = v.getUint16(26, true);
    const extraLength = v.getUint16(28, true);
    const dataStart =
      entry.localHeaderOffset + 30 + nameLength + extraLength;
    const dataEnd = dataStart + entry.compressedSize;
    const compressed = await readSlice(this.blob, dataStart, dataEnd);
    if (entry.compression === 0) {
      if (compressed.byteLength > MAX_ENTRY_SIZE)
        throw new Error(
          "This archive exceeds Mochi’s safe reading limits (64 MB expanded entry).",
        );
      onProgress?.(compressed.byteLength, compressed.byteLength);
      return compressed;
    }
    if (entry.compression !== 8)
      throw new Error("Unsupported archive compression method.");
    const inflated = await inflateRaw(
      compressed,
      entry.uncompressedSize,
      onProgress,
    );
    if (inflated.byteLength > MAX_ENTRY_SIZE)
      throw new Error(
        "This archive exceeds Mochi’s safe reading limits (64 MB expanded entry).",
      );
    if (
      entry.uncompressedSize >= 0 &&
      inflated.byteLength !== entry.uncompressedSize
    )
      throw new Error("This archive entry did not match its declared size.");
    return inflated;
  }
}

/** Open a Blob-backed ZIP by reading only its tail and central directory. */
export async function openZipBlob(blob: Blob): Promise<StreamingZipArchive> {
  if (blob.size < 22) throw new Error("This archive is empty or corrupt.");
  const tailLength = Math.min(blob.size, 65557);
  const tailStart = blob.size - tailLength;
  const tail = await readSlice(blob, tailStart, blob.size);
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (view(tail).getUint32(i, true) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("This archive is missing its central directory.");
  const v = view(tail);
  const disk = v.getUint16(eocd + 4, true);
  const centralDisk = v.getUint16(eocd + 6, true);
  if (disk !== 0 || centralDisk !== 0)
    throw new Error("Multi-volume archives are not supported.");
  const entryCount = v.getUint16(eocd + 10, true);
  if (entryCount > MAX_ENTRIES)
    throw new Error(
      "This archive exceeds Mochi’s safe reading limits (4,096 files).",
    );
  const centralSize = v.getUint32(eocd + 12, true);
  const centralOffset = v.getUint32(eocd + 16, true);
  if (
    centralOffset === 0xffffffff ||
    centralSize === 0xffffffff ||
    entryCount === 0xffff
  )
    throw new Error("ZIP64 archives are not supported in streaming mode.");
  if (centralOffset + centralSize > blob.size)
    throw new Error("This archive has a truncated central directory.");
  const central = await readSlice(
    blob,
    centralOffset,
    centralOffset + centralSize,
  );
  const cv = view(central);
  const entries: ZipEntryInfo[] = [];
  let offset = 0;
  let expanded = 0;
  for (let i = 0; i < entryCount; i++) {
    if (offset + 46 > central.byteLength)
      throw new Error("This archive central directory is corrupt.");
    if (cv.getUint32(offset, true) !== CENTRAL_SIGNATURE)
      throw new Error("This archive central directory entry is corrupt.");
    const flags = cv.getUint16(offset + 8, true);
    const compression = cv.getUint16(offset + 10, true);
    if (compression !== 0 && compression !== 8)
      throw new Error("Unsupported archive compression method.");
    const compressedSize = cv.getUint32(offset + 20, true);
    const uncompressedSize = cv.getUint32(offset + 24, true);
    const nameLength = cv.getUint16(offset + 28, true);
    const extraLength = cv.getUint16(offset + 30, true);
    const commentLength = cv.getUint16(offset + 32, true);
    const localHeaderOffset = cv.getUint32(offset + 42, true);
    const nameBytes = central.subarray(
      offset + 46,
      offset + 46 + nameLength,
    );
    const name = decodeName(nameBytes, (flags & 0x800) !== 0);
    if (unsafePath(name))
      throw new Error("This archive contains an unsafe file path.");
    if (uncompressedSize > MAX_ENTRY_SIZE)
      throw new Error(
        "This archive exceeds Mochi’s safe reading limits (64 MB expanded entry).",
      );
    expanded += uncompressedSize;
    if (expanded > MAX_EXPANDED_SIZE)
      throw new Error(
        "This archive exceeds Mochi’s safe reading limits (2 GB expanded).",
      );
    entries.push({
      name,
      compression: compression as 0 | 8,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      crc32: cv.getUint32(offset + 16, true),
      lastModified: cv.getUint16(offset + 14, true),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return new StreamingZipArchive(blob, entries);
}
