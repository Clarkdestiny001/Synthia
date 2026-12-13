/**
 * The languages the app interface can be shown in. To add one: add a row here, add a dictionary file for it
 * (src/i18n/dictionaries/<code>.ts, typed as Dictionary so missing keys are compile errors) and add it to
 * LOADERS in store.ts. No other logic changes.
 */

export type LanguageCode = "en" | "fr" | "es" | "pt" | "ar" | "hi" | "zh" | "ja";

export interface LanguageInfo {
  code: LanguageCode;
  /** The language's own name, shown in the selector so people can always find theirs. */
  name: string;
  /** Name in English, for support and for sorting out lookalikes. */
  englishName: string;
  dir: "ltr" | "rtl";
  /** Passed to Intl for dates, numbers and relative times. */
  locale: string;
}

export const DEFAULT_LANGUAGE: LanguageCode = "en";

export const LANGUAGES: LanguageInfo[] = [
  { code: "en", name: "English", englishName: "English", dir: "ltr", locale: "en" },
  { code: "fr", name: "Français", englishName: "French", dir: "ltr", locale: "fr" },
  { code: "es", name: "Español", englishName: "Spanish", dir: "ltr", locale: "es" },
  { code: "pt", name: "Português", englishName: "Portuguese", dir: "ltr", locale: "pt" },
  { code: "ar", name: "العربية", englishName: "Arabic", dir: "rtl", locale: "ar-u-nu-latn" },
  { code: "hi", name: "हिन्दी", englishName: "Hindi", dir: "ltr", locale: "hi-IN-u-nu-latn" },
  { code: "zh", name: "简体中文", englishName: "Chinese (Simplified)", dir: "ltr", locale: "zh-CN" },
  { code: "ja", name: "日本語", englishName: "Japanese", dir: "ltr", locale: "ja-JP" },
];

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === "string" && LANGUAGES.some((language) => language.code === value);
}

export function languageInfo(code: LanguageCode): LanguageInfo {
  return LANGUAGES.find((language) => language.code === code) ?? LANGUAGES[0];
}