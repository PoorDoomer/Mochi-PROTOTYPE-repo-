import type { InterfaceLanguageCode } from "../../shared/languages.ts";
import { mangaReaderStrings } from "./reader-i18n/manga.ts";
import { readerStrings } from "./reader-i18n/reader.ts";
import { bookReaderStrings } from "./reader-i18n/books.ts";
import { videoReaderStrings } from "./reader-i18n/video.ts";
import { playerStrings } from "./reader-i18n/player.ts";

export type ReaderDictionary = Record<string, string>;

const maps = [
  mangaReaderStrings,
  readerStrings,
  bookReaderStrings,
  videoReaderStrings,
  playerStrings,
];
const merged: Record<string, ReaderDictionary> = {
  fr: Object.assign({}, ...maps.map((map) => map.fr)),
  es: Object.assign({}, ...maps.map((map) => map.es)),
  ar: Object.assign({}, ...maps.map((map) => map.ar)),
  ru: Object.assign({}, ...maps.map((map) => map.ru)),
};

export function readerDictionary(
  language: InterfaceLanguageCode,
): ReaderDictionary {
  if (language === "fr") return merged.fr;
  if (language === "es") return merged.es;
  if (language === "ar") return merged.ar;
  if (language === "ru") return merged.ru;
  return {};
}
