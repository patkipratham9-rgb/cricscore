"use client";

import { useEffect, useState } from "react";
import {
  ThemeProvider as NextThemesProvider,
  useTheme as useNextTheme,
  type ThemeProviderProps,
} from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      {...props}
    >
      {children}
    </NextThemesProvider>
  );
}

export { useNextTheme as useTheme };

export function ThemeToggleButton({ className = "" }: { className?: string }) {
  const { theme, resolvedTheme, setTheme } = useNextTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const currentMode = mounted ? theme || "system" : "system";
  const isDark = mounted && resolvedTheme === "dark";

  function cycleTheme() {
    if (currentMode === "system") {
      setTheme(isDark ? "light" : "dark");
    } else if (currentMode === "dark") {
      setTheme("light");
    } else {
      setTheme("system");
    }
  }

  const label =
    currentMode === "system"
      ? `Theme: System (${isDark ? "Dark" : "Light"}). Click to switch.`
      : currentMode === "dark"
        ? "Theme: Floodlight Dark. Click for Daylight Light."
        : "Theme: Daylight Light. Click for System default.";

  return (
    <button
      type="button"
      onClick={cycleTheme}
      aria-label={label}
      title={label}
      className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] transition hover:border-[#1D4ED8]/60 hover:bg-[#EEF2F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 ${className}`}
    >
      {!mounted ? (
        <Monitor className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
      ) : currentMode === "system" ? (
        <Monitor
          className={`h-4 w-4 ${isDark ? "text-[#FB923C]" : "text-[#1D4ED8]"}`}
          aria-hidden="true"
        />
      ) : isDark ? (
        <Sun className="h-4 w-4 text-[#FB923C]" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
      )}
    </button>
  );
}
