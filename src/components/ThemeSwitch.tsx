"use client";
import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

type Theme = "system" | "light" | "dark";
const KEY = "admin-theme"; // same key the root layout's no-flash script reads
const NEXT: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };
const OPTIONS: { t: Theme; label: string }[] = [
  { t: "system", label: "Auto" },
  { t: "light", label: "Light" },
  { t: "dark", label: "Dark" },
];

function apply(t: Theme) {
  const dark = t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

/** Auto / light / dark. Remembered per browser. Segmented on wide screens, one icon button when the rail is narrow. */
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

  function choose(next: Theme) {
    setTheme(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {}
  }
  const Icon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
  return (
    <>
      <button
        onClick={() => choose(NEXT[theme])}
        title={`Theme: ${theme} (click to change)`}
        aria-label={`Theme: ${theme}`}
        className="flex items-center justify-center rounded-[10px] p-2 text-rail-text transition hover:bg-rail-hover hover:text-white md:hidden"
      >
        <Icon className="h-4 w-4" />
      </button>
      <div className="mx-1 hidden gap-0.5 rounded-full bg-rail-hover p-[3px] md:flex" role="radiogroup" aria-label="Theme">
        {OPTIONS.map((o) => (
          <button
            key={o.t}
            role="radio"
            aria-checked={theme === o.t}
            onClick={() => choose(o.t)}
            className={cn(
              "flex-1 rounded-full py-1.5 font-mono text-[10px] uppercase tracking-[0.1em] transition",
              theme === o.t ? "bg-[#efe7dd] text-[#1b1513]" : "text-[#a89c90] hover:text-white"
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </>
  );
}
