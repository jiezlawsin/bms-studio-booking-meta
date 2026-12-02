export type SenderKind = "customer" | "staff" | "business_suite" | "automated";

/**
 * Who sent a message. Echoes are the business's own outgoing messages; the app id tells our
 * app's sends apart from replies typed in Business Suite / the Instagram app and from Meta's
 * automated replies. Only `staff` and `business_suite` count as a human response for SLA.
 */
export function classifySender(
  e: { isEcho: boolean; appId?: string },
  ourAppId: string,
  automatedAppIds: string[]
): SenderKind {
  if (!e.isEcho) return "customer";
  if (e.appId && ourAppId && e.appId === ourAppId) return "staff";
  if (e.appId && automatedAppIds.includes(e.appId)) return "automated";
  return "business_suite";
}

export function isHumanResponse(kind: SenderKind): boolean {
  return kind === "staff" || kind === "business_suite";
}
