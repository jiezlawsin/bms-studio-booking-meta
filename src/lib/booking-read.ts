import { prisma } from "./prisma";

/**
 * Read-only access to studio-booking data, through the views created by
 * docs/database-setup.sql. The meta_app role can only SELECT these views; there is no code path
 * here (or anywhere in this app) that writes to the booking app's tables.
 */

export interface StaffAuthRow {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  passwordHash: string | null;
  status: string;
  roleId: string;
  roleName: string;
  sessionMaxAgeSeconds: number | null;
}

export async function findStaffForLogin(email: string): Promise<StaffAuthRow | null> {
  const rows = await prisma.$queryRaw<StaffAuthRow[]>`
    SELECT id, email, name, "avatarUrl", "passwordHash", status, "roleId", "roleName", "sessionMaxAgeSeconds"
    FROM meta.booking_staff_auth WHERE lower(email) = lower(${email}) LIMIT 1`;
  return rows[0] ?? null;
}

export interface StaffRow {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  status: string;
  roleId: string;
}

export async function findStaffById(id: string): Promise<StaffRow | null> {
  const rows = await prisma.$queryRaw<StaffRow[]>`
    SELECT id, email, name, "avatarUrl", status, "roleId" FROM meta.booking_staff WHERE id = ${id} LIMIT 1`;
  return rows[0] ?? null;
}

export async function listActiveStaff(): Promise<StaffRow[]> {
  return prisma.$queryRaw<StaffRow[]>`
    SELECT id, email, name, "avatarUrl", status, "roleId" FROM meta.booking_staff
    WHERE status = 'active' ORDER BY coalesce(name, email)`;
}

export async function rolePermissions(roleId: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ permission: string }[]>`
    SELECT permission FROM meta.booking_role_permissions WHERE "roleId" = ${roleId}`;
  return rows.map((r) => r.permission);
}

export interface BookingSummary {
  id: string;
  referenceCode: string;
  status: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  sessionDate: Date;
  startTime: Date;
  packageName: string;
  totalAmount: string;
  amountPaid: string;
}

/** Bookings whose email or phone a staff member has confirmed for this contact. */
export async function bookingsForContact(email: string | null, phone: string | null): Promise<BookingSummary[]> {
  if (!email && !phone) return [];
  const digits = phone ? phone.replace(/\D/g, "").slice(-10) : null;
  return prisma.$queryRaw<BookingSummary[]>`
    SELECT id, "referenceCode", status, "clientName", "clientEmail", "clientPhone", "sessionDate", "startTime",
           "packageName", "totalAmount"::text AS "totalAmount", "amountPaid"::text AS "amountPaid"
    FROM meta.booking_bookings
    WHERE "isArchived" = false
      AND ((${email}::text IS NOT NULL AND lower("clientEmail") = lower(${email}))
        OR (${digits}::text IS NOT NULL AND right(regexp_replace("clientPhone", '\\D', '', 'g'), 10) = ${digits}))
    ORDER BY "sessionDate" DESC LIMIT 10`;
}
