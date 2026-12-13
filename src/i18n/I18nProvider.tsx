import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useAuth } from "../auth/AuthProvider";
import { isLanguageCode, languageInfo, type LanguageCode, type LanguageInfo } from "./languages";
import { applyLanguage, getLanguage, getVersion, subscribe, tr, trn } from "./store";
import type { TranslationKey } from "./dictionaries/types";

interface I18nValue {
  language: LanguageCode;
  info: LanguageInfo;
  dir: "ltr" | "rtl";
  isRtl: boolean;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  tn: (key: string, count: number, vars?: Record<string, string | number>) => string;
  /** Switches immediately, caches on this device, and saves to the account when signed in. */
  setLanguage: (code: LanguageCode) => Promise<{ error: string | null }>;
}

const I18nContext = createContext<I18nValue | null>(null);

/**
 * Sits inside AuthProvider. Keeps the interface language in step with the account: the account's saved language
 * wins when someone signs in (so it follows them across devices), and picking a language saves it back.
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const { user, saveLanguage } = useAuth();
  useSyncExternalStore(subscribe, getVersion, getVersion);
  const language = getLanguage();

  // On sign in, adopt the language saved on the account. Only once per sign in, so a later pick isn't overridden.
  const adoptedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!user) {
      adoptedFor.current = null;
      return;
    }
    if (adoptedFor.current === user.id) return;
    adoptedFor.current = user.id;
    const saved = (user.user_metadata as Record<string, unknown> | undefined)?.language;
    if (isLanguageCode(saved) && saved !== getLanguage()) void applyLanguage(saved);
  }, [user]);

  const setLanguage = useCallback(
    async (code: LanguageCode): Promise<{ error: string | null }> => {
      const ok = await applyLanguage(code);
      if (!ok) return { error: tr("i18n.loadFailed") };
      if (!user) return { error: null };
      const saved = await saveLanguage(code);
      return { error: saved.error };
    },
    [user, saveLanguage]
  );

  const value = useMemo<I18nValue>(() => {
    const info = languageInfo(language);
    return {
      language,
      info,
      dir: info.dir,
      isRtl: info.dir === "rtl",
      t: tr,
      tn: trn,
      setLanguage,
    };
  }, [language, setLanguage]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** `const { t } = useT();` then `t("some.key")`. The component re-renders by itself when the language changes. */
export function useT(): I18nValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useT must be used within an I18nProvider");
  return context;
}