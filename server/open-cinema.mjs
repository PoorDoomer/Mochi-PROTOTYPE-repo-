import films from "../shared/open-films.json" with { type: "json" };
export const openCinemaManifest = {
  id: "org.mochi.open-cinema",
  version: "1.0.0",
  name: "Mochi Open Cinema",
  description:
    "Blender Foundation open films. Ready to watch with direct HTTPS streams.",
  types: ["movie"],
  resources: ["catalog", "meta", "stream"],
  catalogs: [
    {
      id: "open-films",
      type: "movie",
      name: "Open animation",
      extra: [{ name: "search" }],
    },
  ],
};
const meta = ({ file, localPoster, ...m }) => m;
export function openCinema(resource, type, id, extra = "") {
  if (type !== "movie")
    return resource === "stream" ? { streams: [] } : { metas: [] };
  if (resource === "catalog") {
    const q = new URLSearchParams(extra).get("search")?.toLowerCase() || "";
    return {
      metas: films.filter((f) => f.name.toLowerCase().includes(q)).map(meta),
    };
  }
  const film = films.find((f) => f.id === id);
  if (resource === "meta") return { meta: film ? meta(film) : null };
  if (resource === "stream")
    return {
      streams: film
        ? [
            {
              name: "Mochi Open Cinema",
              title: "Blender open film · HTTPS MP4",
              url: "https://archive.org/download/" + film.file,
            },
          ]
        : [],
    };
  return { subtitles: [] };
}
