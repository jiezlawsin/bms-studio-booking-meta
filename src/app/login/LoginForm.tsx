"use client";
import { useState } from "react";
import { signIn } from "next-auth/react";

const MESSAGES: Record<string, string> = {
  CredentialsSignin: "Wrong email or password, or your role doesn't have inbox access.",
  AccessDenied: "Your role doesn't have inbox access. Ask the owner to add it in the booking app's Roles page.",
};

export function LoginForm({ error, callbackUrl }: { error?: string; callbackUrl?: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(error ? MESSAGES[error] ?? "Sign-in failed." : "");

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setMessage("");
    const res = await signIn("credentials", {
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
      redirect: false,
    });
    setBusy(false);
    if (res?.ok) window.location.href = callbackUrl && callbackUrl.startsWith("/") ? callbackUrl : "/inbox";
    else setMessage(MESSAGES[res?.error ?? ""] ?? MESSAGES.CredentialsSignin);
  }

  const input = "mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-stone-500 dark:border-stone-700 dark:bg-stone-950";
  return (
    <form onSubmit={onSubmit} className="mt-5 space-y-3">
      <label className="block text-sm">
        Email
        <input name="email" type="email" autoComplete="email" required className={input} />
      </label>
      <label className="block text-sm">
        Password
        <input name="password" type="password" autoComplete="current-password" required className={input} />
      </label>
      {message && <p className="text-sm text-red-600">{message}</p>}
      <button disabled={busy} className="w-full rounded-md bg-stone-900 py-2 text-sm font-medium text-white disabled:opacity-60 dark:bg-stone-100 dark:text-stone-900">
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
