import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import enMessages from "./messages/en.json";
import frMessages from "./messages/fr.json";

export type Locale = "fr" | "en";

const MESSAGES: Record<Locale, Record<string, unknown>> = {
  fr: frMessages as Record<string, unknown>,
  en: enMessages as Record<string, unknown>,
};

const STORAGE_KEY = "alize_locale_v1";

export function lookupTranslationKey(obj: unknown, path: string): string {
  const segments = path.split(".");
  let current: unknown = obj;
  for (const segment of segments) {
    if (
      current &&
      typeof current === "object" &&
      segment in (current as Record<string, unknown>)
    ) {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return path;
    }
  }
  return typeof current === "string" ? current : path;
}

export function formatTranslation(
  locale: Locale,
  key: string,
  vars?: Record<string, string | number>,
): string {
  let raw = lookupTranslationKey(MESSAGES[locale], key);
  if (raw === key && locale !== "fr") {
    raw = lookupTranslationKey(MESSAGES.fr, key);
  }
  if (!vars) return raw;
  return raw.replace(/\{\{(\w+)\}\}/g, (_, token: string) =>
    vars[token] !== undefined ? String(vars[token]) : `{{${token}}}`,
  );
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("fr");

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (!active) return;
        if (saved === "fr" || saved === "en") {
          setLocaleState(saved);
        }
      })
      .catch(() => {
        // Ignore storage errors
      });
    return () => {
      active = false;
    };
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {
      // Ignore storage errors
    });
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) =>
      formatTranslation(locale, key, vars),
    [locale],
  );

  const value = useMemo(
    () => ({ locale, setLocale, t }),
    [locale, setLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within I18nProvider");
  }
  return ctx;
}
