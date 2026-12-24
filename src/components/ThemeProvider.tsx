"use client";

import { useEffect } from "react";
import {
  ThemeProvider as NextThemesProvider,
  useTheme as useNextTheme,
  type ThemeProviderProps,
} from "next-themes";

function SystemThemeEnforcer() {
  const { setTheme } = useNextTheme();

  useEffect(() => {
    try {
      window.localStorage.removeItem("theme");
      window.localStorage.removeItem("cricscore_ui_theme");
    } catch {
      // ignore storage restrictions
    }
    document.documentElement.removeAttribute("data-theme");
    setTheme("system");
  }, [setTheme]);

  return null;
}

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      {...props}
    >
      <SystemThemeEnforcer />
      {children}
    </NextThemesProvider>
  );
}

export { useNextTheme as useTheme };
