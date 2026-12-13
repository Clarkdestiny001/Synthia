import { en } from "./dictionaries/en";
import type { Dictionary, TranslationKey } from "./dictionaries/types";
import { DEFAULT_LANGUAGE, isLanguageCode, languageInfo, type LanguageCode } from "./languages";

/**
 * The current language, kept outside React so non-component code (error messages in services, for example)
 * can translate too. Components subscribe through useT() in I18nProvider.tsx.
 *
 * Fast startup: the last chosen language is cached on this device, and main.tsx loads that dictionary before
 * the first screen is drawn, so there is no flash of English.
 */

const CACHE_KEY = "synthia-language";

/** Other languages load on demand, so English-only people never download them. */
const LOADERS: Record<Exclude<LanguageCode, "en">, () => Promise<Dictionary>> = {
  fr: () => import("./dictionaries/fr").then((m) => m.fr),
  es: () => import("./dictionaries/es").then((m) => m.es),
  pt: () => import("./dictionaries/pt").then((m) => m.pt),
  ar: () => import("./dictionaries/ar").then((m) => m.ar),
  hi: () => import("./dictionaries/hi").then((m) => m.hi),
  zh: () => import("./dictionaries/zh").then((m) => m.zh),
  ja: () => import("./dictionaries/ja").then((m) => m.ja),
};

let language: LanguageCode = DEFAULT_LANGUAGE;
let dictionary: Dictionary = en as Dictionary;
const loaded = new Map<LanguageCode, Dictionary>([["en", en as Dictionary]]);
const listeners = new Set<() => void>();
/** Bumped on every change so React sees a new snapshot. */
let version = 0;

export function readCachedLanguage(): LanguageCode {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    return isLanguageCode(raw) ? raw : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

function writeCachedLanguage(code: LanguageCode): void {
  try {
    window.localStorage.setItem(CACHE_KEY, code);
  } catch {
    // Not cached is fine; the account still remembers it.
  }
}

async function loadDictionary(code: LanguageCode): Promise<Dictionary> {
  const have = loaded.get(code);
  if (have) return have;
  const next = await LOADERS[code as Exclude<LanguageCode, "en">]();
  loaded.set(code, next);
  return next;
}

function applyToDocument(code: LanguageCode): void {
  if (typeof document === "undefined") return;
  const info = languageInfo(code);
  document.documentElement.lang = code === "zh" ? "zh-Hans" : code;
  document.documentElement.dir = info.dir;
}

/**
 * Switches the interface language right away (no reload). Falls back to the current language if the new
 * dictionary can't be loaded, so a failed download never leaves the app blank.
 */
export async function applyLanguage(code: LanguageCode, options: { cache?: boolean } = {}): Promise<boolean> {
  if (code === language && loaded.has(code)) {
    applyToDocument(code);
    return true;
  }
  try {
    const next = await loadDictionary(code);
    language = code;
    dictionary = next;
    version += 1;
    applyToDocument(code);
    if (options.cache !== false) writeCachedLanguage(code);
    listeners.forEach((listener) => listener());
    return true;
  } catch {
    return false;
  }
}

/** Called once before the first render. Never throws. */
export async function preloadLanguage(): Promise<void> {
  const cached = readCachedLanguage();
  if (cached === DEFAULT_LANGUAGE) {
    applyToDocument(DEFAULT_LANGUAGE);
    return;
  }
  await applyLanguage(cached, { cache: false });
}

export function getLanguage(): LanguageCode {
  return language;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getVersion(): number {
  return version;
}

function fill(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/**
 * Looks up a phrase. A missing translation falls back to English, so a gap shows English words, never a key.
 * `{name}` placeholders are filled from `vars`.
 */
export function tr(key: TranslationKey, vars?: Record<string, string | number>): string {
  const text = dictionary[key] ?? (en as Dictionary)[key] ?? "";
  return fill(text, vars);
}

/**
 * A phrase that depends on a count. Looks for `<key>_<form>` (zero, one, two, few, many, other) using the
 * language's own plural rules, then falls back to `<key>_other`, then English. `{count}` is filled in.
 */
export function trn(key: string, count: number, vars?: Record<string, string | number>): string {
  let form = "other";
  try {
    form = new Intl.PluralRules(languageInfo(language).locale).select(count);
  } catch {
    // keep "other"
  }
  const table = dictionary as Record<string, string>;
  const english = en as Record<string, string>;
  const text = table[`${key}_${form}`] ?? table[`${key}_other`] ?? english[`${key}_${form}`] ?? english[`${key}_other`] ?? "";
  return fill(text, { count, ...vars });
}