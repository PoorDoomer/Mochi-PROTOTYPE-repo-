/**
 * Live streaming evidence collector (opt-in, network).
 *
 *   node scripts/probe-streaming-live.mjs
 *
 * Records the Naruto Shippuden identifier chain and what Torrentio really
 * returns for each identifier form. Never prints credentials; every request is
 * a public HTTPS GET.
 */
import { manifest, resource } from "../server/providers.mjs";
import { streamIdMapping, clearStreamIdCache } from "../server/stream-ids.mjs";

const TORRENTIO = "https://torrentio.strem.fun/manifest.json";

async function form(label, type, id) {
  try {
    const data = await resource({
      endpoint: TORRENTIO,
      resource: "stream",
      type,
      id,
    });
    const streams = Array.isArray(data.streams) ? data.streams : [];
    const withUrl = streams.filter((s) => typeof s.url === "string").length;
    const withHash = streams.filter(
      (s) => typeof s.infoHash === "string",
    ).length;
    console.log(
      `[stream] ${label} /stream/${type}/${id}.json -> ${streams.length} streams (url ${withUrl}, infoHash ${withHash})`,
    );
    if (streams[0])
      console.log(
        `         sample: infoHash=${streams[0].infoHash} fileIdx=${streams[0].fileIdx} name=${JSON.stringify(String(streams[0].name || "").slice(0, 40))} file=${JSON.stringify(
          String(streams[0].behaviorHints?.filename || "").slice(0, 70),
        )}`,
      );
    return streams.length;
  } catch (error) {
    console.log(`[stream] ${label} /stream/${type}/${id}.json -> ERROR ${error.message}`);
    return -1;
  }
}

const declared = await manifest(TORRENTIO);
const streamResource = declared.resources.find(
  (r) => typeof r === "object" && r.name === "stream",
);
console.log("[manifest] Torrentio", declared.version);
console.log("[manifest] stream resource:", JSON.stringify(streamResource));

clearStreamIdCache();
const mapping = await streamIdMapping("1735");
console.log("[mapping] mal:anime:1735 ->", JSON.stringify(mapping));

await form("bundled id (what the app sent)", "series", "mal:anime:1735");
await form("kitsu id form", "series", "kitsu:1555:1:1");
await form("mapped imdb episode", mapping.type, `${mapping.id}:1:1`);
await form("mapped imdb whole series", mapping.type, mapping.id);
