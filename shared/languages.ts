export const INTERFACE_LANGUAGES = [
  { code: "en", label: "English", englishLabel: "English", dir: "ltr" },
  { code: "fr", label: "Français", englishLabel: "French", dir: "ltr" },
  { code: "es", label: "Español", englishLabel: "Spanish", dir: "ltr" },
  { code: "ar", label: "العربية", englishLabel: "Arabic", dir: "rtl" },
  { code: "ru", label: "Русский", englishLabel: "Russian", dir: "ltr" },
] as const;

export type InterfaceLanguageCode =
  (typeof INTERFACE_LANGUAGES)[number]["code"];

export const INTERFACE_LANGUAGE_CODES = INTERFACE_LANGUAGES.map(
  (language) => language.code,
) as InterfaceLanguageCode[];

export function normalizeInterfaceLanguage(value: unknown): InterfaceLanguageCode {
  const code = String(value ?? "").trim().toLowerCase().split("-")[0];
  return (INTERFACE_LANGUAGE_CODES as string[]).includes(code)
    ? (code as InterfaceLanguageCode)
    : "en";
}

export function interfaceLanguageDir(value: unknown): "ltr" | "rtl" {
  return normalizeInterfaceLanguage(value) === "ar" ? "rtl" : "ltr";
}
