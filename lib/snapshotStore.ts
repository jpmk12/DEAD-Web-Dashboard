// The daily snapshot's settings and send log (server-only). One row per
// user: the work address, when it was confirmed, the pending confirmation
// code (SHA-256 only — the code itself lives in the email and nowhere else),
// and the chosen sections. A changed address is unconfirmed until its own
// code is entered, so a typo can never send the picture to a stranger.

import { createHash, randomInt } from "crypto";
import type { RowDataPacket } from "mysql2";
import { getDb } from "./db";
import { sanitizeSections, type SnapshotSectionKey } from "./snapshotExport";
import { DEFAULT_SEND_TIME, DEFAULT_SEND_ZONE, type AutoState } from "./snapshotSchedule";

export const CODE_TTL_MS = 30 * 60 * 1000;
export const CODE_MAX_TRIES = 5;

export interface SnapshotSettings {
  toAddress: string | null;
  confirmed: boolean;
  confirmedAt: string | null;
  pending: boolean;
  sections: SnapshotSectionKey[];
  auto: {
    enabled: boolean; time: string; zone: string;
    /** A sending permission is held (never the token itself). */
    hasToken: boolean;
    day: string | null; ok: boolean; tries: number; attemptAt: string | null; error: string | null;
  };
}

export interface SnapshotSendRow { at: string; kind: string; ok: boolean; bytes: number | null; to: string | null; subject: string | null; error: string | null }

interface Row extends RowDataPacket {
  to_address: string | null; confirmed_at: Date | null; code_hash: string | null; code_expires: Date | null; code_tries: number; sections: unknown;
  auto_enabled: number | null; auto_time: string | null; auto_zone: string | null; has_token: number | null;
  auto_day: string | null; auto_ok: number | null; auto_tries: number | null; auto_at: Date | null; auto_error: string | null;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function row(email: string): Promise<Row | null> {
  const pool = await getDb();
  const [rows] = await pool.query<Row[]>(`SELECT to_address, confirmed_at, code_hash, code_expires, code_tries, sections,
            auto_enabled, auto_time, auto_zone, (refresh_enc IS NOT NULL) AS has_token, auto_day, auto_ok, auto_tries, auto_at, auto_error
       FROM snapshot_settings WHERE user_email = ?`, [email]);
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
    auto: {
      enabled: !!r?.auto_enabled,
      time: r?.auto_time || DEFAULT_SEND_TIME,
      zone: r?.auto_zone || DEFAULT_SEND_ZONE,
      hasToken: !!r?.has_token,
      day: r?.auto_day ?? null,
      ok: !!r?.auto_ok,
      tries: r?.auto_tries ?? 0,
      attemptAt: r?.auto_at ? new Date(r.auto_at).toISOString() : null,
      error: r?.auto_error ?? null,
    },
  };
}

/** Turn the daily send on or off and set its time. Turning it OFF deletes
 *  the held sending permission — a credential is never kept unused. */
export async function saveSchedule(email: string, s: { enabled: boolean; time: string; zone: string; refreshEnc?: string | null }): Promise<void> {
  const pool = await getDb();
  const enc = s.enabled ? (s.refreshEnc ?? undefined) : null;
  await pool.execute(
    `INSERT INTO snapshot_settings (user_email, auto_enabled, auto_time, auto_zone, refresh_enc, auto_error, updated_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?)
     ON DUPLICATE KEY UPDATE auto_enabled = VALUES(auto_enabled), auto_time = VALUES(auto_time), auto_zone = VALUES(auto_zone),
       refresh_enc = ${enc === undefined ? "refresh_enc" : "VALUES(refresh_enc)"}, auto_error = NULL, updated_at = VALUES(updated_at)`,
    [email, s.enabled ? 1 : 0, s.time, s.zone, enc ?? null, new Date()],
  );
}

export interface AutoUser { email: string; to: string; state: AutoState; refreshEnc: string | null }

/** Every user with the daily send on and a confirmed address. */
export async function listAutoUsers(): Promise<AutoUser[]> {
  const pool = await getDb();
  const [rows] = await pool.query<(RowDataPacket & { user_email: string; to_address: string; auto_time: string; auto_zone: string; refresh_enc: string | null; auto_day: string | null; auto_ok: number; auto_tries: number; auto_at: Date | null })[]>(
    `SELECT user_email, to_address, auto_time, auto_zone, refresh_enc, auto_day, auto_ok, auto_tries, auto_at
       FROM snapshot_settings WHERE auto_enabled = 1 AND confirmed_at IS NOT NULL AND to_address IS NOT NULL`,
  );
  return rows.map((r) => ({
    email: r.user_email, to: r.to_address, refreshEnc: r.refresh_enc,
    state: {
      enabled: true, time: r.auto_time || DEFAULT_SEND_TIME, zone: r.auto_zone || DEFAULT_SEND_ZONE,
      day: r.auto_day, ok: !!r.auto_ok, tries: r.auto_tries ?? 0, attemptAt: r.auto_at ? new Date(r.auto_at).getTime() : null,
    },
  }));
}

/** Claim today's attempt ATOMICALLY — only one process, one tick, sends.
 *  A new day starts at try 1; a retry of a failed day adds one. MySQL
 *  assigns left to right, so auto_tries reads the OLD auto_day. */
export async function claimAutoSend(email: string, day: string, nowMs: number, retryBeforeMs: number, maxTries: number): Promise<boolean> {
  const pool = await getDb();
  const [res] = await pool.execute(
    `UPDATE snapshot_settings
        SET auto_tries = IF(auto_day = ?, auto_tries + 1, 1), auto_day = ?, auto_ok = 0, auto_at = ?
      WHERE user_email = ? AND auto_enabled = 1
        AND (auto_day IS NULL OR auto_day <> ? OR (auto_ok = 0 AND auto_tries < ? AND (auto_at IS NULL OR auto_at < ?)))`,
    [day, day, new Date(nowMs), email, day, maxTries, new Date(retryBeforeMs)],
  );
  return ((res as { affectedRows?: number }).affectedRows ?? 0) > 0;
}

/** Record how today's attempt ended. `giveUp` stops retries for the day. */
export async function finishAutoSend(email: string, r: { ok: boolean; error?: string | null; giveUp?: boolean; maxTries: number }): Promise<void> {
  const pool = await getDb();
  await pool.execute(
    `UPDATE snapshot_settings SET auto_ok = ?, auto_error = ?, auto_tries = IF(?, ?, auto_tries) WHERE user_email = ?`,
    [r.ok ? 1 : 0, r.ok ? null : (r.error ?? "unknown error").slice(0, 255), r.giveUp ? 1 : 0, r.maxTries, email],
  );
}

/** Turn the daily send off and DELETE the stored sending permission — used when
 *  the account is no longer allowed to sign in (a removed crew member). */
export async function revokeAutoSend(email: string, reason: string): Promise<void> {
  const pool = await getDb();
  await pool.execute(
    "UPDATE snapshot_settings SET auto_enabled = 0, refresh_enc = NULL, auto_error = ? WHERE user_email = ?",
    [reason.slice(0, 255), email],
  );
}

/** Set (or change) the address: it is unconfirmed until its code is entered. Returns the code to email. */
export async function setPendingAddress(email: string, to: string): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const pool = await getDb();
  await pool.execute(
    `INSERT INTO snapshot_settings (user_email, to_address, confirmed_at, code_hash, code_expires, code_tries, updated_at)
     VALUES (?, ?, NULL, ?, ?, 0, ?)
     ON DUPLICATE KEY UPDATE
       auto_enabled = IF(to_address <=> VALUES(to_address), auto_enabled, 0),
       refresh_enc  = IF(to_address <=> VALUES(to_address), refresh_enc, NULL),
       to_address = VALUES(to_address), confirmed_at = NULL, code_hash = VALUES(code_hash),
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
  // Claim a try ATOMICALLY before comparing, so parallel guesses each spend
  // one of the five (a read-then-increment let them all judge the old count).
  const [claim] = await pool.execute(
    "UPDATE snapshot_settings SET code_tries = code_tries + 1 WHERE user_email = ? AND code_hash = ? AND code_tries < ?",
    [email, r.code_hash, CODE_MAX_TRIES],
  );
  if (((claim as { affectedRows?: number }).affectedRows ?? 0) === 0) return "locked";
  if (sha(`${email}|${r.to_address}|${code.trim()}`) !== r.code_hash) {
    const [[after]] = await pool.query<(RowDataPacket & { code_tries: number })[]>("SELECT code_tries FROM snapshot_settings WHERE user_email = ?", [email]);
    return (after?.code_tries ?? CODE_MAX_TRIES) >= CODE_MAX_TRIES ? "locked" : "wrong";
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
  await pool.execute("UPDATE snapshot_settings SET to_address = NULL, confirmed_at = NULL, code_hash = NULL, code_expires = NULL, code_tries = 0, auto_enabled = 0, refresh_enc = NULL, updated_at = ? WHERE user_email = ?", [new Date(), email]);
}

export async function logSnapshotSend(email: string, s: { kind: "snapshot" | "auto" | "test" | "confirm"; ok: boolean; bytes?: number | null; to?: string | null; subject?: string | null; error?: string | null }): Promise<void> {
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
