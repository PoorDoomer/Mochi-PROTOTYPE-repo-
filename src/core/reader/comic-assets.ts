/**
 * Bounded object-URL cache for the comic reader.
 *
 * Keeps the lazy/windowed URL lifecycle independent of React so asynchronous
 * archive reads can be validated against the page set they were started for.
 * A stale load resolving after the archive/page set changed is dropped instead
 * of committing old bytes into the new window.
 */

export interface ComicPageAsset {
  name: string;
  type: string;
  /** Eager bytes for small in-memory maps; streamed archives use `load`. */
  bytes?: Uint8Array;
  load?: () => Promise<Uint8Array>;
}

export interface ComicAssetCacheOptions {
  createUrl?: (blob: Blob) => string;
  revokeUrl?: (url: string) => void;
  /** Called when an async page load adds a new object URL. */
  onChange?: (urls: Record<number, string>) => void;
}

export function createComicAssetCache(options: ComicAssetCacheOptions = {}) {
  const createUrl =
    options.createUrl ?? ((blob: Blob) => URL.createObjectURL(blob));
  const revokeUrl =
    options.revokeUrl ?? ((url: string) => URL.revokeObjectURL(url));
  const urls = new Map<number, string>();
  // index -> generation that started the load (so stale completions cannot
  // clear or overwrite a newer load for the same index).
  const pending = new Map<number, number>();
  let pages: ComicPageAsset[] = [];
  let keep = new Set<number>();
  let generation = 0;
  let disposed = false;

  const snapshot = () => Object.fromEntries(urls);

  const revokeAll = () => {
    for (const url of urls.values()) revokeUrl(url);
    urls.clear();
  };

  const commit = (
    index: number,
    asset: ComicPageAsset,
    bytes: Uint8Array,
    runGeneration: number,
  ) => {
    if (disposed || runGeneration !== generation) return false;
    if (pages[index] !== asset) return false;
    if (!keep.has(index) || urls.has(index)) return false;
    const url = createUrl(new Blob([bytes as BlobPart], { type: asset.type }));
    urls.set(index, url);
    return true;
  };

  return {
    /**
     * Sync the visible window for the current page set. Returns a snapshot of
     * the currently materialized URLs; async loads call `onChange` separately.
     */
    sync(nextPages: ComicPageAsset[], window: number[]) {
      // A React StrictMode effect replay calls sync again after dispose();
      // revive the cache so the re-run can repopulate the window.
      disposed = false;
      if (!nextPages.length) return snapshot();
      if (nextPages !== pages) {
        generation++;
        pages = nextPages;
        revokeAll();
        pending.clear();
      }
      const runGeneration = generation;
      keep = new Set(window);
      for (const [index, url] of [...urls]) {
        if (keep.has(index)) continue;
        revokeUrl(url);
        urls.delete(index);
      }
      for (const index of window) {
        if (urls.has(index) || pending.has(index)) continue;
        const asset = pages[index];
        if (!asset) continue;
        if (asset.bytes) {
          commit(index, asset, asset.bytes, runGeneration);
        } else if (asset.load) {
          pending.set(index, runGeneration);
          let task: Promise<Uint8Array>;
          try {
            task = asset.load();
          } catch {
            pending.delete(index);
            continue;
          }
          void task.then(
            (bytes) => {
              if (pending.get(index) === runGeneration) pending.delete(index);
              if (commit(index, asset, bytes, runGeneration))
                options.onChange?.(snapshot());
            },
            () => {
              if (pending.get(index) === runGeneration) pending.delete(index);
            },
          );
        }
      }
      return snapshot();
    },
    /** Revoke every materialized URL and invalidate in-flight loads. */
    dispose() {
      disposed = true;
      generation++;
      pending.clear();
      keep = new Set();
      revokeAll();
    },
    /** Current materialized URL map (mainly useful for tests/debugging). */
    snapshot,
  };
}
