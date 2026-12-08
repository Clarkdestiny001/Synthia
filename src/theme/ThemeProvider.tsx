import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import "./displayPrefs";
import {
  THEME_STORAGE_KEY,
  readThemePreference,
  resolveTheme,
  type ResolvedTheme,
  type ThemePreference,
} from "./themePreference";

interface ThemeContextValue {
  /** What is on screen right now: always light or dark. */
  theme: ResolvedTheme;
  /** What the person chose: light, dark or system. */
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  /** Kept for older callers: choosing a theme here is choosing it explicitly. */
  setTheme: (theme: ResolvedTheme) => void;
  /** Flips to the opposite of what is on screen, and keeps that choice. */
  toggleTheme: () => void;
  /**
   * Makes the page follow the phone's own appearance until the returned function is called, without touching
   * the saved choice. Used by the sign-in and sign-up screens (see useSystemAppearance).
   */
  holdSystemAppearance: () => () => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

const DARK_QUERY = "(prefers-color-scheme: dark)";

function systemPrefersDark(): boolean {
  try {
    return typeof window !== "undefined" && window.matchMedia(DARK_QUERY).matches;
  } catch {
    return false;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<ThemePreference>(() => readThemePreference());
  const [systemDark, setSystemDark] = useState<boolean>(systemPrefersDark);
  // How many screens (sign-in, sign-up) currently ask for the phone's appearance. The saved choice is never changed.
  const [systemHolds, setSystemHolds] = useState(0);
  const holdSystemAppearance = useCallback(() => {
    setSystemHolds((n) => n + 1);
    return () => setSystemHolds((n) => Math.max(0, n - 1));
  }, []);

  // Follow the phone while System default is chosen (and keep the value fresh for later).
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(DARK_QUERY);
    const onChange = () => setSystemDark(query.matches);
    onChange();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    }
    query.addListener(onChange);
    return () => query.removeListener(onChange);
  }, []);

  const theme = resolveTheme(systemHolds > 0 ? "system" : preference, systemDark);

  // A layout effect, so the page never paints one frame in the wrong theme when a sign-in screen opens.
  useLayoutEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, preference);
    } catch {
      // Not saving is fine; the choice still works for this visit.
    }
  }, [preference]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      preference,
      setPreference,
      setTheme: (next) => setPreference(next),
      toggleTheme: () => setPreference(theme === "light" ? "dark" : "light"),
      holdSystemAppearance,
    }),
    [theme, preference, holdSystemAppearance]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}

/**
 * Call this from a screen that must always look like the phone's own appearance (sign-in, sign-up).
 * While it is on screen the page follows the phone, live. The person's saved Light, Dark or System choice is
 * left alone and applies again as soon as they are inside the app.
 */
export function useSystemAppearance(): void {
  const { holdSystemAppearance } = useTheme();
  // Layout effect: the hold is in place before the first paint of the screen.
  useLayoutEffect(() => holdSystemAppearance(), [holdSystemAppearance]);
}
