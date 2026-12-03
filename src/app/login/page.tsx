import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in · ANINAG Inbox" };

export default function LoginPage({ searchParams }: { searchParams: { error?: string; callbackUrl?: string } }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-rail px-4">
      <div className="w-full max-w-sm animate-rise-in rounded-3xl border border-rail-line bg-panel p-7 shadow-lift">
        <div className="text-[18px] font-extrabold leading-none tracking-tighter">
          ANINAG<span className="text-accent">.</span> <span className="text-muted">Inbox</span>
        </div>
        <p className="lbl mt-2">Sign in with your studio booking account</p>
        <LoginForm error={searchParams.error} callbackUrl={searchParams.callbackUrl} />
      </div>
    </div>
  );
}
