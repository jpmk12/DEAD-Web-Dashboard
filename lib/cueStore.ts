// Cue-detector rows — server-only persistence. All judgement lives in the
// PURE lib/cueGrammar.ts and lib/cueLadder.ts. Shared and crew-maintained
// (any allowlisted member), attributed by email — the osint_themes model.
// A built-in detector (id = its template) runs with no row; a row edits it
// or switches it off. A detector of your own has a `cue-<uuid>` id.

import { randomUUID } from "crypto";
import type { RowDataPacket } from "mysql2";
import { getDb } from "./db";
import { sanitizeCueConfig, isCueTemplate, CUE_NAME_MAX, CUE_TEMPLATE_LABEL, type CueRow, type CueTemplate, type CueConfig } from "./cueGrammar";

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
