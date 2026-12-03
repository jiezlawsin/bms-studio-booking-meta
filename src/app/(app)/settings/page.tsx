import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { hasPermission } from "@/lib/require-permission";
import { SettingsClient } from "./SettingsClient";

export const metadata = { title: "Settings · ANINAG" };

export default async function SettingsPage() {
  const session = await getServerSession(authOptions);
  if (!hasPermission(session, "inbox.manage_settings")) redirect("/inbox");
  return <SettingsClient />;
}
