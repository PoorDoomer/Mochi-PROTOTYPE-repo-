import { parseAniSkip, type PlaybackSegment } from "../../player-core/index.ts";

/**
 * Fetch AniSkip intro/outro windows for an anime episode. Network failures
 * intentionally resolve to an empty list: AnimeSkip is an enhancement, never a
 * playback dependency, and local chapter markers still work offline.
 */
export async function fetchAniSkipSegments(
  malId: unknown,
  episode: unknown,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<PlaybackSegment[]> {
  const mal = Number(malId);
  const ep = Number(episode);
  if (!Number.isSafeInteger(mal) || mal <= 0 || !Number.isFinite(ep) || ep <= 0)
    return [];
  const url =
    `https://api.aniskip.com/v2/skip-times/${mal}/${Math.trunc(ep)}` +
    "?types[]=op&types[]=ed&types[]=mixed-op&types[]=mixed-ed&types[]=recap&episodeLength=0";
  try {
    const response = await fetcher(url, {
      signal,
      credentials: "omit",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return [];
    return parseAniSkip(await response.json());
  } catch {
    return [];
  }
}
