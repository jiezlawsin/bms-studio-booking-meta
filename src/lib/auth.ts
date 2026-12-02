import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { findStaffById, findStaffForLogin, rolePermissions } from "./booking-read";
import { resolveInboxPermissions, type InboxPermission } from "./permissions";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      email?: string | null;
      name?: string | null;
      avatarUrl?: string | null;
      roleName?: string;
      permissions: InboxPermission[];
      status?: string;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    roleName?: string;
  }
}

const DEFAULT_SESSION_SECONDS = 12 * 60 * 60;
const MAX_SESSION_SECONDS = 30 * 24 * 60 * 60;

/**
 * Staff sign in with their studio-booking email and password. Same accounts and roles, separate
 * session (single sign-on across both apps is planned later). Permissions are re-read on every
 * session read, so deactivating a user or editing a role in the booking app applies here on
 * their next request.
 */
export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: { email: { label: "Email", type: "email" }, password: { label: "Password", type: "password" } },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;
        const staff = await findStaffForLogin(credentials.email.trim());
        if (!staff || staff.status !== "active" || !staff.passwordHash) return null;
        if (!(await bcrypt.compare(credentials.password, staff.passwordHash))) return null;
        const perms = resolveInboxPermissions(await rolePermissions(staff.roleId));
        if (!perms.includes("inbox.view")) return null;
        const maxAge = Math.min(staff.sessionMaxAgeSeconds ?? DEFAULT_SESSION_SECONDS, MAX_SESSION_SECONDS);
        return {
          id: staff.id,
          email: staff.email,
          name: staff.name ?? staff.email,
          roleName: staff.roleName,
          exp: Math.floor(Date.now() / 1000) + maxAge,
        } as never;
      },
    }),
  ],
  session: { strategy: "jwt", maxAge: MAX_SESSION_SECONDS },
  pages: { signIn: "/login" },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        const u = user as typeof user & { roleName?: string; exp?: number };
        token.id = u.id;
        token.roleName = u.roleName;
        if (u.exp) token.exp = u.exp;
      }
      return token;
    },
    async session({ session, token }) {
      session.user = { ...session.user, id: token.id, roleName: token.roleName, permissions: [], status: "deactivated" };
      try {
        const staff = await findStaffById(token.id);
        if (staff && staff.status === "active") {
          session.user.name = staff.name ?? staff.email;
          session.user.email = staff.email;
          session.user.avatarUrl = staff.avatarUrl;
          session.user.permissions = resolveInboxPermissions(await rolePermissions(staff.roleId));
          session.user.status = "active";
        }
      } catch {
        // DB unreachable: no permissions rather than stale ones.
      }
      return session;
    },
  },
};
