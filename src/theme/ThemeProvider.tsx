import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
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

  const theme = resolveTheme(preference, systemDark);

  useEffect(() => {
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
    }),
    [theme, preference]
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
