import type { RowDataPacket } from "mysql2";
import { getDb } from "./db";
import { pickUserRow } from "./userScope";

// One row per (local-date, user_email). Pre-multi-user rows carry
// user_email = '' and are honoured as the OWNER's legacy rows: reads prefer
// the exact-email row and fall back to '' only for the owner. Bump by
// deleting the row or passing refresh=1 to /api/briefing.

export interface CachedBriefing {
  headline: string;
  schedule: string[];
  keyDevelopments: string[];
  /** One where-to-look tag per key development (lib/briefExtras); absent on older briefs. */
  keyAreas?: (string | null)[];
  topStories: string[];
  connections: string;
  suggestedFocus: string[];
  // Generation stamp, baked into the object so every delivery path (fresh,
  // cached, prefetched) can show "generated HH:MM zone".
  generatedAtMs?: number;
  generatedTz?: string;
  // What the brief was built from (counts only), and whether it has already
  // had its one permitted upgrade — see lib/briefingUpgrade.ts.
  inputs?: { articles: number; newsletters: number; osint: number; events: number };
  upgraded?: boolean;
}

interface CacheRow extends RowDataPacket {
  briefing: CachedBriefing;
  generated_at: string | number;
  tz: string;
}

// Returns the cached briefing for `date` in the caller's effective timezone.
// tz is part of the PRIMARY KEY (date, user_email, tz): zone-briefs coexist
// for the day, so two devices in different zones (Auto mode, traveling) each
// get a correct local brief instead of ping-pong regenerating over one row.
export async function getCachedBriefing(date: string, tz: string, email: string): Promise<{ briefing: CachedBriefing; generatedAt: number } | null> {
  const pool = await getDb();
  const [rows] = await pool.query<(CacheRow & { user_email: string })[]>(
    "SELECT briefing, generated_at, tz, user_email FROM briefing_cache WHERE date = ? AND tz = ? AND user_email IN (?, '')",
    [date, tz, email]
  );
  const row = pickUserRow(rows, email);
  if (!row) return null;
  return {
    briefing: row.briefing,
    generatedAt: Number(row.generated_at) || 0,
  };
}

export async function saveCachedBriefing(date: string, tz: string, briefing: CachedBriefing, email: string): Promise<void> {
  const pool = await getDb();
  await pool.execute(
    `INSERT INTO briefing_cache (date, user_email, tz, briefing, generated_at)
     VALUES (?, ?, ?, CAST(? AS JSON), ?)
     ON DUPLICATE KEY UPDATE
       briefing     = VALUES(briefing),
       generated_at = VALUES(generated_at),
       tz           = VALUES(tz)`,
    [date, email, tz, JSON.stringify(briefing), Date.now()]
  );
  // Best-effort: prune anything older than 7 days so the table stays bounded.
  pool
    .execute(
      "DELETE FROM briefing_cache WHERE generated_at < ?",
      [Date.now() - 7 * 24 * 60 * 60 * 1000]
    )
    .catch((err) => console.error("Briefing cache prune failed:", err));
}

// Drop cached briefings so the next /api/briefing regenerates from scratch.
// Called when preferences change — home location, role, priority topics, and
// timezone all feed the brief, and the cache is keyed only by date+tz, so
// without this a settings edit is masked by the already-generated brief until
// the date rolls over (e.g. changing home shows the old location all day).
// Per-user variant: a crew member's personal-pref save only invalidates
// THEIR brief; the owner's team-config saves still clear everything.
export async function clearBriefingCacheFor(email: string): Promise<void> {
  const pool = await getDb();
  await pool.execute("DELETE FROM briefing_cache WHERE user_email = ?", [email]);
}

export async function clearBriefingCache(): Promise<void> {
  const pool = await getDb();
  await pool.execute("DELETE FROM briefing_cache");
}

/** The newest brief this user has today or yesterday, in any zone — the daily
 *  snapshot reads the brief the dashboard already wrote and never pays for
 *  one. null = none written yet. */
export async function getLatestBriefingFor(email: string): Promise<{ briefing: CachedBriefing; generatedAt: number } | null> {
  const pool = await getDb();
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const [rows] = await pool.query<(CacheRow & { user_email: string })[]>(
    "SELECT briefing, generated_at, tz, user_email FROM briefing_cache WHERE date IN (?, ?) AND user_email IN (?, '') ORDER BY generated_at DESC LIMIT 6",
    [today, yesterday, email]
  );
  const own = rows.filter((r) => r.user_email === email);
  const row = own[0] ?? pickUserRow(rows, email);
  if (!row) return null;
  return { briefing: row.briefing, generatedAt: Number(row.generated_at) || 0 };
}
