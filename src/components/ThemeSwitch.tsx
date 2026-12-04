"use client";
import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

type Theme = "system" | "light" | "dark";
const KEY = "admin-theme"; // same key the root layout's no-flash script reads
const NEXT: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };
const LABEL: Record<Theme, string> = { system: "Theme: system", light: "Theme: light", dark: "Theme: dark" };

function apply(t: Theme) {
  const dark = t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

/** Light / dark / follow the device. Remembered per browser. */
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved === "light" || saved === "dark") setTheme(saved);
    } catch {}
  }, []);
  useEffect(() => {
    apply(theme);
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => apply("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [theme]);

  function cycle() {
    const next = NEXT[theme];
    setTheme(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {}
  }
  const Icon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
  return (
    <button onClick={cycle} title={`${LABEL[theme]} (click to change)`} aria-label={LABEL[theme]} className="flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-stone-800 hover:text-white">
      <Icon className="h-4 w-4 shrink-0" />
      <span className="hidden md:inline">{theme === "dark" ? "Dark" : theme === "light" ? "Light" : "System"} theme</span>
    </button>
  );
}
