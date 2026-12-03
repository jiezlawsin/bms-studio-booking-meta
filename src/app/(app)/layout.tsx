import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { hasPermission } from "@/lib/require-permission";
import { AppNav } from "@/components/AppNav";
import { SessionProvider } from "@/components/SessionProvider";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session || !hasPermission(session, "inbox.view")) redirect("/login?error=AccessDenied");
  return (
    <SessionProvider>
      <div className="flex h-dvh overflow-hidden">
        <AppNav name={session.user.name ?? session.user.email ?? ""} canManage={hasPermission(session, "inbox.manage_settings")} canMarketing={hasPermission(session, "marketing.view")} canMatch={hasPermission(session, "inbox.view_all")} />
        <main className="min-w-0 flex-1 overflow-hidden bg-bg">{children}</main>
      </div>
    </SessionProvider>
  );
}
