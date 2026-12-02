"use client";
import { SessionProvider as Provider } from "next-auth/react";

/** No session polling (same choice as studio-booking): permissions are re-checked server-side. */
export function SessionProvider({ children }: { children: React.ReactNode }) {
  return <Provider refetchOnWindowFocus={false}>{children}</Provider>;
}
