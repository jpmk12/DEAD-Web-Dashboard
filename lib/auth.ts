import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { isAllowedEmail } from "./allowlist";
import { createSharedRefresher } from "./sharedRefresh";

// Refresh the Google access token directly against the OAuth token endpoint.
// Done as a plain fetch (rather than google-auth-library's deprecated
// refreshAccessToken()) so it's library-version-proof and surfaces Google's
// actual error code — notably "invalid_grant", which means the refresh token
// was revoked/expired and the user must re-consent (sign in again).
async function refreshAccessToken(refreshToken: string) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
    // Every request of a page load waits on this; a hung token endpoint must
    // not hold them all (2026-11-24, the load-time review).
    signal: AbortSignal.timeout(8_000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string; expires_in?: number; refresh_token?: string;
    error?: string; error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error ? `${data.error}: ${data.error_description ?? ""}` : `refresh HTTP ${res.status}`);
  }
  return {
    accessToken: data.access_token,
    accessTokenExpires: Date.now() + (data.expires_in ?? 3600) * 1000,
    // Google normally omits a new refresh token on refresh — keep the old one.
    refreshToken: data.refresh_token ?? refreshToken,
  };
}

// Concurrent requests carrying the same expired token share one refresh, and
// the result is reused until 5 min before it expires (lib/sharedRefresh.ts).
const sharedRefresh = createSharedRefresher(refreshAccessToken);

/** A fresh Google access token from a stored refresh token (the daily
 *  snapshot's scheduled send, which runs with no browser session). Throws
 *  Google's own error — "invalid_grant: …" means the sign-in was revoked or
 *  expired and the user must sign in again. */
export function refreshGoogleToken(refreshToken: string) {
  return sharedRefresh(refreshToken);
}

/** The signed-in user's Google refresh token, read from the session cookie
 *  of THIS request (the session object never carries it to route code).
 *  Tries the secure cookie name first (production, https), then the plain
 *  one. Null when absent. Server-only; never send it to a client. */
export async function readRefreshToken(req: Request): Promise<string | null> {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) return null;
  const { getToken } = await import("@auth/core/jwt");
  for (const secureCookie of [true, false]) {
    try {
      const t = await getToken({ req, secret, secureCookie });
      const r = (t as { refreshToken?: unknown } | null)?.refreshToken;
      if (typeof r === "string" && r) return r;
    } catch { /* try the other cookie name */ }
  }
  return null;
}

export const { auth, handlers, signIn, signOut } = NextAuth({
  // Required in production behind a managed proxy (GoDaddy): Auth.js otherwise
  // rejects the forwarded host with UntrustedHost and 500s every auth route.
  trustHost: true,
  // Custom App Router sign-in page (next-auth's built-in page 404s on this host).
  // Route errors there too so the error code is shown on-screen (logs aren't reliable here).
  pages: { signIn: "/login", error: "/login" },
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      authorization: {
        params: {
          scope:
            "openid email profile https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/tasks",
          access_type: "offline",
          // DEFAULT = force the account chooser. A bare `consent` let Google
          // pick the browser's ACTIVE account, which after connecting a second
          // Gmail is the second Gmail — so a weekly re-sign-in silently made
          // the secondary the primary ("it switched accounts"). The sign-in
          // form overrides this per call with `login_hint` + `consent` when it
          // knows which account is the primary (lib/primaryHint.ts); either
          // way Google never chooses for us.
          prompt: "select_account consent",
        },
      },
    }),
  ],
  session: { strategy: "jwt" },
  callbacks: {
    async signIn({ profile }) {
      // Owner + the small crew allowlist (ALLOWED_EMAILS, comma-separated).
      // Case-insensitive; no owner configured -> nobody signs in.
      return isAllowedEmail(profile?.email, process.env.OWNER_EMAIL, process.env.ALLOWED_EMAILS);
    },
    async jwt({ token, account }) {
      // The allowlist is re-checked on EVERY turn, not only at sign-in: a
      // 30-day JWT would otherwise keep a removed crew address working until
      // it expired (code review 2026-10-07). Refusing here drops the Google
      // token, so every route 401s and the session banner asks to sign in.
      if (!isAllowedEmail(token.email, process.env.OWNER_EMAIL, process.env.ALLOWED_EMAILS)) {
        return { ...token, accessToken: undefined, refreshToken: undefined, error: "RefreshAccessTokenError" };
      }
      // Fresh sign-in: capture the tokens and clear any prior error.
      if (account) {
        return {
          ...token,
          accessToken: account.access_token,
          refreshToken: account.refresh_token,
          accessTokenExpires: account.expires_at
            ? account.expires_at * 1000
            : Date.now() + 3600 * 1000,
          error: undefined,
        };
      }
      // Still valid — refresh 5 min early so a token never expires mid-request.
      if (token.accessTokenExpires && Date.now() < token.accessTokenExpires - 5 * 60 * 1000) {
        return token;
      }
      // Needs refreshing. With no refresh token we can't recover — make it
      // explicit (drop the stale access token + flag) so the UI prompts a
      // re-sign-in instead of silently 401-ing every API route.
      if (!token.refreshToken) {
        return { ...token, accessToken: undefined, error: "RefreshAccessTokenError" };
      }
      try {
        const refreshed = await sharedRefresh(token.refreshToken);
        return { ...token, ...refreshed, error: undefined };
      } catch (err) {
        console.error("Google token refresh failed:", err instanceof Error ? err.message : err);
        return { ...token, accessToken: undefined, error: "RefreshAccessTokenError" };
      }
    },
    async session({ session, token }) {
      if (token.error === "RefreshAccessTokenError") {
        session.accessToken = undefined;
        session.error = "RefreshAccessTokenError";
      } else {
        session.accessToken = token.accessToken;
      }
      return session;
    },
  },
});
