"use client";
import { useEffect } from "react";

/** Remembers that this browser opened the latest week, so the sidebar's NEW badge goes away. */
export function WeeklySeen({ week, latest }: { week: string; latest: string }) {
  useEffect(() => {
    if (week !== latest) return;
    try {
      localStorage.setItem("weekly-seen", latest);
      window.dispatchEvent(new Event("weekly-seen"));
    } catch {
      /* private mode: badge just stays */
    }
  }, [week, latest]);
  return null;
}
