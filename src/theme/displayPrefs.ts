/**
 * Text size and font style. Both are real, app-wide settings: size scales the root font size (all text
 * in the app is sized in rem, so everything follows), and style swaps the font family variable the
 * whole app already uses. They are saved on this device, so they survive a refresh and signing out
 * and back in. The rules that act on the attributes are in styles/display.css.
 */

export type FontSize = "small" | "default" | "large" | "xlarge";
export type FontStyle = "default" | "system" | "serif";

export const FONT_SIZE_KEY = "synthia-font-size";
export const FONT_STYLE_KEY = "synthia-font-style";

export const FONT_SIZES: { value: FontSize; label: string; percent: number }[] = [
  { value: "small", label: "Small", percent: 90 },
  { value: "default", label: "Default", percent: 100 },
  { value: "large", label: "Large", percent: 112 },
  { value: "xlarge", label: "Extra large", percent: 125 },
];

export const FONT_STYLES: { value: FontStyle; label: string; family: string }[] = [
  { value: "default", label: "Synthia", family: 'var(--font-sans)' },
  { value: "system", label: "System", family: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  { value: "serif", label: "Serif", family: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif' },
];

export function parseFontSize(raw: unknown): FontSize {
  return FONT_SIZES.some((item) => item.value === raw) ? (raw as FontSize) : "default";
}

export function parseFontStyle(raw: unknown): FontStyle {
  return FONT_STYLES.some((item) => item.value === raw) ? (raw as FontStyle) : "default";
}

function read(key: string): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Not saving is fine; the choice still applies for this visit.
  }
}

export function getFontSize(): FontSize {
  return parseFontSize(read(FONT_SIZE_KEY));
}

export function getFontStyle(): FontStyle {
  return parseFontStyle(read(FONT_STYLE_KEY));
}

/** Puts the saved choices on the page. Safe to call any time. */
export function applyDisplayPrefs(size: FontSize = getFontSize(), style: FontStyle = getFontStyle()): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute("data-font-size", size);
  root.setAttribute("data-font-style", style);
}

export function setFontSize(size: FontSize): void {
  write(FONT_SIZE_KEY, size);
  applyDisplayPrefs(size, getFontStyle());
}

export function setFontStyle(style: FontStyle): void {
  write(FONT_STYLE_KEY, style);
  applyDisplayPrefs(getFontSize(), style);
}

// Applied the moment this file loads, before the first screen draws, so there is no flash of the wrong size.
applyDisplayPrefs();
