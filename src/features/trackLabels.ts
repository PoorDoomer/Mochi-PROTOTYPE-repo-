const aliases: Record<string, string> = {
  eng: "en",
  fra: "fr",
  fre: "fr",
  spa: "es",
  jpn: "ja",
  kor: "ko",
  ara: "ar",
  ger: "de",
  deu: "de",
  ita: "it",
  por: "pt",
  rus: "ru",
  chi: "zh",
  zho: "zh",
  dut: "nl",
  nld: "nl",
  hin: "hi",
  und: "",
};
let names: Intl.DisplayNames | undefined;
export function languageName(code: string) {
  const tag = aliases[code.toLowerCase()] ?? code;
  if (!tag) return "";
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(tag)) return code;
  try {
    names ??= new Intl.DisplayNames([navigator.language || "en"], {
      type: "language",
    });
    return names.of(tag) || code;
  } catch {
    return code;
  }
}
