// A Google refresh token kept at rest for the daily snapshot's scheduled send
// (server-only). Encrypted with a key derived (HKDF-SHA256) from the auth
// secret for THIS purpose only, so it is unreadable in the database and a
// different key from the session cookie or the secondary-Gmail cookie.
// Held only while the daily send is on; turning it off deletes it.

import { EncryptJWT, jwtDecrypt } from "jose";
import { hkdfSync } from "crypto";

function key(): Uint8Array {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("auth secret is not set");
  return new Uint8Array(hkdfSync("sha256", secret, "dead-snapshot-vault-salt-v1", "snapshot-refresh-token-v1", 32));
}

export async function sealRefreshToken(refreshToken: string, email: string): Promise<string> {
  return new EncryptJWT({ rt: refreshToken, em: email })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuedAt()
    .encrypt(key());
}

/** The token, only when it was sealed for this same account. */
export async function openRefreshToken(sealed: string, email: string): Promise<string | null> {
  try {
    const { payload } = await jwtDecrypt(sealed, key());
    if (payload.em !== email || typeof payload.rt !== "string" || !payload.rt) return null;
    return payload.rt;
  } catch {
    return null;
  }
}
