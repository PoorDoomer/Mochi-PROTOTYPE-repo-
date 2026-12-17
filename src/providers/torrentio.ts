import type { Addon } from "../core/types";
import bundled from "./bundled.json";
import { TORRENTIO_ID } from "./stremio";

export function torrentioSettings(endpoint: string): Map<string, string> {
  let url: URL;
  try {
    url = new URL(endpoint.trim().replace(/^stremio:\/\//i, "https://"));
  } catch {
    throw new Error("Paste Torrentio’s HTTPS or stremio:// manifest link.");
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== "torrentio.strem.fun" ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash ||
    url.href.length > 4096
  )
    throw new Error(
      "Use the official Torrentio manifest link without a query or fragment.",
    );
  if (url.pathname === "/manifest.json") return new Map();
  const match = /^\/([^/]+)\/manifest\.json$/.exec(url.pathname);
  if (!match)
    throw new Error(
      "Paste the manifest link, not Torrentio’s configuration page.",
    );
  let path: string;
  try {
    path = decodeURIComponent(match[1]);
  } catch {
    throw new Error("The configuration link has invalid encoding.");
  }
  const pairs = path.split("|").map((part) => {
    const split = part.indexOf("=");
    if (
      split < 1 ||
      part.indexOf("=", split + 1) >= 0 ||
      !/^[a-z][a-z0-9-]{0,39}$/i.test(part.slice(0, split)) ||
      /[\/\\?#\u0000-\u001f]/.test(part) ||
      part.length > 1500
    )
      throw new Error("The configuration link has invalid settings.");
    return [part.slice(0, split).toLowerCase(), part.slice(split + 1)] as const;
  });
  if (new Set(pairs.map(([key]) => key)).size !== pairs.length)
    throw new Error("The configuration link has repeated settings.");
  return new Map(pairs);
}

export function torrentioEndpoint(settings: Map<string, string>): string {
  const path = [...settings]
    .filter(([, value]) => value)
    .map(([key, value]) => key + "=" + value)
    .join("|");
  const endpoint =
    "https://torrentio.strem.fun/" + (path ? path + "/" : "") + "manifest.json";
  torrentioSettings(endpoint);
  return endpoint;
}

/** The official stream contract is bundled; saving settings needs no OS handler. */
export function configuredTorrentio(
  current: Addon | undefined,
  endpoint: string,
): Addon {
  const normalized = torrentioEndpoint(torrentioSettings(endpoint));
  const preset = bundled.find((addon) => addon.id === TORRENTIO_ID)!;
  const accountKeys = [
    "realdebrid",
    "premiumize",
    "alldebrid",
    "debridlink",
    "easydebrid",
    "offcloud",
    "torbox",
    "putio",
    "highway",
    "debridoptions",
  ];
  let keepCapabilities = false;
  try {
    const old = torrentioSettings(current?.endpoint || "");
    const next = torrentioSettings(normalized);
    keepCapabilities = accountKeys.every(
      (key) => old.get(key) === next.get(key),
    );
  } catch {
    /* Different/invalid account settings must not retain stale catalogs. */
  }
  return {
    ...preset,
    ...(current && keepCapabilities
      ? {
          resources: current.resources,
          types: current.types,
          catalogs: current.catalogs,
          name: current.name,
          version: current.version,
        }
      : {}),
    endpoint: normalized,
    enabled: current?.enabled ?? true,
  } as Addon;
}
