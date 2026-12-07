// The daily snapshot's settings and send log (server-only). One row per
// user: the work address, when it was confirmed, the pending confirmation
// code (SHA-256 only — the code itself lives in the email and nowhere else),
// and the chosen sections. A changed address is unconfirmed until its own
// code is entered, so a typo can never send the picture to a stranger.

import { createHash, randomInt } from "crypto";
import type { RowDataPacket } from "mysql2";
import { getDb } from "./db";
import { sanitizeSections, type SnapshotSectionKey } from "./snapshotExport";

export const CODE_TTL_MS = 30 * 60 * 1000;
export const CODE_MAX_TRIES = 5;

export interface SnapshotSettings {
  toAddress: string | null;
  confirmed: boolean;
  confirmedAt: string | null;
  pending: boolean;
  sections: SnapshotSectionKey[];
}

export interface SnapshotSendRow { at: string; kind: string; ok: boolean; bytes: number | null; to: string | null; subject: string | null; error: string | null }

interface Row extends RowDataPacket {
  to_address: string | null; confirmed_at: Date | null; code_hash: string | null; code_expires: Date | null; code_tries: number; sections: unknown;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function row(email: string): Promise<Row | null> {
  const pool = await getDb();
  const [rows] = await pool.query<Row[]>("SELECT to_address, confirmed_at, code_hash, code_expires, code_tries, sections FROM snapshot_settings WHERE user_email = ?", [email]);
  return rows[0] ?? null;
}

export async function getSnapshotSettings(email: string): Promise<SnapshotSettings> {
  const r = await row(email);
  return {
    toAddress: r?.to_address ?? null,
    confirmed: !!r?.confirmed_at && !!r?.to_address,
    confirmedAt: r?.confirmed_at ? new Date(r.confirmed_at).toISOString() : null,
    pending: !!r?.code_hash && !!r?.code_expires && new Date(r.code_expires).getTime() > Date.now(),
    sections: sanitizeSections(typeof r?.sections === "string" ? JSON.parse(r.sections) : r?.sections),
  };
}

/** Set (or change) the address: it is unconfirmed until its code is entered. Returns the code to email. */
export async function setPendingAddress(email: string, to: string): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const pool = await getDb();
  await pool.execute(
    `INSERT INTO snapshot_settings (user_email, to_address, confirmed_at, code_hash, code_expires, code_tries, updated_at)
     VALUES (?, ?, NULL, ?, ?, 0, ?)
     ON DUPLICATE KEY UPDATE to_address = VALUES(to_address), confirmed_at = NULL, code_hash = VALUES(code_hash),
       code_expires = VALUES(code_expires), code_tries = 0, updated_at = VALUES(updated_at)`,
    [email, to, sha(`${email}|${to}|${code}`), new Date(Date.now() + CODE_TTL_MS), new Date()],
  );
  return code;
}

export type ConfirmOutcome = "confirmed" | "wrong" | "expired" | "none" | "locked";

/** Check a typed code. Five wrong tries or an expired code end it — ask for a new one. */
export async function confirmAddress(email: string, code: string): Promise<ConfirmOutcome> {
  const r = await row(email);
  if (!r?.code_hash || !r.to_address) return "none";
  if (!r.code_expires || new Date(r.code_expires).getTime() < Date.now()) return "expired";
  if (r.code_tries >= CODE_MAX_TRIES) return "locked";
  const pool = await getDb();
  if (sha(`${email}|${r.to_address}|${code.trim()}`) !== r.code_hash) {
    await pool.execute("UPDATE snapshot_settings SET code_tries = code_tries + 1 WHERE user_email = ?", [email]);
    return r.code_tries + 1 >= CODE_MAX_TRIES ? "locked" : "wrong";
  }
  await pool.execute("UPDATE snapshot_settings SET confirmed_at = ?, code_hash = NULL, code_expires = NULL, code_tries = 0, updated_at = ? WHERE user_email = ?", [new Date(), new Date(), email]);
  return "confirmed";
}

export async function saveSections(email: string, sections: unknown): Promise<SnapshotSectionKey[]> {
  const clean = sanitizeSections(sections);
  const pool = await getDb();
  await pool.execute(
    `INSERT INTO snapshot_settings (user_email, sections, updated_at) VALUES (?, CAST(? AS JSON), ?)
     ON DUPLICATE KEY UPDATE sections = VALUES(sections), updated_at = VALUES(updated_at)`,
    [email, JSON.stringify(clean), new Date()],
  );
  return clean;
}

export async function forgetAddress(email: string): Promise<void> {
  const pool = await getDb();
  await pool.execute("UPDATE snapshot_settings SET to_address = NULL, confirmed_at = NULL, code_hash = NULL, code_expires = NULL, code_tries = 0, updated_at = ? WHERE user_email = ?", [new Date(), email]);
}

export async function logSnapshotSend(email: string, s: { kind: "snapshot" | "test" | "confirm"; ok: boolean; bytes?: number | null; to?: string | null; subject?: string | null; error?: string | null }): Promise<void> {
  try {
    const pool = await getDb();
    await pool.execute(
      "INSERT INTO snapshot_sends (user_email, sent_at, kind, ok, bytes, to_address, subject, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [email, new Date(), s.kind, s.ok ? 1 : 0, s.bytes ?? null, s.to ?? null, (s.subject ?? "").slice(0, 255) || null, (s.error ?? "").slice(0, 255) || null],
    );
    // Keep the log short: the newest 60 per user.
    await pool.execute(
      "DELETE FROM snapshot_sends WHERE user_email = ? AND id NOT IN (SELECT id FROM (SELECT id FROM snapshot_sends WHERE user_email = ? ORDER BY sent_at DESC LIMIT 60) keep)",
      [email, email],
    );
  } catch (e) {
    console.error("snapshot send log failed:", e instanceof Error ? e.message : e);
  }
}

export async function listSnapshotSends(email: string, limit = 10): Promise<SnapshotSendRow[]> {
  const pool = await getDb();
  const [rows] = await pool.query<(RowDataPacket & { sent_at: Date; kind: string; ok: number; bytes: number | null; to_address: string | null; subject: string | null; error: string | null })[]>(
    "SELECT sent_at, kind, ok, bytes, to_address, subject, error FROM snapshot_sends WHERE user_email = ? ORDER BY sent_at DESC LIMIT ?",
    [email, limit],
  );
  return rows.map((r) => ({ at: new Date(r.sent_at).toISOString(), kind: r.kind, ok: !!r.ok, bytes: r.bytes, to: r.to_address, subject: r.subject, error: r.error }));
}
