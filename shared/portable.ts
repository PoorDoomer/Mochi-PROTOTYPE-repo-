import type { Snapshot } from "./workspace.ts";
import type { Addon } from "../src/core/types.ts";

// Addon settings can appear anywhere in the URL, including the path or hostname.
// An allowlist avoids guessing what an arbitrary provider considers a secret.
const publicManifests = new Set([
  "https://v3-cinemeta.strem.io/manifest.json",
  "https://torrentio.strem.fun/manifest.json",
  "https://opensubtitles-v3.strem.io/manifest.json",
  "https://watchhub.strem.io/manifest.json",
]);
export function portableSnapshot(s: Snapshot): Snapshot {
  return {
    ...s,
    addons: s.addons.filter((a) => publicManifests.has(a.endpoint)),
    workspace: { ...s.workspace, mangaAddons: [] },
  };
}
export function restoreAddons(incoming: Addon[], local: Addon[]) {
  const retained = local.filter((a) => !publicManifests.has(a.endpoint));
  const ids = new Set(retained.map((a) => a.id));
  return [
    ...retained,
    ...incoming.filter(
      (a) => publicManifests.has(a.endpoint) && !ids.has(a.id),
    ),
  ];
}
