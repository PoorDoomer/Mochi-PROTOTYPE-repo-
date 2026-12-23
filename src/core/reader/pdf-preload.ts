let warmed: Promise<void> | null = null;

export function isPdfMedia(media: {
  fileType?: string;
  kind?: string;
  textUrl?: string;
}): boolean {
  return (
    media.fileType === "pdf" ||
    media.kind === "paper" ||
    /\.pdf(?:$|[?#])/i.test(media.textUrl || "")
  );
}

/**
 * Fetch the PDF.js engine and its worker while the user is still online so a
 * saved PDF opens offline even if it was never opened online before.
 */
export function warmPdfRuntime(): Promise<void> {
  warmed ||= Promise.allSettled([import("pdfjs-dist")]).then(() => {});
  return warmed;
}

/** True when a PDF.js worker asset is present in Cache Storage (PWA install). */
export async function pdfWorkerCached(): Promise<boolean | null> {
  if (typeof caches === "undefined") return null;
  try {
    const names = await caches.keys();
    if (!names.length) return null;
    for (const name of names) {
      const cache = await caches.open(name);
      const keys = await cache.keys();
      if (keys.some((request) => /\/assets\/pdf\.worker[^/]*\.mjs$/i.test(request.url)))
        return true;
    }
    return false;
  } catch {
    return null;
  }
}