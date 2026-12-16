"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  THEME_STORAGE_KEY,
  type ResolvedTheme,
  type ThemePreference,
} from "@/libs/Theme";

export { THEME_STORAGE_KEY, type ResolvedTheme, type ThemePreference };

interface ThemeContextValue {
  preference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setPreference: (next: ThemePreference) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function isValidPreference(value: string | null): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || !window.matchMedia) {
    return "dark";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function readStoredPreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidPreference(raw) ? raw : "system";
  } catch {
    return "system";
  }
}

function resolveTheme(preference: ThemePreference): ResolvedTheme {
  return preference === "system" ? getSystemTheme() : preference;
}

function syncDocumentTheme(
  preference: ThemePreference,
  resolved: ResolvedTheme
) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.dataset.themePreference = preference;
  root.style.colorScheme = resolved;

  const themeColor = resolved === "light" ? "#ffffff" : "#0c1014";
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  metas.forEach((meta) => {
    const media = meta.getAttribute("media");
    if (!media) {
      meta.setAttribute("content", themeColor);
    }
  });
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>("system");
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>("dark");

  useEffect(() => {
    const initialPref = readStoredPreference();
    const initialResolved = resolveTheme(initialPref);
    setPreferenceState(initialPref);
    setResolvedTheme(initialResolved);
    syncDocumentTheme(initialPref, initialResolved);

    if (typeof window === "undefined" || !window.matchMedia) return;
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

    const handleSystemChange = () => {
      const latestPref = readStoredPreference();
      if (latestPref === "system") {
        const nextResolved = getSystemTheme();
        setResolvedTheme(nextResolved);
        syncDocumentTheme("system", nextResolved);
      }
    };

    const handleStorageChange = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      const nextPref = isValidPreference(event.newValue)
        ? event.newValue
        : "system";
      const nextResolved = resolveTheme(nextPref);
      setPreferenceState(nextPref);
      setResolvedTheme(nextResolved);
      syncDocumentTheme(nextPref, nextResolved);
    };

    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", handleSystemChange);
    } else if (typeof mediaQuery.addListener === "function") {
      mediaQuery.addListener(handleSystemChange);
    }
    window.addEventListener("storage", handleStorageChange);

    return () => {
      if (typeof mediaQuery.removeEventListener === "function") {
        mediaQuery.removeEventListener("change", handleSystemChange);
      } else if (typeof mediaQuery.removeListener === "function") {
        mediaQuery.removeListener(handleSystemChange);
      }
      window.removeEventListener("storage", handleStorageChange);
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    const nextResolved = resolveTheme(next);
    setPreferenceState(next);
    setResolvedTheme(nextResolved);
    try {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      }
    } catch {
      // Ignore storage quota / private-mode write errors
    }
    syncDocumentTheme(next, nextResolved);
  }, []);

  const toggleTheme = useCallback(() => {
    setPreference(resolvedTheme === "dark" ? "light" : "dark");
  }, [resolvedTheme, setPreference]);

  const value = useMemo(
    () => ({
      preference,
      resolvedTheme,
      setPreference,
      toggleTheme,
    }),
    [preference, resolvedTheme, setPreference, toggleTheme]
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      preference: "system",
      resolvedTheme: "dark",
      setPreference: () => {},
      toggleTheme: () => {},
    };
  }
  return ctx;
}
