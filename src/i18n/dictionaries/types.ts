import type { en } from "./en";

/** Every key the interface uses. English is the source of truth. */
export type TranslationKey = keyof typeof en;

/**
 * A full dictionary. Every key in English must exist in every language, so a missing translation is a build error.
 * Extra keys are allowed for plural forms a language needs, such as "items_few" in Arabic.
 */
export type Dictionary = Record<TranslationKey, string> & Record<string, string>;