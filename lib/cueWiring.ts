// Cue detectors — where a cue leaves its own card (PURE, client-safe, tested
// in tests/cueWiring.test.ts). The decisions of 2026-12-24:
//   2  A lead shows on the cue board only; Glance, the I&W board, the brief
//      and Ask see a cue once it is CORROBORATED.
//   3  Push / alert a new CONFIRMED cue anywhere, or a CORROBORATED cue in
//      your declared AO — once per cue, again only if it climbs (the state is
//      part of the alert id, so a climb is a new id and a hold is not).
// Own-source chatter alone caps at WATCHING on an I&W board; a sensor that
// agreed (confirmed) makes the indicator ACTIVE. A pool that did not answer
// is UNOBSERVED, never quiet. Routine and returning groups never count.

import type { Aor } from "./aor";
import type { CueDetectorRead, CueGroup, CueState } from "./cueLadder";
import { CUE_STATE_LABEL, CUE_CHAINS } from "./cueLadder";
import { WAYPOINT_AREAS } from "./cueSensors";
import { CUE_FALSIFIER, type CueTemplate } from "./cueGrammar";

const RANK: Record<CueState, number> = { unknown: -1, quiet: 0, routine: 1, lead: 2, corroborated: 3, confirmed: 4 };
const counts = (g: CueGroup) => !g.returning && g.state !== "routine";

export interface LitCue { detectorId: string; detector: string; template: CueTemplate; group: CueGroup }

/** Groups at or above `min`, counting ones only, worst first. */
export function litCues(reads: CueDetectorRead[], min: CueState = "corroborated", aor?: Aor | null): LitCue[] {
  const out: LitCue[] = [];
  for (const r of reads) for (const g of r.groups) {
    if (!counts(g) || RANK[g.state] < RANK[min]) continue;
    if (aor && g.aor !== aor) continue;
    out.push({ detectorId: r.id, detector: r.name, template: r.template, group: g });
  }
  return out.sort((a, b) => RANK[b.group.state] - RANK[a.group.state] || b.group.lastMs - a.group.lastMs);
}

export const CUE_INDICATOR_ID = "cue_precursors";
export const CUE_INDICATOR_WEIGHT = 0.3;

export interface CueIndicatorDef { id: string; warningProblem: string; description: string; sourceFeed: string; weight: number; falsifier: string; provenance: string }
export interface CueIndicatorObs { sensorId: string; indicatorId: string; observedState: "dormant" | "watching" | "active"; confidence: number; magnitude: number; ts: string; provenance: string }

/** The board's "early cues" indicator from the cue read, for one command. */
export function cueIndicator(reads: CueDetectorRead[], aor: Aor, problemId: string, nowIso: string, observed: boolean): { def: CueIndicatorDef; obs: CueIndicatorObs | null; live: boolean; note: string } {
  const def: CueIndicatorDef = {
    id: CUE_INDICATOR_ID, warningProblem: problemId,
    description: `Early OSINT cues into ${aor}: tanker bridges, bomber and fighter moves, airlift flow — read as aircraft + movement + place from your own sources, confirmed by military ADS-B against its own normal.`,
    sourceFeed: "your own sources (X captures, newsletters, captured articles, OSINT feeds) through the cue detectors; military ADS-B (airplanes.live / adsb.lol) as the sensor leg",
    weight: CUE_INDICATOR_WEIGHT,
    falsifier: "no corroborated cue into the command for 72 h, or every lit cue matched to an announced rotation / exercise or reported returning",
    provenance: "Cue detectors (OSINT › Feeds › Early cues) — the observable build-up that precedes a strike or a crisis deployment; chatter alone caps at watching, a sensor agreement makes it active.",
  };
  if (!observed) return { def, obs: null, live: false, note: "your sources did not answer — UNKNOWN, not quiet" };
  const lit = litCues(reads, "corroborated", aor);
  if (!lit.length) {
    const leads = litCues(reads, "lead", aor).length;
    return { def, obs: { sensorId: "cues", indicatorId: CUE_INDICATOR_ID, observedState: "dormant", confidence: 0.4, magnitude: 0, ts: nowIso, provenance: leads ? `${leads} lead${leads === 1 ? "" : "s"} only (one author) — a lead stays on the cue board` : "no cue into the command in 72 h" }, live: true, note: leads ? `${leads} lead(s), none corroborated` : "quiet" };
  }
  const confirmed = lit.filter((c) => c.group.state === "confirmed");
  const kinds = new Set(lit.map((c) => c.template)).size;
  const lead = lit[0];
  const state: CueIndicatorObs["observedState"] = confirmed.length ? "active" : "watching";
  const provenance = `${lead.detector} · ${lead.group.label} — ${CUE_STATE_LABEL[lead.group.state].toLowerCase()}${kinds > 1 ? ` · ${kinds} kinds of cue in ${aor}` : ""}${confirmed.length ? ` · ${lead.group.sensor?.text ?? "a sensor agreed"}` : " · own sources only — capped at watching"}`;
  return {
    def,
    obs: { sensorId: "cues", indicatorId: CUE_INDICATOR_ID, observedState: state, confidence: confirmed.length ? 0.6 : kinds > 1 ? 0.5 : 0.4, magnitude: lit.length, ts: nowIso, provenance },
    live: true,
    note: `${lit.length} corroborated or confirmed`,
  };
}

/** The alert predicate (decision 3). `aoAors` = the commands you declared
 *  (hub, spokes, ★, AOIs). One alert per group per state. */
export interface CueAlert { id: string; severity: "red" | "amber"; title: string; sub: string }
export function cueAlerts(reads: CueDetectorRead[], aoAors: Aor[], observed: boolean): CueAlert[] {
  if (!observed) return [];
  const ao = new Set(aoAors);
  const out: CueAlert[] = [];
  for (const c of litCues(reads, "corroborated")) {
    const g = c.group;
    const inAo = ao.has(g.aor) || g.mine;
    if (g.state !== "confirmed" && !inAo) continue;
    out.push({
      id: `cue-${c.detectorId}-${slugKey(g.key)}-${g.state}`,
      severity: g.state === "confirmed" && inAo ? "red" : "amber",
      title: `${c.detector} ${g.state} — ${g.label}`,
      sub: g.why.slice(0, 200),
    });
  }
  return out;
}

function slugKey(k: string): string {
  let h = 5381;
  for (let i = 0; i < k.length; i++) h = ((h << 5) + h + k.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** One line per corroborated / confirmed group, for the brief, Ask, Right Now. */
export function cueSummaryLines(reads: CueDetectorRead[], max = 6): string[] {
  return litCues(reads, "corroborated").slice(0, max).map((c) =>
    `[${CUE_STATE_LABEL[c.group.state].toUpperCase()}] ${c.detector} · ${c.group.label} (${c.group.aor}) — ${c.group.why}`);
}

/** The commands with ≥ 2 KINDS of corroborated cue — the pattern line. */
export function cuePatterns(reads: CueDetectorRead[]): { aor: Aor; kinds: CueTemplate[] }[] {
  const by = new Map<Aor, Set<CueTemplate>>();
  for (const c of litCues(reads, "corroborated")) {
    if (c.group.aor === "UNKNOWN") continue;
    const s = by.get(c.group.aor) ?? new Set();
    s.add(c.template);
    by.set(c.group.aor, s);
  }
  return [...by.entries()].filter(([, s]) => s.size >= 2).map(([aor, s]) => ({ aor, kinds: [...s] }));
}

export function falsifierFor(t: CueTemplate): string { return CUE_FALSIFIER[t]?.dismiss ?? ""; }

// ── Map ─────────────────────────────────────────────────────────────────

export interface CueMapPoint { key: string; lat: number; lon: number; state: CueState; label: string; why: string; detector: string; placedBy: "field" | "command" }
export interface CueMapLine { key: string; path: [number, number][]; state: CueState; label: string; why: string; returning: boolean }

/** Points for placed groups (by the field's coordinates when the caller knows
 *  them, else the command anchor — said so) and lines for bridges along the
 *  waypoints they reached. Leads included (the map is the cue board's view). */
export function cueMapFeatures(
  reads: CueDetectorRead[],
  fieldAt: (icao: string) => [number, number] | null,
  commandAt: (aor: Aor) => [number, number] | null,
): { points: CueMapPoint[]; lines: CueMapLine[]; unplaced: number } {
  const points: CueMapPoint[] = [];
  const lines: CueMapLine[] = [];
  let unplaced = 0;
  for (const c of litCues(reads, "lead")) {
    const g = c.group;
    if (g.bridge) {
      const chain = CUE_CHAINS.find((x) => x.id === g.bridge!.chainId);
      const reached = new Set(g.bridge.reached.map((r) => r.id));
      const path = (chain?.waypoints ?? []).filter((w) => reached.has(w.id) && WAYPOINT_AREAS[w.id]).map((w) => [WAYPOINT_AREAS[w.id].lat, WAYPOINT_AREAS[w.id].lon] as [number, number]);
      if (path.length) lines.push({ key: g.key, path, state: g.state, label: `${c.detector} · ${g.label}`, why: g.why, returning: g.returning });
      continue;
    }
    const at = g.icao ? fieldAt(g.icao) : null;
    const pt = at ?? (g.aor !== "UNKNOWN" ? commandAt(g.aor) : null);
    if (!pt) { unplaced++; continue; }
    points.push({ key: g.key, lat: pt[0], lon: pt[1], state: g.state, label: `${c.detector} · ${g.label}`, why: g.why, detector: c.detector, placedBy: at ? "field" : "command" });
  }
  return { points, lines, unplaced };
}
