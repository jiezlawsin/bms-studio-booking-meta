import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { hasPermission } from "@/lib/require-permission";
import { HealthClient } from "./HealthClient";

export const metadata = { title: "Integration health · ANINAG" };

export default async function HealthPage({ searchParams }: { searchParams: { connect?: string; page?: string } }) {
  const session = await getServerSession(authOptions);
  if (!hasPermission(session, "inbox.manage_settings")) redirect("/inbox");
  return <HealthClient connect={searchParams.connect ?? null} connectedPage={searchParams.page ?? null} />;
}
