import { torrentioEndpoint, torrentioSettings } from "./torrentio";

/** Official public endpoint only; never forward cookies or follow redirects. */
export async function torrentioBrowserStreams(
  endpoint: string,
  type: string,
  id: string,
  signal?: AbortSignal,
) {
  const normalized = torrentioEndpoint(torrentioSettings(endpoint));
  if (
    !["movie", "series"].includes(type) ||
    !id ||
    id.length > 500 ||
    id === "." ||
    id === ".."
  )
    throw new Error("Invalid Torrentio stream identifier.");
  const url =
    normalized.replace(/\/manifest\.json$/, "") +
    "/stream/" +
    type +
    "/" +
    encodeURIComponent(id) +
    ".json";
  const requestSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(12000)])
    : AbortSignal.timeout(12000);
  try {
    const response = await fetch(url, {
      signal: requestSignal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok)
      throw new Error(
        response.status === 403
          ? "Torrentio refused both Mochi’s server and this browser (403). Check its availability and your service settings, or choose another source."
          : `Torrentio’s browser request returned ${response.status}. Check its availability or choose another source.`,
      );
    if (Number(response.headers.get("content-length")) > 4 * 1024 * 1024)
      throw new Error("Torrentio’s response is too large.");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Torrentio returned an empty response.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 4 * 1024 * 1024)
          throw new Error("Torrentio’s response is too large.");
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    let data;
    try {
      data = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new Error(
        "Torrentio returned a page instead of stream data. Its access protection may be refusing this request.",
      );
    }
    if (!Array.isArray(data?.streams) || data.streams.length > 1000)
      throw new Error("Torrentio returned invalid stream data.");
    return data as { streams: any[] };
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (error instanceof TypeError || requestSignal.aborted)
      throw new Error(
        "Torrentio refused Mochi’s server (403), and this browser could not reach its public API. Check source availability or choose another source.",
      );
    throw error;
  }
}
