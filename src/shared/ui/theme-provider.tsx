"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type SpaceTheme = "day" | "night";

const THEME_KEY = "evanthe_theme";

interface ThemeContextValue {
  theme: SpaceTheme;
  dark: boolean;
  setTheme: (next: SpaceTheme) => void;
  toggleDark: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "day",
  dark: false,
  setTheme: () => {},
  toggleDark: () => {},
});

function persistTheme(next: SpaceTheme) {
  try {
    document.documentElement.dataset.theme = next;
    const store = (window as Window & {
      cookieStore?: { set: (opts: { name: string; value: string; path: string; expires: number; sameSite: string }) => Promise<void> };
    }).cookieStore;
    if (store) {
      void store.set({
        name: THEME_KEY,
        value: next,
        path: "/",
        expires: Date.now() + 31536000 * 1000,
        sameSite: "lax",
      });
    } else {
      // biome-ignore lint/suspicious/noDocumentCookie: fallback when Cookie Store API is unavailable
      document.cookie = `${THEME_KEY}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
    }
    window.localStorage.setItem(THEME_KEY, next);
  } catch {
    // Ignore storage/cookie restrictions in sandboxed environments
  }
}

export function ThemeProvider({
  initialTheme,
  children,
}: {
  initialTheme: SpaceTheme | null;
  children: React.ReactNode;
}) {
  const [theme, setThemeState] = useState<SpaceTheme>(initialTheme ?? "day");

  useEffect(() => {
    // Respect explicit SSR cookie first; otherwise fall back to localStorage or OS preference.
    if (initialTheme) {
      document.documentElement.dataset.theme = initialTheme;
      return;
    }
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved === "night" || saved === "day") {
        setThemeState(saved);
        document.documentElement.dataset.theme = saved;
        return;
      }
      if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
        setThemeState("night");
        document.documentElement.dataset.theme = "night";
      }
    } catch {
      // Fallback to default day theme
    }
  }, [initialTheme]);

  const setTheme = useCallback((next: SpaceTheme) => {
    setThemeState(next);
    persistTheme(next);
  }, []);

  const toggleDark = useCallback(() => {
    setThemeState((prev) => {
      const next: SpaceTheme = prev === "night" ? "day" : "night";
      persistTheme(next);
      return next;
    });
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      dark: theme === "night",
      setTheme,
      toggleDark,
    }),
    [theme, setTheme, toggleDark],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useSpaceTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
