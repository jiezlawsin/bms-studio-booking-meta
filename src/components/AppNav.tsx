"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { Activity, BarChart3, Inbox, Link2, LogOut, Settings, Timer } from "lucide-react";
import { cn } from "@/lib/utils";
import { ThemeSwitch } from "./ThemeSwitch";

export function AppNav({ name, canManage, canMarketing, canMatch }: { name: string; canManage: boolean; canMarketing: boolean; canMatch: boolean }) {
  const path = usePathname();
  const items = [
    { href: "/inbox", label: "Inbox", icon: Inbox, show: true },
    { href: "/sla", label: "Reply times", icon: Timer, show: canManage },
    { href: "/marketing", label: "Ads (Meta)", icon: BarChart3, show: canMarketing },
    { href: "/matches", label: "Booking matches", icon: Link2, show: canMatch },
    { href: "/settings", label: "Settings", icon: Settings, show: canManage },
    { href: "/health", label: "Integration health", icon: Activity, show: canManage },
  ].filter((i) => i.show);
  return (
    <nav className="flex h-full w-14 flex-col items-center gap-1 border-r border-stone-200 bg-stone-900 py-3 text-stone-300 dark:border-stone-800 md:w-52 md:items-stretch md:px-3">
      <div className="mb-4 hidden px-2 text-sm font-semibold tracking-wide text-white md:block">ANINAG Inbox</div>
      {items.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          title={label}
          className={cn(
            "flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-stone-800 hover:text-white",
            path.startsWith(href) && "bg-stone-800 text-white"
          )}
        >
          <Icon className="h-4 w-4 shrink-0" />
          <span className="hidden md:inline">{label}</span>
        </Link>
      ))}
      <div className="mt-auto" />
      <ThemeSwitch />
      <div className="hidden truncate px-2 pb-2 pt-1 text-xs text-stone-400 md:block">{name}</div>
      <button
        onClick={() => signOut({ callbackUrl: "/login" })}
        title="Sign out"
        className="flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-stone-800 hover:text-white"
      >
        <LogOut className="h-4 w-4" />
        <span className="hidden md:inline">Sign out</span>
      </button>
    </nav>
  );
}
