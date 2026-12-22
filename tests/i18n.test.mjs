import test from "node:test";
import assert from "node:assert/strict";
import {
  INTERFACE_LANGUAGE_CODES,
  interfaceLanguageDir,
  normalizeInterfaceLanguage,
} from "../shared/languages.ts";
import { translate } from "../src/core/i18n.ts";
import { validateSnapshot, emptyWorkspace } from "../shared/workspace.ts";

test("interface language codes normalize and Arabic is right-to-left", () => {
  assert.deepEqual(INTERFACE_LANGUAGE_CODES, ["en", "fr", "es", "ar", "ru"]);
  assert.equal(normalizeInterfaceLanguage("fr-FR"), "fr");
  assert.equal(normalizeInterfaceLanguage("AR"), "ar");
  assert.equal(normalizeInterfaceLanguage("de"), "en");
  assert.equal(interfaceLanguageDir("ar"), "rtl");
  assert.equal(interfaceLanguageDir("ru"), "ltr");
});

test("interface translations cover navigation, search and manga phrases", () => {
  assert.equal(translate("fr", "Home"), "Accueil");
  assert.equal(translate("es", "My library"), "Mi biblioteca");
  assert.equal(translate("ar", "Search"), "بحث");
  assert.equal(translate("ar", "Read manga"), "قراءة المانغا");
  assert.equal(translate("ru", "Make it yours"), "Настройте под себя");
  assert.equal(
    translate("fr", "{count} titles", { count: 12 }),
    "12 titres",
  );
  assert.equal(
    translate("ar", "Language: {value}", { value: "العربية" }),
    "اللغة: العربية",
  );
  assert.equal(translate("en", "Home"), "Home");
});

function prefs(language) {
  return {
    ...(language === undefined ? {} : { language }),
    theme: "sakura",
    density: "comfortable",
    layout: "grid",
    reducedMotion: false,
    hero: true,
    mascot: true,
    fontSize: 16,
    accent: "",
    roundness: 22,
    player: "mochi",
    cardSize: "medium",
    homeOrder: ["continue", "picks", "community", "sources"],
    hiddenHome: [],
    mascotStyle: "cat",
    readingFont: "serif",
    readingSize: 19,
    readingLineHeight: 1.9,
    readingWidth: 780,
    videoVolume: 1,
    videoSpeed: 1,
    subtitleOffset: 0,
  };
}

test("workspace validation accepts supported languages and older backups", () => {
  const base = {
    schemaVersion: 2,
    entries: [],
    addons: [],
    workspace: emptyWorkspace(),
    exportedAt: "2026-12-22T00:00:00.000Z",
  };
  for (const language of ["en", "fr", "es", "ar", "ru", undefined])
    assert.equal(
      validateSnapshot({ ...base, preferences: prefs(language) }).preferences
        .language,
      language,
    );
  assert.throws(
    () =>
      validateSnapshot({ ...base, preferences: prefs("xx") }),
    /Invalid interface language/,
  );
});
