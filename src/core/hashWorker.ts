/** Hashes bytes posted by contentStore; keeps SHA-256 off the main thread. */
const scope = self as unknown as {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage: (message: unknown) => void;
};
scope.onmessage = async (event: MessageEvent) => {
  const { id, bytes } = (event.data || {}) as { id: number; bytes: ArrayBuffer };
  try {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hex = Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    scope.postMessage({ id, digest: hex });
  } catch (error) {
    scope.postMessage({ id, error: (error as Error).message });
  }
};
