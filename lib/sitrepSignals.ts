// PURE helpers for the OSINT SITREP pane: NOTAM display grouping, the impact
// filter for local news, the TAF timeline, and the status-LED rollups.
// Client-imported (SitrepPanel) — no node:*, no fetch, no lib/notams import
// (that module is server-only); inputs are structural. Unit-tested.

import type { TafPeriod, FlightCategory } from "./types";
import { CAT_RANK } from "./aviationWx";
import { AD_CLSD_RE, notamSubject } from "./notamSubject";
import { readApproachNotam } from "./approachNotam";

// Minimal structural NOTAM shape (matches lib/notams Notam without importing it).
export interface SitrepNotam {
  category: string;
  rank: number;
  text: string;
  start?: string;
  end?: string;
  runwaysClosed?: string[];
}

export type NotamGroupKey = "runway" | "navaid" | "hours" | "airspace" | "bird" | "other";

export interface NotamGroup {
  key: NotamGroupKey;
  label: string;
  items: (SitrepNotam & { amber: boolean })[];
}

const GROUP_OF: Record<string, NotamGroupKey> = {
  runway: "runway", taxiway: "runway", lighting: "runway", obstacle: "runway",
  navaid: "navaid", approach: "navaid", gps_raim: "navaid",
  services: "hours",
  airspace: "airspace",
  bird: "bird",
};

const GROUP_LABELS: Record<NotamGroupKey, string> = {
  runway: "Runway / surface",
  navaid: "NAVAID / approach",
  hours: "Hours / services",
  airspace: "Airspace / TFR",
  bird: "Bird / wildlife (BASH)",
  other: "Other",
};

const FUEL_UNAVBL_RE = /FUEL\s+(NOT\s+|UN)AVBL/i;

/**
 * Is the AIRFIELD closed — now, later, or on a schedule the app could not
 * read? An "AD CLSD" NOTAM is a notice whose B)/C) times bound how long the
 * NOTICE is valid; a D) schedule ("DAILY 2100-0400", "SUN TUE WED 1400-1800")
 * says when the closure is IN EFFECT. Reading the text alone painted the
 * field CLOSED for the whole validity span — a night-hours closure or a
 * construction schedule read as a shut airfield all day, which is the
 * "colour is earned" rule broken in the direction that teaches the
 * commander to stop believing the board. Same rule as `closureWindows`.
 * - `now`: a closure window covers nowMs, or the NOTAM carries NO time at
 *   all (a standing closure — nothing says when it ends).
 * - `next`: the earliest FUTURE window inside the horizon, as a range label,
 *   when the field is not closed now.
 * - `indeterminate`: a schedule is present but unreadable — an extent the
 *   app cannot claim either way (reads LIMITED, never CLOSED, never clear).
 */
export interface FieldClosure {
  now: boolean;
  next: string | null;
  indeterminate: boolean;
}

export function fieldClosureState(notams: SitrepNotam[], nowMs: number, horizonH = 48): FieldClosure {
  let now = false;
  let indeterminate = false;
  let next: ClosureWindow | null = null;
  for (const n of notams) {
    if (!AD_CLSD_RE.test(n.text)) continue;
    const hasStart = Boolean(n.start && Number.isFinite(Date.parse(n.start)));
    const hasEnd = Boolean(n.end && Number.isFinite(Date.parse(n.end)));
    if (!hasStart && !hasEnd) { now = true; continue; }          // standing closure, no window given
    const endMs = hasEnd ? Date.parse(n.end!) : NaN;
    if (hasEnd && endMs <= nowMs) continue;                      // expired — not a closure
    for (const w of closureWindows([n], nowMs, horizonH)) {
      if (w.kind !== "closure") continue;
      if (w.indeterminate) { indeterminate = true; continue; }
      // closureWindows clips a window already in effect to start AT nowMs.
      if (w.fromMs <= nowMs && w.toMs > nowMs) now = true;
      else if (w.fromMs > nowMs && (!next || w.fromMs < next.fromMs)) next = w;
    }
  }
  return { now, next: now || !next ? null : windowRangeLabel(next, nowMs), indeterminate };
}

// Group NOTAMs into the SITREP display buckets, items ranked most-significant
// first, empty groups omitted. `amber` marks the operationally limiting ones
// (runway closures, aerodrome closed, fuel unavailable). `fieldClosed` is
// the airfield closed NOW (`fieldClosureState`); a closure scheduled later
// or with an unreadable extent is `limiting`, never `fieldClosed`.
export function groupNotams(notams: SitrepNotam[], nowMs: number = Date.now()): { groups: NotamGroup[]; limiting: boolean; fieldClosed: boolean; closure: FieldClosure } {
  const buckets = new Map<NotamGroupKey, NotamGroup["items"]>();
  let limiting = false;
  for (const n of notams) {
    const key = GROUP_OF[n.category] ?? "other";
    const adClosed = AD_CLSD_RE.test(n.text);
    const amber = (n.runwaysClosed?.length ?? 0) > 0 || adClosed || FUEL_UNAVBL_RE.test(n.text);
    if (amber && key === "runway") limiting = true;
    if (adClosed) limiting = true;
    const arr = buckets.get(key) ?? [];
    arr.push({ ...n, amber });
    buckets.set(key, arr);
  }
  const closure = fieldClosureState(notams, nowMs);
  const order: NotamGroupKey[] = ["runway", "navaid", "hours", "airspace", "bird", "other"];
  const groups = order
    .filter((k) => buckets.has(k))
    .map((k) => ({
      key: k,
      label: GROUP_LABELS[k],
      items: buckets.get(k)!.sort((a, b) => Number(b.amber) - Number(a.amber) || a.rank - b.rank),
    }));
  return { groups, limiting, fieldClosed: closure.now, closure };
}

// ─── Impact-filtered local news ──────────────────────────────────────────────

// Mission-impact vocabulary: things that hurt operations at/around a base.
export const IMPACT_TERMS = [
  "power outage", "outage", "blackout", "power restored",
  "water main", "boil water", "water service",
  "internet", "cell service", "cellular", "fiber cut",
  "closure", "closed", "shut down", "lockdown", "curfew",
  "protest", "strike", "walkout", "picket",
  "shooting", "shelter in place", "evacuation", "evacuate",
  "gate", "base access", "security incident",
  "uas", "drone", "unmanned",
  "road closed", "bridge closed", "derailment", "spill", "hazmat",
  "flood", "flooding", "wildfire",
] as const;

// Terms found in the text (case-insensitive, word-bounded where sensible).
export function impactMatches(text: string): string[] {
  const lower = ` ${text.toLowerCase()} `;
  const out: string[] = [];
  for (const term of IMPACT_TERMS) {
    // Scan every occurrence — the first hit may sit inside another word
    // ("Delegate…") while a later one is a true match ("…gate closed").
    let from = 0;
    while (true) {
      const idx = lower.indexOf(term, from);
      if (idx === -1) break;
      from = idx + 1;
      const before = lower[idx - 1] ?? " ";
      const after = lower[idx + term.length] ?? " ";
      if (/[a-z0-9]/.test(before) || /[a-z0-9]/.test(after)) continue;
      out.push(term);
      break;
    }
  }
  return [...new Set(out)];
}

export function filterImpactNews<T extends { title: string }>(items: T[]): (T & { matched: string[] })[] {
  return items
    .map((it) => ({ ...it, matched: impactMatches(it.title) }))
    .filter((it) => it.matched.length > 0);
}

// ─── TAF timeline ────────────────────────────────────────────────────────────

export interface TafSegment {
  cat: FlightCategory;
  fromMs: number;
  toMs: number;
  label: string; // e.g. "18Z"
}

const zHour = (ms: number) => `${String(new Date(ms).getUTCHours()).padStart(2, "0")}Z`;

// Compress TAF periods into a ≤8-segment category bar over [now, now+24h].
// TEMPO/PROB variations are folded into their base period by taking the WORSE
// category when they overlap — a planning bar should show the risk, not hide
// it. Gaps (before the first period) render as UNKNOWN.
export function tafTimeline(periods: TafPeriod[], nowMs: number, horizonH = 24): TafSegment[] {
  const end = nowMs + horizonH * 3600_000;
  const base = periods
    .filter((p) => !/^(TEMPO|PROB)/i.test(p.changeType))
    .map((p) => ({ from: Date.parse(p.from), to: Date.parse(p.to), cat: p.flightCategory }))
    .filter((p) => Number.isFinite(p.from) && Number.isFinite(p.to) && p.to > nowMs && p.from < end);
  if (base.length === 0) return [];
  base.sort((a, b) => a.from - b.from);

  // TEMPO / PROB overlays fold in worst — but only for THEIR OWN hours. The
  // base period is cut at each overlay's edges, so "TEMPO 0812 IFR" inside a
  // 24-h VFR period paints 08–12Z, never the whole period (2026-12-06: a
  // 4-h dust TEMPO read as IFR for the whole TAF on the card bar).
  const overlays = periods
    .filter((o) => /^(TEMPO|PROB)/i.test(o.changeType))
    .map((o) => ({ from: Date.parse(o.from), to: Date.parse(o.to), cat: o.flightCategory }))
    .filter((o) => Number.isFinite(o.from) && Number.isFinite(o.to) && o.to > o.from);
  const segs: TafSegment[] = [];
  for (const p of base) {
    const from = Math.max(p.from, nowMs);
    const to = Math.min(p.to, end);
    if (to <= from) continue;
    const cuts = [from, to];
    for (const o of overlays) for (const t of [o.from, o.to]) if (t > from && t < to) cuts.push(t);
    const pts = [...new Set(cuts)].sort((a, b) => a - b);
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      let cat = p.cat;
      for (const o of overlays) if (o.from < b && o.to > a && CAT_RANK[o.cat] > CAT_RANK[cat]) cat = o.cat;
      const last = segs[segs.length - 1];
      if (last && last.cat === cat && last.toMs >= a) { last.toMs = Math.max(last.toMs, b); continue; }
      segs.push({ cat, fromMs: a, toMs: b, label: zHour(a) });
    }
  }
  return segs.slice(0, 16);
}

// ─── Runway wind components ─────────────────────────────────────────────────
//
// Planning-grade crosswind/headwind per runway end from the decoded METAR.
// Advisory ONLY — thresholds are coarse heavy-aircraft planning numbers, not
// flight-manual limits, and say so in the UI.

export interface RunwayWind {
  ident: string;          // runway end, e.g. "24"
  headingDegT: number;
  headKt: number;         // positive = headwind for this end, negative = tailwind
  crossKt: number;        // absolute crosswind component
  gustCrossKt: number | null;
  flag: "g" | "a" | "r";  // advisory: a ≥20kt cross (or gust ≥25), r ≥30
}

export function runwayWindComponents(headingDegT: number, windDirDeg: number, windKt: number, gustKt: number | null): Omit<RunwayWind, "ident" | "headingDegT" | "flag"> {
  const delta = ((windDirDeg - headingDegT) * Math.PI) / 180;
  const headKt = Math.round(Math.cos(delta) * windKt);
  const crossKt = Math.abs(Math.round(Math.sin(delta) * windKt));
  const gustCrossKt = gustKt != null ? Math.abs(Math.round(Math.sin(delta) * gustKt)) : null;
  return { headKt, crossKt, gustCrossKt };
}

export function crosswindFlag(crossKt: number, gustCrossKt: number | null): "g" | "a" | "r" {
  if (crossKt >= 30 || (gustCrossKt ?? 0) >= 35) return "r";
  if (crossKt >= 20 || (gustCrossKt ?? 0) >= 25) return "a";
  return "g";
}

// Components for every runway end with a known heading. Variable wind → no
// rows (a direction-less crosswind is noise, not information).
export function runwayWinds(
  runways: { leIdent: string; heIdent: string; leHeadingDegT: number | null; heHeadingDegT: number | null }[],
  windDirDeg: number | null,
  windVariable: boolean,
  windKt: number | null,
  gustKt: number | null,
): RunwayWind[] {
  if (windDirDeg == null || windVariable || windKt == null) return [];
  const out: RunwayWind[] = [];
  for (const r of runways) {
    for (const [ident, hdg] of [[r.leIdent, r.leHeadingDegT], [r.heIdent, r.heHeadingDegT]] as const) {
      if (!ident || hdg == null) continue;
      const c = runwayWindComponents(hdg, windDirDeg, windKt, gustKt);
      out.push({ ident, headingDegT: hdg, ...c, flag: crosswindFlag(c.crossKt, c.gustCrossKt) });
    }
  }
  // favoured ends first (most headwind), then by ident for stability
  return out.sort((a, b) => b.headKt - a.headKt || a.ident.localeCompare(b.ident));
}

// ─── Closure-window timeline ─────────────────────────────────────────────────
//
// NOTAM B)/C) times → horizontal bars over the next horizon. Only NOTAMs whose
// text matches a window-worthy pattern (closure / unserviceable / fuel-limited)
// AND that carry at least one parseable time become bars — everything else
// stays a text row in the groups above. Never a guessed bar.

export type WindowKind = "closure" | "unserviceable" | "limited";

export interface ClosureWindow {
  label: string;         // "RWY 06/24" · "TWY A" · "ILS RWY 24" · "Airfield" · "Fuel"
  kind: WindowKind;
  fromMs: number;        // clamped to [now, now+horizon]
  toMs: number;
  openEnded: boolean;    // no C) end time — bar runs to the horizon edge (→ UFN)
  beyondHorizon: boolean; // has a C) end, but it falls past the horizon (→ continues)
  text: string;          // source NOTAM snippet (tooltip)
  recurring?: boolean;   // one occurrence of a day/hour schedule inside the validity span
  indeterminate?: boolean; // schedule detected but NOT parseable — extent unknown, never claim CLOSED
}

// ── NOTAM activity schedules ────────────────────────────────────────────────
// A NOTAM's B)/C) times bound how long the NOTICE is valid, not when the
// condition is actually in effect. Construction closures routinely read
// "SUN TUE WED 1400-1800, MON 1400-1700" inside a two-month validity span.
// Painting the validity span as one solid bar claims the runway is shut for
// two months when it is shut four hours a day on four days a week — wrong in
// the direction that manufactures a permanent CCIR and teaches the commander
// to stop believing the board.
//
// PURE + unit-tested. Returns null when the text carries no schedule at all
// (a genuinely continuous closure, which SHOULD draw as one bar).

const DOW_NUM: Record<string, number> = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
const DAY_TOKEN = "MON|TUE|WED|THU|FRI|SAT|SUN";
// A day-of-week token is the marker that a schedule exists at all. Matched
// case-sensitively against the upper-cased text so "Mon" inside a word can't
// trip it.
// "DLY" is the ICAO abbreviation and the commoner spelling in item E).
const HAS_SCHEDULE_RE = new RegExp(`\\b(?:${DAY_TOKEN}|DAILY|DLY)\\b`);
// day list (possibly ranges) immediately followed by an HHMM-HHMM span
const SCHEDULE_CLAUSE_RE = new RegExp(
  `((?:(?:${DAY_TOKEN}|DAILY|DLY)(?:\\s*-\\s*(?:${DAY_TOKEN}))?[\\s,]*)+)\\b(\\d{4})\\s*-\\s*(\\d{4})\\b`,
  "g",
);
// …or the span first and the days after it ("2200-0600 DLY", "0600-2200 MON-FRI").
const SCHEDULE_CLAUSE_TIME_FIRST_RE = new RegExp(
  `\\b(\\d{4})\\s*-\\s*(\\d{4})\\s+((?:(?:${DAY_TOKEN}|DAILY|DLY)(?:\\s*-\\s*(?:${DAY_TOKEN}))?(?:[\\s,]+|$|(?=[.;)])))+)`,
  "g",
);

export interface ScheduleRule {
  days: number[];    // 0 = Sunday … 6 = Saturday
  startMin: number;  // minutes past 00:00Z
  endMin: number;    // when ≤ startMin the window crosses midnight
}

function expandDayTokens(raw: string): number[] {
  const days = new Set<number>();
  // Normalise "MON - FRI" → "MON-FRI" so a range survives the split.
  for (const tok of raw.replace(/\s*-\s*/g, "-").split(/[\s,]+/).filter(Boolean)) {
    if (tok === "DAILY" || tok === "DLY") { for (let d = 0; d < 7; d++) days.add(d); continue; }
    const range = tok.match(new RegExp(`^(${DAY_TOKEN})-(${DAY_TOKEN})$`));
    if (range) {
      const a = DOW_NUM[range[1]], b = DOW_NUM[range[2]];
      // Inclusive, wrapping (FRI-MON = Fri, Sat, Sun, Mon).
      for (let i = 0; i < 7; i++) { const d = (a + i) % 7; days.add(d); if (d === b) break; }
      continue;
    }
    if (tok in DOW_NUM) days.add(DOW_NUM[tok]);
  }
  return [...days].sort((x, y) => x - y);
}

const hhmmToMin = (s: string): number | null => {
  const h = Number(s.slice(0, 2)), m = Number(s.slice(2, 4));
  if (!Number.isFinite(h) || !Number.isFinite(m) || h > 24 || m > 59) return null;
  return h * 60 + m;
};

export function parseNotamSchedule(text: string): ScheduleRule[] | null {
  const up = text.toUpperCase();
  if (!HAS_SCHEDULE_RE.test(up)) return null;     // no schedule → continuous
  // "DLY 0600-1400 EXC SAT SUN": the exception days are not read, so the
  // schedule is UNREADABLE (drawn SCHED), never every day.
  // "EXC SAT SUN" / "EXC HOL" removes days from the schedule; reading it
  // without the exception would draw closures on the days it is open. An
  // "EXC EMERG" exempts traffic, not days, and is ignored here.
  if (/\bEXC(?:EPT)?\s+(?:(?:MON|TUE|WED|THU|FRI|SAT|SUN)\b|HOL|PH\b|PUBLIC\s+HOL|WEEKENDS?\b)/.test(up)) return [];
  const rules: ScheduleRule[] = [];
  SCHEDULE_CLAUSE_RE.lastIndex = 0;
  for (const m of up.matchAll(SCHEDULE_CLAUSE_RE)) {
    const days = expandDayTokens(m[1]);
    const startMin = hhmmToMin(m[2]);
    const endMin = hhmmToMin(m[3]);
    if (!days.length || startMin === null || endMin === null) continue;
    rules.push({ days, startMin, endMin });
  }
  if (!rules.length) {
    SCHEDULE_CLAUSE_TIME_FIRST_RE.lastIndex = 0;
    for (const m of up.matchAll(SCHEDULE_CLAUSE_TIME_FIRST_RE)) {
      const days = expandDayTokens(m[3]);
      const startMin = hhmmToMin(m[1]);
      const endMin = hhmmToMin(m[2]);
      if (!days.length || startMin === null || endMin === null) continue;
      rules.push({ days, startMin, endMin });
    }
  }
  return rules.length ? rules : [];               // [] = schedule present but unreadable
}

// Occurrences of a schedule inside [fromMs, toMs], already clipped.
export function scheduleOccurrences(
  rules: ScheduleRule[],
  fromMs: number,
  toMs: number,
): { fromMs: number; toMs: number }[] {
  if (toMs <= fromMs) return [];
  const out: { fromMs: number; toMs: number }[] = [];
  const d0 = new Date(fromMs);
  // Start one day early so a window that began yesterday and crosses midnight
  // is still caught. UTC midnights are exactly 86 400 000 ms apart — no DST.
  let day = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate()) - 86_400_000;
  for (; day <= toMs; day += 86_400_000) {
    const dow = new Date(day).getUTCDay();
    for (const r of rules) {
      if (!r.days.includes(dow)) continue;
      const s = day + r.startMin * 60_000;
      const e = day + r.endMin * 60_000 + (r.endMin <= r.startMin ? 86_400_000 : 0);
      const cs = Math.max(s, fromMs), ce = Math.min(e, toMs);
      if (ce > cs) out.push({ fromMs: cs, toMs: ce });
    }
  }
  return out.sort((a, b) => a.fromMs - b.fromMs);
}

const CLSD_RE = /\bCLSD\b|\bCLOSED\b/i;
const US_RE = /\bU\/S\b|\bUNSERVICEABLE\b|\bOTS\b|\bOUT OF SERVICE\b|\bINOP(?:ERATIVE)?\b/i;
const FUEL_LIM_RE = /\bFUEL\b.*(\bNOT\s+AVBL\b|\bUNAVBL\b|\bLIMITED\b|\bU\/S\b)|(\bNOT\s+AVBL\b|\bUNAVBL\b|\bLIMITED\b).*\bFUEL\b/i;
// A lighting-COMPONENT outage (covert / edge / centreline / RAI / REIL / PAPI /
// approach lights U/S) is advisory — it does NOT close the runway or an approach
// aid, so it must not become a closure-window bar (it stays a NOTAM text row).
// Electronic NAVAIDs (ILS/VOR/TACAN/DME/GS) are NOT lighting and still bar.
// LIGHT[A-Z]* / LGT[A-Z]* so a misspelt NOTAM ("THRESHOLD LIGHTIS RWY 04
// UNSERVICEABLE", ETAD W0277/26) is still lighting — it read "RWY 04 U/S".
const LIGHTING_RE = /\b(LGT[A-Z]*|LIGHT[A-Z]*|REIL|RAIL|RAI|PAPI|VASI|VGSI|APAPI|PLASI|ALSF?|MALSR?|SSAL[RF]|ODALS|RCLL|RCLS|RTIL|TDZL|HIRL|MIRL|LIRL|THR|THRESHOLD)\b|RWY\s+ALIGNMENT\s+INDICATOR/i;
const HOT_PIT_RE = /\bHOT[\s-]*PITS?\b|\bHOTPITS?\b|\bHOT\s+REFUEL(?:ING)?\b/i;

function windowKind(text: string): WindowKind | null {
  if (FUEL_LIM_RE.test(text)) return "limited";
  if (CLSD_RE.test(text)) return "closure";
  if (US_RE.test(text)) {
    if (LIGHTING_RE.test(text)) return null;
    // An ILS MONITOR out, a CAT II restriction, an obstacle light on an aid's
    // mast: the approach is still there — a text row, never an U/S bar.
    const a = readApproachNotam(text);
    if (a.effect !== "outage" && (a.aid || a.effect === "none" && /\bOBST|\bCRANE/i.test(text))) return null;
    return "unserviceable";
  }
  return null;
}

export function windowLabel(text: string, category: string): string {
  const up = text.toUpperCase();
  // The asset is the SUBJECT — what the text names first — not the first
  // keyword found. "TWY A CLSD BTN RWY 06/24 AND ILS HOLD LINE" is about
  // taxiway A; the runway and the ILS only place the closed segment. Reading
  // it as "ILS RWY 06/24" is how a shut taxiway became a lost approach and,
  // under forecast IFR, an NMC airfield (lib/notamSubject).
  // A hot pit is a refuelling point — "AERODROME LOWER HOT PIT … CLOSED" read
  // as "AERODROME LOWER HOT PI…" on the launch lane (ETAD L0080/26).
  if (HOT_PIT_RE.test(up)) return "Fuel · hot pit";
  const subject = notamSubject(up);
  if (subject === "airfield") return "Airfield";
  const rwy = up.match(/RWY\s*([0-9]{2}[LRC]?(?:\/[0-9]{2}[LRC]?)?)/);
  const navaid = up.match(/\b(ILS|LOC|VOR|TACAN|NDB|RNAV|PAPI|VASI|ALS|GLIDESLOPE|GS|DME)\b/);
  const twy = up.match(/TWY\s*([A-Z]{1,2}\d{0,2}\b)/);
  if (subject === "taxiway") return twy ? `TWY ${twy[1]}` : "Taxiway";
  if (subject === "apron") {
    return /\bHARDSTANDS?\b|\bHAS'?S\b|\bHAS\s+(?:NR\s*)?\d|HARDENED\s+AIRCRAFT\s+SHELTER/.test(up) ? "Parking / HAS"
      : /\b(?:PARKING|PRKG|DISPERSALS?)\b/.test(up) ? "Parking" : "Ramp / apron";
  }
  if (navaid) return rwy ? `${navaid[1]} RWY ${rwy[1]}` : navaid[1];
  if (rwy) return `RWY ${rwy[1]}`;
  // "RWY CLSD" with no designator — THE runway (a single-runway field).
  if (subject === "runway") return "RWY";
  if (twy) return `TWY ${twy[1]}`;
  if (/\bFUEL\b/.test(up)) return "Fuel";
  if (/\bAPRON|RAMP\b/.test(up)) return "Ramp / apron";
  if (/\bPARKING|PRKG|STAND\b/.test(up)) return "Parking";
  if (/\b(GPS|RAIM|WAAS)\b/.test(up)) return "GPS / RAIM";
  if (/\bOBST|OBSTACLE|CRANE|TOWER\b/.test(up)) return "Obstacle";
  if (/\b(PJE|PARACHUTE|PARA\s+JUMP|JUMP)\b/.test(up)) return "Parachute (PJE)";
  if (/\b(UAS|UAV|DRONE|UNMANNED|RPA)\b/.test(up)) return "UAS / drone";
  if (/\b(TFR|RESTRICTED|PROHIBITED|MOA|AIRSPACE)\b/.test(up)) return "Airspace";
  if (/\b(REIL|PAPI|VASI|ALS|EDGE\s+LIGHT|RWY\s+LIGHT|TWY\s+LIGHT|LGT|LIGHTING)\b/.test(up)) return "Lighting";
  if (/\b(DEICE|DE-ICE|ANTI-ICE)\b/.test(up)) return "De-ice";
  if (/\b(HEL|HELIPAD|HELO|PAD)\b/.test(up)) return "Helipad";
  if (/\b(TWR|CTL|CONTROL|ATC|CLNC)\b/.test(up)) return "ATC / tower";
  // Last resort — a short snippet of the NOTAM subject beats the bucket word
  // "Other", which tells the reader nothing about what actually closed.
  // The NOTAM number and series marker are not what closed ("L0076/26 NOTAMN …").
  const clean = text.trim().replace(/\s+/g, " ").replace(/^(?:[A-Z]\d{4}\/\d{2}\s+)?(?:NOTAM[NRC]\s+)?/, "").replace(/^(?:E\)\s*)/, "");
  const snippet = clean.slice(0, 22).trimEnd();
  if (!snippet) return category.charAt(0).toUpperCase() + category.slice(1);
  return snippet.length < clean.length ? `${snippet}…` : snippet;
}

const DOW_LABEL = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Range text for one bar, shared by the pane and the HTML export so they can
// never drift. Occurrences of a recurring schedule repeat at the SAME clock
// time on different days, so a bare "14:00Z-18:00Z" listed twice is ambiguous
// — prefix the weekday whenever the window does not start on the same UTC day
// the board was generated.
export function windowRangeLabel(w: ClosureWindow, nowMs: number): string {
  if (w.indeterminate) return "SCHEDULE IN NOTAM — extent not parsed";
  const z = (ms: number) => new Date(ms).toISOString().slice(11, 16) + "Z";
  const a = new Date(w.fromMs), b = new Date(nowMs);
  const sameDay = a.getUTCFullYear() === b.getUTCFullYear()
    && a.getUTCMonth() === b.getUTCMonth()
    && a.getUTCDate() === b.getUTCDate();
  const prefix = sameDay ? "" : `${DOW_LABEL[a.getUTCDay()]} `;
  const end = w.openEnded ? "UFN" : w.beyondHorizon ? "→ beyond +48h" : z(w.toMs);
  return `${prefix}${z(w.fromMs)}–${end}`;
}

const KIND_ORDER: Record<WindowKind, number> = { closure: 0, unserviceable: 1, limited: 2 };

export function closureWindows(notams: SitrepNotam[], nowMs: number, horizonH = 48): ClosureWindow[] {
  const horizonEnd = nowMs + horizonH * 3600_000;
  const out: ClosureWindow[] = [];
  for (const n of notams) {
    // An operating-hours NOTAM's schedule is when the field (or the fuel) is
    // OPEN; "OTHER TIMES CLSD" in it must not paint the open hours as closed.
    if (operatingHours(n.text)) continue;
    const kind = windowKind(n.text);
    if (!kind) continue;
    const startMs = n.start ? Date.parse(n.start) : NaN;
    const endMs = n.end ? Date.parse(n.end) : NaN;
    const hasStart = Number.isFinite(startMs);
    const hasEnd = Number.isFinite(endMs);
    if (!hasStart && !hasEnd) continue;                 // no parseable window → text row only
    const from = hasStart ? startMs : nowMs;            // already in effect
    const to = hasEnd ? endMs : horizonEnd;             // open-ended → horizon edge
    if (to <= nowMs || from >= horizonEnd || to <= from) continue;
    const base = {
      label: windowLabel(n.text, n.category),
      kind,
      text: n.text.slice(0, 160),
    };
    const clipFrom = Math.max(from, nowMs);
    const clipTo = Math.min(to, horizonEnd);

    // A day/hour schedule inside the validity span wins over the span itself.
    const rules = parseNotamSchedule(n.text);
    if (rules && rules.length > 0) {
      for (const occ of scheduleOccurrences(rules, clipFrom, clipTo)) {
        out.push({ ...base, fromMs: occ.fromMs, toMs: occ.toMs, openEnded: false, beyondHorizon: false, recurring: true });
      }
      // No occurrence inside the horizon means the condition simply isn't in
      // effect in the next 48 h. Drawing nothing is the correct answer — the
      // NOTAM still shows in the text list above.
      continue;
    }
    if (rules && rules.length === 0) {
      // Schedule markers present but the times didn't parse. A solid bar here
      // would be exactly the guess this timeline promises never to make, so
      // mark it indeterminate and let the UI draw it as "extent unknown".
      out.push({ ...base, fromMs: clipFrom, toMs: clipTo, openEnded: !hasEnd, beyondHorizon: hasEnd && endMs > horizonEnd, indeterminate: true });
      continue;
    }
    out.push({
      ...base,
      fromMs: clipFrom,
      toMs: clipTo,
      openEnded: !hasEnd,
      beyondHorizon: hasEnd && endMs > horizonEnd,
    });
  }
  return out
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.fromMs - b.fromMs)
    .slice(0, 24);   // a scheduled closure emits one bar PER occurrence, not one per NOTAM
}

// ── Operating hours / PPR (the ops timeline's NOTAM lane only) ────────────
// "AD HR OF OPS 0600-2200 MON-FRI" says when the field is OPEN, so the hours
// that limit are the COMPLEMENT of the schedule inside the notice's validity.
// Kept out of closureWindows (and so out of the mission-impact derivation and
// the field-closed state): a field that shuts every night is routine, and a
// nightly NMC would be the Christmas tree. The ops timeline draws them; the
// planner decides. Contract UNVERIFIED against live DAIP text — the forms read
// are the ICAO abbreviations; an hours NOTAM whose times do not parse is drawn
// as an unreadable schedule (SCHED), never as open or closed.

export interface OperatingHours { subject: "airfield" | "fuel"; rules: ScheduleRule[] }

const AD_HOURS_RE = /\b(?:AD|AERODROME|AIRPORT|AIRFIELD)\b[^.]{0,24}?\b(?:(?:HR|HRS|HOURS)\s+(?:OF\s+)?(?:OPS?|OPR|OPERATIONS?|SER|SERVICE)|(?:OPR|OPS)\s+(?:HR|HRS|HOURS)|OPN|OPEN|AVBL)\b/;
const FUEL_HOURS_RE = /\bFUEL(?:LING)?\b[^.]{0,30}?\b(?:(?:HR|HRS|HOURS)\s+(?:OF\s+)?(?:OPS?|OPR|OPERATIONS?|SER|SERVICE)|AVBL|AVAILABLE)\b/;
const AD_CLOSED_RE = /\b(?:AD|AERODROME|AIRPORT|AIRFIELD)\s+(?:CLSD|CLOSED)\b/;
const NOT_AVBL_RE = /\b(?:NOT\s+AVBL|UNAVBL|NOT\s+AVAILABLE)\b/;

/** The operating-hours reading of a NOTAM, or null when it is not one. A
 *  schedule must be present (an hours NOTAM with no times says nothing about
 *  WHEN); rules [] = present but unreadable. */
export function operatingHours(text: string): OperatingHours | null {
  const up = (text ?? "").toUpperCase().replace(/\s+/g, " ");
  const sched = parseNotamSchedule(up);
  if (!sched) return null;
  if (NOT_AVBL_RE.test(up)) return null;          // "FUEL NOT AVBL 2200-0600" is a limited window, not hours
  // "AD CLSD DUE WIP, AVBL FOR EMERG ONLY. MON-FRI 0600-1600" is a CLOSURE
  // with exceptions, not opening hours (read as hours, the field read OPEN).
  if (AD_CLOSED_RE.test(up)) return null;
  if (AD_HOURS_RE.test(up) && !/\b(?:TWY|TAXIWAY|RWY|APRON)\b[^.]{0,12}\b(?:OPN|AVBL)\b/.test(up)) return { subject: "airfield", rules: sched };
  if (FUEL_HOURS_RE.test(up)) return { subject: "fuel", rules: sched };
  return null;
}

const PPR_RE = /\bPPR\b|\bPRIOR\s+PERMISSION\s+REQUIRED\b/;

/** Windows the ops timeline adds to closureWindows: the hours OUTSIDE a
 *  published operating schedule (airfield → closure, fuel → limited) and a
 *  PPR note over the notice's validity. Same clipping and validity rules. */
export function hoursWindows(notams: SitrepNotam[], nowMs: number, horizonH = 72): ClosureWindow[] {
  const horizonEnd = nowMs + horizonH * 3600_000;
  const out: ClosureWindow[] = [];
  for (const n of notams) {
    const startMs = n.start ? Date.parse(n.start) : NaN;
    const endMs = n.end ? Date.parse(n.end) : NaN;
    const from = Math.max(Number.isFinite(startMs) ? startMs : nowMs, nowMs);
    const to = Math.min(Number.isFinite(endMs) ? endMs : horizonEnd, horizonEnd);
    if (to <= from) continue;
    const text = n.text.slice(0, 160);
    const oh = operatingHours(n.text);
    if (oh) {
      const label = oh.subject === "airfield" ? "Airfield hours" : "Fuel hours";
      const kind: WindowKind = oh.subject === "airfield" ? "closure" : "limited";
      if (!oh.rules.length) {
        out.push({ label, kind, fromMs: from, toMs: to, openEnded: !Number.isFinite(endMs), beyondHorizon: Number.isFinite(endMs) && endMs > horizonEnd, text, indeterminate: true });
        continue;
      }
      // The complement of the open occurrences inside [from, to].
      let cursor = from;
      for (const occ of scheduleOccurrences(oh.rules, from, to)) {
        if (occ.fromMs > cursor) out.push({ label, kind, fromMs: cursor, toMs: occ.fromMs, openEnded: false, beyondHorizon: false, text, recurring: true });
        cursor = Math.max(cursor, occ.toMs);
      }
      if (cursor < to) out.push({ label, kind, fromMs: cursor, toMs: to, openEnded: false, beyondHorizon: false, text, recurring: true });
      continue;
    }
    const up = n.text.toUpperCase();
    if (PPR_RE.test(up) && /\b(?:AD|AERODROME|AIRPORT|AIRFIELD|ARR|DEP|ACFT|FLT|OPS)\b/.test(up)) {
      out.push({ label: "PPR", kind: "limited", fromMs: from, toMs: to, openEnded: !Number.isFinite(endMs), beyondHorizon: Number.isFinite(endMs) && endMs > horizonEnd, text });
    }
  }
  return out.sort((a, b) => a.fromMs - b.fromMs).slice(0, 24);
}

/** Everything the ops timeline's NOTAM lane draws: closures, outages and
 *  limits (closureWindows) plus operating hours and PPR (hoursWindows). */
export function timelineClosures(notams: SitrepNotam[], nowMs: number, horizonH = 72): ClosureWindow[] {
  return [...closureWindows(notams, nowMs, horizonH), ...hoursWindows(notams, nowMs, horizonH)];
}

const zHhmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getUTCHours()).padStart(2, "0")}${String(d.getUTCMinutes()).padStart(2, "0")}Z`;
};

// Runway/airfield closure windows that overlap a forecast IFR/LIFR segment —
// the "single-runway ops in instrument conditions" trap the text list hides.
export function windowConflicts(windows: ClosureWindow[], segments: TafSegment[]): string[] {
  const out: string[] = [];
  for (const w of windows) {
    if (w.kind !== "closure") continue;
    if (w.indeterminate) continue;   // unknown extent → cannot assert a weather overlap
    if (!/^RWY|^Airfield/.test(w.label)) continue;
    let worst: TafSegment | null = null;
    for (const s of segments) {
      if (s.cat !== "IFR" && s.cat !== "LIFR") continue;
      if (s.fromMs < w.toMs && s.toMs > w.fromMs) {
        if (!worst || CAT_RANK[s.cat] > CAT_RANK[worst.cat]) worst = s;
      }
    }
    if (worst) {
      out.push(`${w.label} ${w.kind} (${zHhmm(w.fromMs)}–${w.openEnded ? "UFN" : zHhmm(w.toMs)}) overlaps forecast ${worst.cat} (${zHhmm(worst.fromMs)}–${zHhmm(worst.toMs)})`);
    }
  }
  return [...new Set(out)].slice(0, 3);
}

// ─── Status LEDs ─────────────────────────────────────────────────────────────

export type Led = "g" | "a" | "r" | "u";

export function wxLed(catNow: FlightCategory | null, tafWorst: FlightCategory | null, alertCount: number, severeAlert: boolean): Led {
  if (!catNow && !tafWorst && alertCount === 0) return "u";
  if (catNow === "LIFR" || severeAlert) return "r";
  if (catNow === "IFR" || tafWorst === "IFR" || tafWorst === "LIFR" || alertCount > 0) return "a";
  if (catNow === "UNKNOWN" && !tafWorst) return "u";
  return "g";
}

export function opsLed(configured: boolean, live: boolean, limiting: boolean, fieldClosed: boolean): Led {
  if (!configured || !live) return "u";
  if (fieldClosed) return "r";
  if (limiting) return "a";
  return "g";
}

export function threatLed(composite: string | null): Led {
  if (composite === "red") return "r";
  if (composite === "amber") return "a";
  if (composite === "green") return "g";
  return "u";
}

// The Spectrum LED at the field (docs/REVIEW-CYBER-SPACE.md §3.2): PNT at
// the airfield (GPSJam cell level, RAIM outages), the space-weather ops
// impact, and KEV hits on the declared edge vendors. Worst wins; a field
// sitting in a HIGH interference cell is red; UNKNOWN only when nothing
// reported at all. Space weather is environment — it colours this LED and
// the LIMFAC, never an I&W level.
// Structural view of the SITREP's spectrum block (declared in lib/sitrep,
// which is server-only — this module stays client-safe).
export interface SpectrumLite {
  pnt: { live: boolean; cellLevel: number; raim: string[]; notams?: { live: boolean; affecting: number } };
  spaceWx: { live: boolean; impacts: { label: string; led: Led; now: string }[] };
  edge: { declared: boolean; live: boolean; hits: { vendor: string; ransomware: boolean }[] };
}

// One-line driver for the Spectrum tile — the same derivation the pane's
// status strip, the tile summary and the HTML export use.
export function spectrumShort(s: SpectrumLite | null | undefined): string {
  if (!s) return "spectrum not assessed";
  if (s.pnt.live && s.pnt.cellLevel >= 2) return "field inside a HIGH GPS-interference cell";
  const worstWx = s.spaceWx.impacts.find((i) => i.led === "r") ?? s.spaceWx.impacts.find((i) => i.led === "a");
  if (worstWx && worstWx.led === "r") return `space wx: ${worstWx.label} ${worstWx.now.split(":")[0]}`;
  if (s.edge.declared && s.edge.live && s.edge.hits.some((h) => h.ransomware)) return `KEV in ransomware use on ${s.edge.hits.find((h) => h.ransomware)!.vendor}`;
  if (s.pnt.live && s.pnt.cellLevel === 1) return "field inside a moderate GPS-interference cell";
  if (s.pnt.notams?.live && s.pnt.notams.affecting > 0) return `GPS NOTAM in effect at the field (${s.pnt.notams.affecting}) — GPS approaches affected`;
  if (s.pnt.raim.length) return `${s.pnt.raim.length} RAIM outage NOTAM${s.pnt.raim.length === 1 ? "" : "s"}`;
  if (worstWx) return `space wx: ${worstWx.label} ${worstWx.now.split(":")[0]}`;
  if (s.edge.declared && s.edge.live && s.edge.hits.length) return `${s.edge.hits.length} KEV entr${s.edge.hits.length === 1 ? "y" : "ies"} on declared vendors`;
  if (!s.pnt.live && !s.spaceWx.live && !(s.edge.declared && s.edge.live)) return "spectrum sensors unreachable — UNKNOWN";
  const parts = [s.pnt.live ? "no GPS interference at field" : "GPSJam unreachable", s.spaceWx.live ? "space wx quiet" : "SWPC unreachable", !s.edge.declared ? "no vendors declared" : s.edge.live ? "no KEV hits" : "KEV unreachable"];
  return parts.join(" · ");
}

export function spectrumLed(i: {
  pntLive: boolean; cellLevel: number; raimCount: number;
  /** DAIP GPS NOTAMs in effect at the field at approach level (lib/gpsNotams). */
  gpsNotamCount?: number;
  spaceWx: Led; edge: Led;
}): Led {
  const rank: Record<Led, number> = { u: 0, g: 1, a: 2, r: 3 };
  let pnt: Led = i.pntLive ? (i.cellLevel >= 2 ? "r" : i.cellLevel === 1 ? "a" : "g") : "u";
  if ((i.raimCount > 0 || (i.gpsNotamCount ?? 0) > 0) && rank[pnt] < rank.a) pnt = "a";
  const all: Led[] = [pnt, i.spaceWx, i.edge];
  if (all.every((l) => l === "u")) return "u";
  return all.reduce((w, l) => (rank[l] > rank[w] ? l : w), "g" as Led);
}
