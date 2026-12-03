import { withAuth } from "next-auth/middleware";

export default withAuth({ pages: { signIn: "/login" } });

// Everything except sign-in, the public privacy/data-deletion pages, NextAuth, Meta callbacks, crons and static files.
export const config = {
  matcher: ["/((?!login|privacy|data-deletion|api/meta|api/auth|api/webhooks|api/cron|_next/static|_next/image|favicon.ico).*)"],
};
