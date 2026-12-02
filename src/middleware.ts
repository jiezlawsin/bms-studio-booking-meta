import { withAuth } from "next-auth/middleware";

export default withAuth({ pages: { signIn: "/login" } });

// Everything except sign-in, NextAuth itself, the Meta webhook, crons and static files.
export const config = {
  matcher: ["/((?!login|api/auth|api/webhooks|api/cron|_next/static|_next/image|favicon.ico).*)"],
};
