import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { translationDictionary } from "../src/core/i18n.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const languages = ["fr", "es", "ar", "ru"];
const srcDir = path.join(root, "src");

// Keys translated through runtime variables rather than t("literal") calls.
const runtimeKeys = [
  "Sync & backups",
  "Trackers & imports",
  "Anime & manga lists",
  "Import official XML exports with progress and reading status.",
  "Your bookshelves",
  "Bring books and reading shelves from a Goodreads CSV export.",
  "Public anime profiles",
  "Import your public anime list by username. This is a one-way snapshot.",
  "Import public profile",
];

function sourceFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
  }
  return files;
}

function decodeLiteral(raw) {
  return raw
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, "\\");
}

function extractReferencedKeys() {
  const keys = new Set(runtimeKeys);
  const call = /\b(?:t|tr)\(\s*(["'])((?:\\.|(?!\1).)*)\1/g;
  for (const file of sourceFiles(srcDir)) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(call)) {
      keys.add(decodeLiteral(match[2]));
    }
  }
  return keys;
}

function placeholders(text) {
  return [...text.matchAll(/\{(\w+)\}/g)]
    .map((match) => match[1])
    .sort();
}

test("every referenced translation key exists in all four dictionaries", () => {
  const keys = [...extractReferencedKeys()].sort();
  assert.ok(keys.length > 500, "expected the source tree to reference many keys");
  for (const language of languages) {
    const dictionary = translationDictionary(language);
    const missing = keys.filter((key) => !Object.hasOwn(dictionary, key));
    assert.deepEqual(
      missing,
      [],
      `${language} is missing translations: ${missing.join(", ")}`,
    );
    for (const key of keys) {
      const value = dictionary[key];
      assert.equal(
        typeof value,
        "string",
        `${language} translation for ${JSON.stringify(key)} must be a string`,
      );
      assert.ok(
        value.trim().length > 0,
        `${language} translation for ${JSON.stringify(key)} is empty`,
      );
      assert.deepEqual(
        placeholders(value),
        placeholders(key),
        `${language} placeholder mismatch for ${JSON.stringify(key)}`,
      );
    }
  }
});

test("French, Spanish, Arabic and Russian dictionaries keep key parity", () => {
  const baseline = Object.keys(translationDictionary("fr")).sort();
  assert.ok(baseline.length > 500);
  for (const language of languages.slice(1)) {
    const keys = Object.keys(translationDictionary(language)).sort();
    assert.deepEqual(keys, baseline, `${language} key set differs from French`);
  }
  for (const language of languages) {
    const dictionary = translationDictionary(language);
    assert.deepEqual(
      Object.keys(dictionary).sort(),
      baseline,
      `${language} contains duplicate or missing keys`,
    );
  }
});
