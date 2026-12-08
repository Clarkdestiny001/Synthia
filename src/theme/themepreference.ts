/**
 * Theme choice logic, kept free of React so it can be tested on its own.
 * The person picks Light, Dark or System default. "System default" follows the phone and
 * changes when the phone changes. The page itself only ever sees the resolved light or dark.
 */

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

/** Same key the app has always used, so a choice saved by an older version still works. */
export const THEME_STORAGE_KEY = "synthia-theme";

export function parseThemePreference(raw: unknown): ThemePreference | null {
  return raw === "light" || raw === "dark" || raw === "system" ? raw : null;
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === "system") return systemPrefersDark ? "dark" : "light";
  return preference;
}

interface StorageLike {
  getItem(key: string): string | null;
}

/** Nothing saved (or storage blocked) means System default. */
export function readThemePreference(storage?: StorageLike): ThemePreference {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    return parseThemePreference(store?.getItem(THEME_STORAGE_KEY)) ?? "system";
  } catch {
    return "system";
  }
}
