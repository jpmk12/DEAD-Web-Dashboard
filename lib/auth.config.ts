import type { NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";

// Edge-compatible auth config — no Node.js built-ins (googleapis etc.)
// Used only by middleware for session checking.
// Routes that verify a per-user capture token THEMSELVES (Authorization:
// Bearer xcap_…). The middleware lets a request carrying that header shape
// through to them without a session cookie — an outside timer or a capture
// sent from a browser without the dashboard's cookie has none. The route
// still refuses a token it cannot verify; nothing else is opened.
const BEARER_ROUTES = ["/api/snapshot/tick", "/api/alerts/check", "/api/osint/x-import", "/api/capture/"];

export const authConfig = {
  // Trust the proxy-forwarded host in production (GoDaddy managed proxy).
  trustHost: true,
  // Use our own App Router sign-in page instead of next-auth's built-in
  // /api/auth/signin page (which renders "NOT FOUND" on this platform).
  pages: { signIn: "/login", error: "/login" },
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
  ],
  callbacks: {
    authorized({ auth, request }) {
      const path = request.nextUrl.pathname;
      // Always allow the root (so the platform health check on / sees 200, not
      // a 307 redirect) and the login page (avoids an unauth redirect loop).
      // The root page itself renders the sign-in UI when there's no session.
      if (path === "/" || path === "/login") return true;
      if (BEARER_ROUTES.some((r) => (r.endsWith("/") ? path.startsWith(r) : path === r))
          && /^Bearer\s+xcap_/i.test(request.headers.get("authorization") ?? "")) return true;
      return !!auth?.user;
    },
  },
} satisfies NextAuthConfig;
