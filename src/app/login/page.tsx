import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in · ANINAG Inbox" };

export default function LoginPage({ searchParams }: { searchParams: { error?: string; callbackUrl?: string } }) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-xl border border-stone-200 bg-white p-6 shadow-sm dark:border-stone-800 dark:bg-stone-900">
        <h1 className="text-lg font-semibold">ANINAG Inbox</h1>
        <p className="mt-1 text-sm text-stone-500">Sign in with your studio booking account.</p>
        <LoginForm error={searchParams.error} callbackUrl={searchParams.callbackUrl} />
      </div>
    </div>
  );
}
