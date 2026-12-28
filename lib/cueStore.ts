// Cue-detector rows — server-only persistence. All judgement lives in the
// PURE lib/cueGrammar.ts and lib/cueLadder.ts. Shared and crew-maintained
// (any allowlisted member), attributed by email — the osint_themes model.
// A built-in detector (id = its template) runs with no row; a row edits it
// or switches it off. A detector of your own has a `cue-<uuid>` id.

import { randomUUID } from "crypto";
import type { RowDataPacket } from "mysql2";
import { getDb } from "./db";
import { sanitizeCueConfig, isCueTemplate, CUE_NAME_MAX, CUE_TEMPLATE_LABEL, type CueRow, type CueTemplate, type CueConfig, type AuthorTier } from "./cueGrammar";
import { sanitizeRotation, ROTATION_MAX, type KnownRotation } from "./cueSensors";

interface Row extends RowDataPacket {
  id: string; template: string; name: string; config: unknown; enabled: number; by_email: string | null; updated_at: Date;
}

const parse = (v: unknown): unknown => {
  try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; }
};

function toRow(r: Row): CueRow | null {
  if (!isCueTemplate(r.template)) return null;
  return {
    id: r.id, template: r.template, name: r.name || CUE_TEMPLATE_LABEL[r.template],
    config: sanitizeCueConfig(parse(r.config)), enabled: !!r.enabled, builtIn: false,
    by: r.by_email ?? "", updatedAt: r.updated_at ? r.updated_at.toISOString() : "",
  };
}

/** Every stored row. NULL when the store did not answer — UNAVAILABLE, never "no detectors". */
export async function listCues(): Promise<CueRow[] | null> {
  try {
    const pool = await getDb();
    const [rows] = await pool.query<Row[]>(`SELECT * FROM osint_cues ORDER BY updated_at ASC LIMIT 100`);
    return rows.map(toRow).filter((r): r is CueRow => !!r);
  } catch {
    return null;
  }
}

export async function getCue(id: string): Promise<CueRow | null> {
  try {
    const pool = await getDb();
    const [rows] = await pool.query<Row[]>(`SELECT * FROM osint_cues WHERE id = ? LIMIT 1`, [id]);
    return rows[0] ? toRow(rows[0]) : null;
  } catch {
    return null;
  }
}

export const isCustomCueId = (id: string) => /^cue-[0-9a-f-]{36}$/i.test(id);

/** Create or update one detector. `id` = a template name (a built-in), an
 *  existing `cue-…` id, or absent (a new detector of your own). */
export async function upsertCue(input: { id?: string; template: CueTemplate; name?: string; config?: CueConfig; enabled?: boolean }, by: string): Promise<CueRow | null> {
  const id = input.id && (isCueTemplate(input.id) || isCustomCueId(input.id)) ? input.id : `cue-${randomUUID()}`;
  // A built-in keeps its template: "bomber" is always the bomber detector.
  const template = isCueTemplate(id) ? id : input.template;
  const name = (input.name ?? "").replace(/\s+/g, " ").trim().slice(0, CUE_NAME_MAX) || CUE_TEMPLATE_LABEL[template];
  const config = sanitizeCueConfig(input.config ?? {});
  const enabled = input.enabled !== false;
  try {
    const pool = await getDb();
    const now = new Date();
    await pool.execute(
      `INSERT INTO osint_cues (id, template, name, config, enabled, by_email, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE template = VALUES(template), name = VALUES(name), config = VALUES(config), enabled = VALUES(enabled), by_email = VALUES(by_email), updated_at = VALUES(updated_at)`,
      [id, template, name, JSON.stringify(config), enabled ? 1 : 0, by.slice(0, 255), now],
    );
    return { id, template, name, config, enabled, builtIn: false, by, updatedAt: now.toISOString() };
  } catch {
    return null;
  }
}

/** Remove a detector of your own (a built-in is switched off with upsertCue instead). */
export async function deleteCue(id: string): Promise<boolean> {
  if (!isCustomCueId(id)) return false;
  try {
    const pool = await getDb();
    const [res] = await pool.execute(`DELETE FROM osint_cues WHERE id = ?`, [id]);
    return (res as { affectedRows?: number }).affectedRows === 1;
  } catch {
    return false;
  }
}

// ── Known rotations ─────────────────────────────────────────────────────


interface RotRow extends RowDataPacket { id: string; label: string; place: string; assets: unknown; until_day: Date | string | null; by_email: string | null }

const ymd = (v: Date | string | null): string | null => {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
};

/** Your known rotations. NULL when the store did not answer. */
export async function listRotations(): Promise<(KnownRotation & { by: string })[] | null> {
  try {
    const pool = await getDb();
    const [rows] = await pool.query<RotRow[]>(`SELECT * FROM cue_rotations ORDER BY updated_at DESC LIMIT ${ROTATION_MAX}`);
    return rows.map((r) => {
      const a = parse(r.assets);
      return { id: r.id, label: r.label, place: r.place, assets: Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : [], until: ymd(r.until_day), source: "yours" as const, by: r.by_email ?? "" };
    });
  } catch {
    return null;
  }
}

export async function upsertRotation(raw: unknown, by: string, id?: string): Promise<KnownRotation | string> {
  const v = sanitizeRotation(raw);
  if (typeof v === "string") return v;
  const pool = await getDb();
  if (!id) {
    const [[c]] = await pool.query<(RowDataPacket & { n: number })[]>(`SELECT COUNT(*) AS n FROM cue_rotations`);
    if (Number(c?.n ?? 0) >= ROTATION_MAX) return `At most ${ROTATION_MAX} rotations — remove an old one first.`;
  }
  const rid = id && /^rot-[0-9a-f-]{8,36}$/.test(id) ? id : `rot-${randomUUID()}`;
  await pool.execute(
    `INSERT INTO cue_rotations (id, label, place, assets, until_day, by_email, updated_at) VALUES (?, ?, ?, ?, ?, ?, NOW(3))
     ON DUPLICATE KEY UPDATE label = VALUES(label), place = VALUES(place), assets = VALUES(assets), until_day = VALUES(until_day), by_email = VALUES(by_email), updated_at = NOW(3)`,
    [rid, v.label, v.place, JSON.stringify(v.assets), v.until, by.slice(0, 255)],
  );
  return { id: rid, ...v, source: "yours" };
}

export async function deleteRotation(id: string): Promise<boolean> {
  if (!/^rot-[0-9a-f-]{8,36}$/.test(id)) return false;
  const pool = await getDb();
  await pool.execute(`DELETE FROM cue_rotations WHERE id = ?`, [id]);
  return true;
}

// ── Author tier overrides ───────────────────────────────────────────────

export const TIER_VALUES: readonly AuthorTier[] = ["spotter", "general", "aggregator"];

/** author → tier the crew set. NULL when the store did not answer. */
export async function listTierOverrides(): Promise<Record<string, AuthorTier> | null> {
  try {
    const pool = await getDb();
    const [rows] = await pool.query<(RowDataPacket & { author: string; tier: string })[]>(`SELECT author, tier FROM cue_author_tiers LIMIT 500`);
    const out: Record<string, AuthorTier> = {};
    for (const r of rows) if ((TIER_VALUES as readonly string[]).includes(r.tier)) out[r.author] = r.tier as AuthorTier;
    return out;
  } catch {
    return null;
  }
}

/** Set (tier) or clear (null) an author's tier. */
export async function setTierOverride(author: string, tier: AuthorTier | null, by: string): Promise<boolean> {
  const a = author.trim().slice(0, 80);
  if (!/^@?[\w.\-]{1,79}$/.test(a) && !a.startsWith("📄") && a.length < 2) return false;
  const pool = await getDb();
  if (tier == null) { await pool.execute(`DELETE FROM cue_author_tiers WHERE author = ?`, [a]); return true; }
  if (!TIER_VALUES.includes(tier)) return false;
  await pool.execute(
    `INSERT INTO cue_author_tiers (author, tier, by_email, updated_at) VALUES (?, ?, ?, NOW(3))
     ON DUPLICATE KEY UPDATE tier = VALUES(tier), by_email = VALUES(by_email), updated_at = NOW(3)`,
    [a, tier, by.slice(0, 255)],
  );
  return true;
}

// ── ✓ / ✕ per post ──────────────────────────────────────────────────────

export type CueVerdict = "right" | "wrong";

/** `<detectorId>|<itemId>` → verdict. NULL when the store did not answer. */
export async function listCueFeedback(): Promise<Record<string, CueVerdict> | null> {
  try {
    const pool = await getDb();
    const [rows] = await pool.query<(RowDataPacket & { detector_id: string; item_id: string; verdict: string })[]>(
      `SELECT detector_id, item_id, verdict FROM cue_feedback WHERE updated_at > NOW() - INTERVAL 60 DAY LIMIT 3000`);
    const out: Record<string, CueVerdict> = {};
    for (const r of rows) if (r.verdict === "right" || r.verdict === "wrong") out[`${r.detector_id}|${r.item_id}`] = r.verdict;
    return out;
  } catch {
    return null;
  }
}

export async function setCueFeedback(detectorId: string, itemId: string, verdict: CueVerdict | null, by: string): Promise<boolean> {
  if (!/^[\w-]{2,40}$/.test(detectorId) || !itemId || itemId.length > 160) return false;
  const pool = await getDb();
  if (verdict == null) { await pool.execute(`DELETE FROM cue_feedback WHERE detector_id = ? AND item_id = ?`, [detectorId, itemId]); return true; }
  if (verdict !== "right" && verdict !== "wrong") return false;
  await pool.execute(
    `INSERT INTO cue_feedback (detector_id, item_id, verdict, by_email, updated_at) VALUES (?, ?, ?, ?, NOW(3))
     ON DUPLICATE KEY UPDATE verdict = VALUES(verdict), by_email = VALUES(by_email), updated_at = NOW(3)`,
    [detectorId, itemId, verdict, by.slice(0, 255)],
  );
  return true;
}
