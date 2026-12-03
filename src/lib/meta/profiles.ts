import { prisma } from "@/lib/prisma";
import { logWarn } from "@/lib/logger";
import { graphRequest } from "./graph-client";
import { contactPhotoPath, copyImage } from "@/lib/media-store";

/**
 * Fetches a customer's display name and picture once per contact (best effort). Meta only returns
 * these for people who have messaged the Page/account; failures leave the contact nameless and
 * are retried on their next message.
 */
export async function refreshContactProfile(contactId: string): Promise<void> {
  const contact = await prisma.metaContact.findUnique({ where: { id: contactId } });
  if (!contact || contact.profileFetchedAt) return;
  try {
    if (contact.platform === "messenger") {
      const { data } = await graphRequest<{ first_name?: string; last_name?: string; profile_pic?: string }>(contact.platformUserId, {
        params: { fields: "first_name,last_name,profile_pic" },
        maxRetries: 0,
        timeoutMs: 4000,
      });
      const name = [data.first_name, data.last_name].filter(Boolean).join(" ") || null;
      await prisma.metaContact.update({ where: { id: contactId }, data: { name, profilePicUrl: data.profile_pic ?? null, profileFetchedAt: new Date() } });
      await savePhoto(contactId, data.profile_pic);
    } else {
      const { data } = await graphRequest<{ name?: string; username?: string; profile_pic?: string }>(contact.platformUserId, {
        params: { fields: "name,username,profile_pic" },
        maxRetries: 0,
        timeoutMs: 4000,
      });
      await prisma.metaContact.update({
        where: { id: contactId },
        data: { name: data.name ?? null, username: data.username ?? null, profilePicUrl: data.profile_pic ?? null, profileFetchedAt: new Date() },
      });
      await savePhoto(contactId, data.profile_pic);
    }
  } catch (e) {
    logWarn("profile fetch failed", { contactId, error: String(e) });
  }
}

/** Keeps our own small copy of the profile photo (Meta's link expires). Best effort. */
async function savePhoto(contactId: string, url: string | undefined): Promise<void> {
  if (!url) return;
  if (await copyImage(url, contactPhotoPath(contactId))) {
    await prisma.metaContact.update({ where: { id: contactId }, data: { photoPath: contactPhotoPath(contactId) } });
  }
}
