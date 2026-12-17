import type { Media } from "./types";
export const delivery: Media = {
  id: "mochi:delivery",
  title: "The Last Delivery",
  kind: "manga",
  format: "manga",
  creator: "Mochi Originals",
  cover: "/assets/delivery.svg",
  year: 2026,
  description:
    "A midnight letter. A train that shouldn’t exist. Can a tiny postal cat find platform zero before dawn? A two-chapter short story.",
  tags: ["Fantasy", "Short story"],
  source: "Mochi Originals",
  mangaSource: "mochi",
  sourceId: "delivery",
  languages: ["en"],
  total: 100,
  unit: "%",
};
export const deliveryChapters = ["The midnight letter", "A train for two"].map(
  (title, i) => ({
    id: i ? "train" : "letter",
    number: String(i + 1),
    title,
    language: "en",
    group: "Mochi Originals",
    pages: 3,
  }),
);
export function deliveryPages(chapter: string) {
  const index = deliveryChapters.findIndex((c) => c.id === chapter);
  if (index < 0)
    throw new Error(
      "This chapter isn’t in The Last Delivery. Choose a chapter from the list.",
    );
  return Array.from({ length: 3 }, (_, i) => ({
    index: i,
    url: "/assets/delivery-" + (index * 3 + i + 1) + ".svg",
    width: 560,
    height: 796,
  }));
}
