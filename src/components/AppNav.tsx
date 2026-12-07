"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { Activity, BarChart3, BellRing, CalendarDays, Columns3, Inbox, Link2, LogOut, Megaphone, Settings, Timer } from "lucide-react";
import { cn } from "@/lib/utils";
import { ThemeSwitch } from "./ThemeSwitch";
import { lastCompleteWeek } from "@/lib/weekly/week";

/**
 * The dark rail (dark in both themes). Six modules, the inbox first: Inbox, Reply times, Leads,
 * Ads (Meta), Booking matches, Analytics, Weekly; admin pages below.
 */
export function AppNav({ name, canManage, canMarketing, canMatch }: { name: string; canManage: boolean; canMarketing: boolean; canMatch: boolean }) {
  const path = usePathname();
  // Booking matches badge: booked chats with no booking + bookings with no chat (2 counts, cached 60s).
  const [toMatch, setToMatch] = useState(0);
  useEffect(() => {
    if (!canMatch) return;
    let live = true;
    const load = () =>
      fetch("/api/matches/counts", { cache: path.startsWith("/matches") ? "no-store" : "default" })
        .then((r) => (r.ok ? r.json() : null))
        .then((c) => live && c && setToMatch(c.bookedNoBooking + c.bookingsNoChat))
        .catch(() => {});
    void load();
    window.addEventListener("matches-changed", load);
    return () => {
      live = false;
      window.removeEventListener("matches-changed", load);
    };
  }, [canMatch, path]);
  // Follow-ups badge: shoot date today or follow-up due, not followed up yet (1 count, cached 60s).
  const [toFollow, setToFollow] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/leads/follow-ups/count", { cache: path.startsWith("/follow-ups") ? "no-store" : "default" })
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => live && c && setToFollow(c.count))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [path]);
  // Weekly: "NEW" until this browser has opened the latest complete week (localStorage, no DB).
  const [weeklyNew, setWeeklyNew] = useState(false);
  useEffect(() => {
    if (!canMarketing) return;
    const check = () => {
      try {
        setWeeklyNew(localStorage.getItem("weekly-seen") !== lastCompleteWeek());
      } catch {
        setWeeklyNew(false);
      }
    };
    check();
    window.addEventListener("weekly-seen", check);
    return () => window.removeEventListener("weekly-seen", check);
  }, [canMarketing]);
  const main = [
    { href: "/inbox", label: "Inbox", icon: Inbox, show: true },
    { href: "/sla", label: "Reply times", icon: Timer, show: canManage },
    { href: "/leads", label: "Leads", icon: Columns3, show: true },
    { href: "/follow-ups", label: "Follow-ups", icon: BellRing, show: true },
    { href: "/marketing", label: "Ads (Meta)", icon: Megaphone, show: canMarketing },
    { href: "/matches", label: "Booking matches", icon: Link2, show: canMatch },
    { href: "/analytics", label: "Analytics", icon: BarChart3, show: canMarketing },
    { href: "/weekly", label: "Weekly", icon: CalendarDays, show: canMarketing },
  ].filter((i) => i.show);
  const admin = [
    { href: "/settings", label: "Settings", icon: Settings, show: canManage },
    { href: "/health", label: "Integration health", icon: Activity, show: canManage },
  ].filter((i) => i.show);
  const initials = name.split(/[\s@.]+/).filter(Boolean).map((p) => p[0]).join("").slice(0, 2).toUpperCase();

  const item = ({ href, label, icon: Icon }: (typeof main)[number]) => {
    const on = path.startsWith(href);
    const badge = href === "/matches" && toMatch > 0 ? toMatch : href === "/follow-ups" && toFollow > 0 ? toFollow : 0;
    const isNew = href === "/weekly" && weeklyNew;
    return (
      <Link
        key={href}
        href={href}
        title={label}
        className={cn(
          "flex items-center justify-center gap-2.5 rounded-[10px] px-2.5 py-2 text-sm font-medium text-rail-text transition duration-200 hover:bg-rail-hover hover:text-white md:justify-start md:hover:translate-x-0.5",
          on && "bg-rail-active text-white shadow-[inset_2px_0_0_#f08a3a]"
        )}
      >
        <span className="relative shrink-0">
          <Icon className="h-4 w-4" />
          {(badge > 0 || isNew) && <span className="absolute -right-1.5 -top-1.5 h-2 w-2 rounded-full bg-[#f08a3a] md:hidden" />}
        </span>
        <span className="hidden md:inline">{label}</span>
        {badge > 0 && (
          <span className="ml-auto hidden rounded-full bg-[#f08a3a] px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-[#1b0f06] md:inline" title={href === "/follow-ups" ? "To follow up today" : "Booked chats with no booking + bookings with no chat"}>
            {badge > 999 ? "999+" : badge}
          </span>
        )}
        {isNew && (
          <span className="ml-auto hidden rounded-full bg-[#f08a3a] px-1.5 py-0.5 font-mono text-[9px] font-bold leading-none text-[#1b0f06] md:inline" title="A new week is ready">
            NEW
          </span>
        )}
      </Link>
    );
  };

  return (
    <nav className="flex h-full w-14 shrink-0 flex-col gap-0.5 border-r border-rail-line bg-rail px-2 py-4 md:w-[196px] md:px-3">
      <div className="mb-1 hidden px-2 text-lg font-extrabold tracking-tight text-[#f5ece2] md:block">
        ANINAG<span className="text-[#f08a3a]">.</span> Inbox
      </div>
      <div className="mb-3 hidden px-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#7d7168] md:block">Front desk</div>
      <div className="mb-3 flex justify-center md:hidden">
        <span className="text-lg font-extrabold text-[#f08a3a]">A.</span>
      </div>
      {main.map(item)}
      {admin.length > 0 && <div className="hidden px-2 pb-1.5 pt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-[#5f554e] md:block">Admin</div>}
      {admin.length > 0 && <div className="my-2 h-px bg-rail-line md:hidden" />}
      {admin.map(item)}
      <div className="mt-auto" />
      <ThemeSwitch />
      <div className="mt-2 hidden items-center gap-2 px-2 py-1.5 text-xs text-[#a89c90] md:flex">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#2a2320] font-mono text-[10px] text-[#e3d6c8]">{initials || "?"}</span>
        <span className="truncate">{name}</span>
      </div>
      <button
        onClick={() => signOut({ callbackUrl: "/login" })}
        title="Sign out"
        className="flex items-center justify-center gap-2.5 rounded-[10px] px-2.5 py-2 text-sm text-rail-text transition hover:bg-rail-hover hover:text-white md:justify-start"
      >
        <LogOut className="h-4 w-4" />
        <span className="hidden md:inline">Sign out</span>
      </button>
    </nav>
  );
}
