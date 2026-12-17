import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useColorScheme } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

export type ThemeMode = "light" | "dark";

export interface ThemeColors {
  background: string;
  surface: string;
  surfaceElevated: string;
  card: string;
  cardMuted: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentText: string;
  primaryBg: string;
  primaryText: string;
  disabledBg: string;
  disabledText: string;
  dangerBg: string;
  dangerBorder: string;
  dangerText: string;
  warningBg: string;
  warningBorder: string;
  warningText: string;
  successBg: string;
  successText: string;
  overlay: string;
}

const LIGHT_COLORS: ThemeColors = {
  background: "#FFFFFF",
  surface: "#FAFAFA",
  surfaceElevated: "#FFFFFF",
  card: "#FFFFFF",
  cardMuted: "#F5F5F5",
  border: "#E5E5E5",
  borderStrong: "#171717",
  text: "#0A0A0A",
  textSecondary: "#404040",
  textMuted: "#737373",
  accent: "#00A4EB",
  accentText: "#FFFFFF",
  primaryBg: "#0A0A0A",
  primaryText: "#FFFFFF",
  disabledBg: "#D4D4D4",
  disabledText: "#737373",
  dangerBg: "#FEF2F2",
  dangerBorder: "#FECACA",
  dangerText: "#B91C1C",
  warningBg: "#FFFBEB",
  warningBorder: "#FDE68A",
  warningText: "#92400E",
  successBg: "#047857",
  successText: "#FFFFFF",
  overlay: "rgba(0, 0, 0, 0.45)",
};

const DARK_COLORS: ThemeColors = {
  background: "#0A0A0A",
  surface: "#121212",
  surfaceElevated: "#171717",
  card: "#171717",
  cardMuted: "#1F1F1F",
  border: "#262626",
  borderStrong: "#FAFAFA",
  text: "#FAFAFA",
  textSecondary: "#D4D4D4",
  textMuted: "#A3A3A3",
  accent: "#14C0EB",
  accentText: "#0A0A0A",
  primaryBg: "#FFFFFF",
  primaryText: "#0A0A0A",
  disabledBg: "#262626",
  disabledText: "#737373",
  dangerBg: "#2B1111",
  dangerBorder: "#7F1D1D",
  dangerText: "#FCA5A5",
  warningBg: "#2B1E08",
  warningBorder: "#78350F",
  warningText: "#FCD34D",
  successBg: "#059669",
  successText: "#FFFFFF",
  overlay: "rgba(0, 0, 0, 0.65)",
};

const STORAGE_KEY = "alize_theme_v1";

interface ThemeContextValue {
  theme: ThemeMode;
  isDark: boolean;
  colors: ThemeColors;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [theme, setThemeState] = useState<ThemeMode>(
    systemScheme === "dark" ? "dark" : "light",
  );

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (!active) return;
        if (saved === "light" || saved === "dark") {
          setThemeState(saved);
        }
      })
      .catch(() => {
        // Ignore storage errors
      });
    return () => {
      active = false;
    };
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {
      // Ignore storage errors
    });
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === "dark" ? "light" : "dark";
      AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {
        // Ignore storage errors
      });
      return next;
    });
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      isDark: theme === "dark",
      colors: theme === "dark" ? DARK_COLORS : LIGHT_COLORS,
      setTheme,
      toggleTheme,
    }),
    [theme, setTheme, toggleTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return ctx;
}
