// When the alert feed FIRST saw each alert (2026-12-21, Glance phase 3) —
// server-only. The brief card's "Since this brief" line compares this time
// with the brief's: an alert first seen after the brief was written is one
// the brief could not have known. The time is the server's first OBSERVATION
// (every alerts pass — the heartbeat, the extension poll, a page load), so it
// is late by at most one pass, never early.
//
// A store that has never recorded anything has no idea what was already
// there, so its FIRST batch is written as 0 ("there before we looked") and
// never claims to be new. Rows a later pass no longer sees are kept 30 days
// so a condition that clears and returns inside a day keeps its first time —
// the alert id is stable while the condition holds, and a return after the
// prune reads as new, which it is.

import type { RowDataPacket } from "mysql2";
import { getDb } from "./db";

const KEEP_DAYS = 30;
let seeded: boolean | null = null;
let lastPrune = 0;

/** Record the ids (first sighting only) and return id → first-seen ms
 *  (0 = there before the store started). Best-effort: null on failure. */
export async function noteAlertsSeen(ids: string[], nowMs = Date.now()): Promise<Record<string, number> | null> {
  const uniq = Array.from(new Set(ids.filter((s) => s && s.length <= 191)));
  try {
    const pool = await getDb();
    if (seeded === null) {
      const [r] = await pool.query<RowDataPacket[]>("SELECT 1 FROM alert_first_seen LIMIT 1");
      seeded = r.length > 0;
    }
    if (uniq.length) {
      const at = seeded ? nowMs : 0;
      const values = uniq.map(() => "(?, ?, ?)").join(", ");
      const params: (string | number)[] = [];
      for (const id of uniq) params.push(id, at, nowMs);
      // First sighting wins; last_seen moves so the prune keeps live rows.
      await pool.query(`INSERT INTO alert_first_seen (id, first_seen, last_seen) VALUES ${values} ON DUPLICATE KEY UPDATE last_seen = VALUES(last_seen)`, params);
      seeded = true;
    }
    if (nowMs - lastPrune > 6 * 3600_000) {
      lastPrune = nowMs;
      pool.query("DELETE FROM alert_first_seen WHERE last_seen < ?", [nowMs - KEEP_DAYS * 86_400_000]).catch(() => {});
    }
    if (!uniq.length) return {};
    const [rows] = await pool.query<(RowDataPacket & { id: string; first_seen: number | string })[]>(
      `SELECT id, first_seen FROM alert_first_seen WHERE id IN (${uniq.map(() => "?").join(", ")})`, uniq);
    const out: Record<string, number> = {};
    for (const r of rows) out[r.id] = Number(r.first_seen) || 0;
    return out;
  } catch {
    return null;
  }
}
