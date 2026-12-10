// Events by place (OSINT phase 4). PURE, client-safe, dependency-light.
//
// The map used to own a flat "⚠ Significant events" list under itself. Phase 4
// moves events into the level panel: each level shows the events that belong
// to it, GROUPED BY PLACE (the country, else the water or the command it sits
// in) and, inside a place, merged by DYAD (the same armed actors fighting at
// several points is one story told several times — the single-source trap the
// I&W board guards against). The same module clusters conflict points on the
// map at low zoom, so the list and the map count the same way.
//
// Disciplines:
// - An event is placed by what its SOURCE says (its country), then by distance
//   to the place. It is never placed by a guess: no country and no coordinates
//   → it stays in its command's "unplaced" group and never joins a country.
// - "New since your look" needs a time: an undated event never claims new.
// - The lenses narrow, they never re-rank.

import { haversineKm } from "./geoMath";
import { normalizeCountryName } from "./countryNames";

export type EventKind = "disaster" | "hazard" | "tropical" | "neo" | "kinetic" | "strike" | "maritime";
export type EventTone = "red" | "amber" | "sky";

/** One event the map knows about, in the shape the panel renders. */
export interface EventRow {
  id: string;
  kind: EventKind;
  title: string;
  sub: string;
  tone: EventTone;
  aor: string | null;
  lat: number;
  lon: number;
  score: number;
  href?: string;
  /** When it happened / was published — null when the source carries no time. */
  timeISO?: string | null;
  /** The country the SOURCE names (never inferred from coordinates). */
  country?: string | null;
  /** The armed actors (UCDP dyad / ACLED actors) — events sharing one merge. */
  dyad?: string | null;
}

/** Where the level panel is looking. */
export type EventScope =
  | { kind: "world" }
  | { kind: "command"; aor: string }
  | { kind: "country"; country: string; centroid?: { lat: number; lon: number } | null; radiusKm?: number }
  | { kind: "point"; lat: number; lon: number; radiusKm: number; label?: string }
  | { kind: "box"; latMin: number; latMax: number; lonMin: number; lonMax: number };

/** An event with no named country counts for a country within this of its centre. */
export const COUNTRY_NEAR_KM = 500;
/** "Near my airfields" and the airfield level's own radius. */
export const NEAR_MY_KM = 600;

const placed = (r: EventRow) => Number.isFinite(r.lat) && Number.isFinite(r.lon) && !(r.lat === 0 && r.lon === 0);
const sameName = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && normalizeCountryName(a).toLowerCase() === normalizeCountryName(b).toLowerCase();

/** Does the event belong to the scope? */
export function inScope(r: EventRow, s: EventScope): boolean {
  switch (s.kind) {
    case "world": return true;
    case "command": return r.aor === s.aor;
    case "country": {
      if (r.country) return sameName(r.country, s.country);
      // No named country: only a placed event near the country's centre counts.
      if (!s.centroid || !placed(r)) return false;
      return haversineKm(s.centroid.lat, s.centroid.lon, r.lat, r.lon) <= (s.radiusKm ?? COUNTRY_NEAR_KM);
    }
    case "point": return placed(r) && haversineKm(s.lat, s.lon, r.lat, r.lon) <= s.radiusKm;
    case "box": {
      if (!placed(r)) return false;
      const inLat = r.lat >= s.latMin && r.lat <= s.latMax;
      // A box may cross the antimeridian (lonMin > lonMax).
      const inLon = s.lonMin <= s.lonMax ? r.lon >= s.lonMin && r.lon <= s.lonMax : r.lon >= s.lonMin || r.lon <= s.lonMax;
      return inLat && inLon;
    }
  }
}

export function eventsInScope(rows: EventRow[], s: EventScope): EventRow[] {
  return rows.filter((r) => inScope(r, s));
}

// ── Lenses ──
export type EventLens = "all" | "near" | "new";
export interface LensContext { myFields: { lat: number; lon: number }[]; sinceMs: number }

export function isNewSince(r: EventRow, sinceMs: number): boolean {
  if (!sinceMs || !r.timeISO) return false;
  const t = Date.parse(r.timeISO);
  return Number.isFinite(t) && t > sinceMs;
}
export function isNearMine(r: EventRow, fields: { lat: number; lon: number }[]): boolean {
  return placed(r) && fields.some((f) => haversineKm(f.lat, f.lon, r.lat, r.lon) <= NEAR_MY_KM);
}
export function applyLens(rows: EventRow[], lens: EventLens, ctx: LensContext): EventRow[] {
  if (lens === "near") return rows.filter((r) => isNearMine(r, ctx.myFields));
  if (lens === "new") return rows.filter((r) => isNewSince(r, ctx.sinceMs));
  return rows;
}
export function lensCounts(rows: EventRow[], ctx: LensContext): Record<EventLens, number> {
  return {
    all: rows.length,
    near: ctx.myFields.length ? rows.filter((r) => isNearMine(r, ctx.myFields)).length : 0,
    new: ctx.sinceMs ? rows.filter((r) => isNewSince(r, ctx.sinceMs)).length : 0,
  };
}

// ── Grouping by place, then dyad ──
const TONE_RANK: Record<EventTone, number> = { red: 3, amber: 2, sky: 1 };

/** One line in a place: a lead event and the others that share its dyad. */
export interface EventLine { lead: EventRow; more: EventRow[] }
export interface PlaceGroup {
  key: string;
  /** The country, else "Unplaced · <AOR>" / "Unplaced". */
  label: string;
  country: string | null;
  aor: string | null;
  worst: EventTone;
  count: number;
  lines: EventLine[];
}

const dyadKey = (r: EventRow) => (r.dyad && (r.kind === "kinetic" || r.kind === "strike") ? r.dyad.trim().toLowerCase() : null);

/** Merge rows that share a dyad; the highest-scored row leads. Input order is kept for leads. */
export function mergeDyads(rows: EventRow[]): EventLine[] {
  const sorted = [...rows].sort((a, b) => b.score - a.score);
  const byDyad = new Map<string, EventLine>();
  const out: EventLine[] = [];
  for (const r of sorted) {
    const k = dyadKey(r);
    if (k && byDyad.has(k)) { byDyad.get(k)!.more.push(r); continue; }
    const line: EventLine = { lead: r, more: [] };
    if (k) byDyad.set(k, line);
    out.push(line);
  }
  return out;
}

/**
 * Group events by the country their source names; events with none sit in one
 * "unplaced" group per command. Groups are ordered by their worst tone, then by
 * their best score — never alphabetically (the list is a reading order).
 */
export function groupByPlace(rows: EventRow[]): PlaceGroup[] {
  const m = new Map<string, { label: string; country: string | null; aor: string | null; rows: EventRow[] }>();
  for (const r of rows) {
    const c = r.country ? normalizeCountryName(r.country) : null;
    const key = c ? `c:${c.toLowerCase()}` : `u:${r.aor ?? ""}`;
    const g = m.get(key) ?? { label: c ?? (r.aor ? `Unplaced · ${r.aor}` : "Unplaced"), country: c, aor: r.aor, rows: [] };
    g.rows.push(r);
    m.set(key, g);
  }
  const groups: PlaceGroup[] = [...m.entries()].map(([key, g]) => {
    const worst = g.rows.reduce<EventTone>((w, r) => (TONE_RANK[r.tone] > TONE_RANK[w] ? r.tone : w), "sky");
    return { key, label: g.label, country: g.country, aor: g.aor, worst, count: g.rows.length, lines: mergeDyads(g.rows) };
  });
  const best = (g: PlaceGroup) => g.lines[0]?.lead.score ?? 0;
  return groups.sort((a, b) => {
    // An unplaced group never leads a placed one of the same tone.
    const t = TONE_RANK[b.worst] - TONE_RANK[a.worst];
    if (t) return t;
    const u = Number(a.country == null) - Number(b.country == null);
    if (u) return u;
    return best(b) - best(a);
  });
}

// ── Map clusters (grid) ──
/** Grid cell size in degrees for a zoom; null = no clustering at this zoom. */
export function clusterCellDeg(zoom: number): number | null {
  if (zoom <= 2) return 6;
  if (zoom <= 3) return 3;
  if (zoom <= 4) return 1.5;
  return null;
}

export interface ClusterPoint { id: string; lat: number; lon: number; weight?: number }
export interface Cluster {
  key: string;
  lat: number;
  lon: number;
  count: number;
  weight: number;
  ids: string[];
  bounds: [[number, number], [number, number]];
}

/**
 * Snap points to a grid of `cellDeg` and merge each cell. A cell of one point
 * is still returned (count 1) — the caller draws it as itself. The centre is
 * the mean of the members, so a cluster sits where its events are.
 */
export function gridClusters(points: ClusterPoint[], cellDeg: number): Cluster[] {
  const m = new Map<string, ClusterPoint[]>();
  for (const p of points) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    const key = `${Math.floor(p.lat / cellDeg)}:${Math.floor(p.lon / cellDeg)}`;
    const arr = m.get(key) ?? [];
    arr.push(p);
    m.set(key, arr);
  }
  return [...m.entries()].map(([key, ps]) => {
    const lat = ps.reduce((s, p) => s + p.lat, 0) / ps.length;
    const lon = ps.reduce((s, p) => s + p.lon, 0) / ps.length;
    const lats = ps.map((p) => p.lat), lons = ps.map((p) => p.lon);
    return {
      key, lat, lon, count: ps.length,
      weight: ps.reduce((s, p) => s + (p.weight ?? 1), 0),
      ids: ps.map((p) => p.id),
      bounds: [[Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]] as [[number, number], [number, number]],
    };
  }).sort((a, b) => b.count - a.count);
}
