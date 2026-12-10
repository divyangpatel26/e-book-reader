"use client";
import { useTheme } from "next-themes";
import { useEffect, useRef } from "react";
import { usePreferences } from "@/lib/client/hooks";

/** Applies the theme stored in the user's synced preferences (so it follows them across devices). */
export function ThemeSync() {
  const { data } = usePreferences();
  const { setTheme } = useTheme();
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (data?.theme && applied.current !== data.theme) {
      applied.current = data.theme;
      setTheme(data.theme);
    }
  }, [data?.theme, setTheme]);
  return null;
}
