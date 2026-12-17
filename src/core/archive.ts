import { unzipSync, unzip, type UnzipFileInfo } from "fflate";
/** Inspect declared expanded sizes before allocating; reject unsafe ZIP paths. */
function limits() {
  let expanded = 0,
    count = 0;
  return (file: UnzipFileInfo) => {
    expanded += file.originalSize;
    if (
      ++count > 2048 ||
      file.originalSize > 20 * 1024 * 1024 ||
      expanded > 64 * 1024 * 1024
    )
      throw new Error(
        "This archive exceeds Mochi’s safe reading limits (64 MB expanded / 2,048 files).",
      );
    if (/^(?:\/|[a-z]:)|(?:^|\/)\.\.(?:\/|$)|\\/i.test(file.name))
      throw new Error("This archive contains an unsafe file path.");
    return true;
  };
}
export function unpack(data: Uint8Array) {
  return unzipSync(data, { filter: limits() });
}
export function unpackAsync(
  data: Uint8Array,
): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    try {
      unzip(data, { filter: limits() }, (error, files) =>
        error ? reject(error) : resolve(files),
      );
    } catch (error) {
      reject(error);
    }
  });
}
