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

  const input = "field mt-1 w-full";
  return (
    <form onSubmit={onSubmit} className="mt-5 space-y-3">
      <label className="lbl block text-ink">
        Email
        <input name="email" type="email" autoComplete="email" required className={input} />
      </label>
      <label className="lbl block text-ink">
        Password
        <input name="password" type="password" autoComplete="current-password" required className={input} />
      </label>
      {message && <p className="text-sm text-danger">{message}</p>}
      <button disabled={busy} className="btn btn-accent w-full justify-center py-2.5 disabled:opacity-60">
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
