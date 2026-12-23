import type { InterfaceLanguageCode } from "../../shared/languages.ts";

export type ReaderDictionary = Record<string, string>;

const fr: ReaderDictionary = {};
const es: ReaderDictionary = {};
const ar: ReaderDictionary = {};
const ru: ReaderDictionary = {};

export function readerDictionary(
  language: InterfaceLanguageCode,
): ReaderDictionary {
  if (language === "fr") return fr;
  if (language === "es") return es;
  if (language === "ar") return ar;
  if (language === "ru") return ru;
  return {};
}
