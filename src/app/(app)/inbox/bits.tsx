import { cn } from "@/lib/utils";
import type { Platform } from "./types";

export function Avatar({ name, src, size = 36 }: { name: string | null; src: string | null; size?: number }) {
  const initials = (name ?? "?").replace(/^@/, "").split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-stone-200 text-xs font-semibold text-stone-600 dark:bg-stone-800 dark:text-stone-300" style={{ width: size, height: size }}>
      {initials || "?"}
    </span>
  );
}

export function PlatformBadge({ platform, className }: { platform: Platform; className?: string }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded px-1 text-[10px] font-semibold uppercase tracking-wide",
        platform === "messenger" ? "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300" : "bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300",
        className
      )}
      title={platform === "messenger" ? "Facebook Messenger" : "Instagram"}
    >
      {platform === "messenger" ? "FB" : "IG"}
    </span>
  );
}

export const STATUS_STYLE: Record<string, string> = {
  open: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  pending: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  resolved: "bg-stone-200 text-stone-600 dark:bg-stone-800 dark:text-stone-300",
};
