import { readFile } from "node:fs/promises";
import { validateMangaManifest } from "../../server/manga-addons.mjs";
const file = process.argv[2] || "manifest.json";
try {
  const m = validateMangaManifest(
    JSON.parse(await readFile(file, "utf8")),
    process.argv[3] || "https://addon.example.org/manifest.json",
  );
  console.log("Valid Mochi schema v1 addon:", m.id, m.version);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
