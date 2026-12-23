"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Moon, Sun } from "lucide-react";

export type AppTheme = "light" | "dark";

const THEME_PREF_KEY = "cricscore_ui_theme";

interface ThemeContextValue {
  theme: AppTheme;
  toggleTheme: () => void;
  setTheme: (next: AppTheme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  toggleTheme: () => undefined,
  setTheme: () => undefined,
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>("light");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_PREF_KEY);
      if (saved === "dark" || saved === "light") {
        setThemeState(saved);
        document.documentElement.setAttribute("data-theme", saved);
        return;
      }
    } catch {
      // ignore storage errors
    }
    document.documentElement.setAttribute("data-theme", "light");
  }, []);

  const setTheme = useCallback((next: AppTheme) => {
    setThemeState(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      window.localStorage.setItem(THEME_PREF_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === "light" ? "dark" : "light");
  }, [theme, setTheme]);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export function ThemeToggleButton({ className = "" }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={
        isDark
          ? "Switch to Daylight Stadium Light theme"
          : "Switch to Floodlight Arena Dark theme"
      }
      title={isDark ? "Daylight Stadium (Light)" : "Floodlight Arena (Dark)"}
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] transition hover:border-[#1D4ED8]/60 hover:bg-[#EEF2F7] ${className}`}
    >
      {isDark ? (
        <Sun className="h-4 w-4 text-[#F97316]" />
      ) : (
        <Moon className="h-4 w-4 text-[#1D4ED8]" />
      )}
    </button>
  );
}
