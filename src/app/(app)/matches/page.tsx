import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { hasPermission } from "@/lib/require-permission";
import { MatchesClient } from "./MatchesClient";

export const metadata = { title: "Booking matches · ANINAG" };
export const dynamic = "force-dynamic";

export default async function MatchesPage() {
  const session = await getServerSession(authOptions);
  if (!hasPermission(session, "inbox.view_all")) redirect("/inbox");
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
        <MatchesClient canAct={hasPermission(session, "inbox.reply")} />
      </div>
    </div>
  );
}
