export type Language = "zh-CN" | "en";

export const LANGUAGE_STORAGE_KEY = "at-sp-language";

let language: Language = "zh-CN";

export function currentLanguage(): Language {
  return language;
}

export function setLanguage(languageCode: Language): void {
  language = languageCode;
}

export function t(chinese: string, english: string): string {
  return language === "en" ? english : chinese;
}
