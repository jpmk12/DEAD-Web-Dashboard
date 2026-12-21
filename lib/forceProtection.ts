// Force Protection Watch — fuses the threat layers the app already collects into
// a per-location posture for the bases/locations where the user's forces fly &
// operate (UserPrefs.forceLocations). Answers "where are my people & tails, and
// which spots need my attention today?" across combatant commands.
//
// Design: assessLocation() is PURE (takes pre-fetched context) so the scoring
// thresholds are unit-tested without the network; getForceProtection() fetches
// the shared context once and maps every location through it. No new external
// feeds in Phase 1 — every source here is already used by the Crisis map.

import { routineNotamReason } from "./notamSubject";
import type { ForceLocation, CountryWatch, DisasterEvent, SevereThreat, TropicalSystem, LocationHazard, TravelAdvisory } from "./types";
import { countryCentroid } from "./countryCentroids";
import type { ConflictPoint } from "./conflictEvents";
import type { AcledEvent } from "./acled";
import type { InformPoint } from "./inform";
import type { GpsHex } from "./gpsjam";
import { haversineKm, getDisasters } from "./disasters";
import { getWeatherThreats, type NamedPoint } from "./severeWeather";
import { getConflictPoints } from "./conflictEvents";
import { getAcledEvents } from "./acled";
import { getInformPoints } from "./inform";
import { getGpsInterference, gpsLevelAt } from "./gpsjam";
import { getFlightCategories, getTafOutlook, CAT_RANK, type AviationWx, type TafOutlook } from "./aviationWx";
import { getNotams, startsInLabel, type Notam } from "./notams";
import { airfieldRunways } from "./ourAirports";
import { runwayClosureRead } from "./runwayClosure";
import { getAllStateAdvisories } from "./stateAdvisories";
import { civilCalendarEvents } from "./civilCalendar";
import { getHealthEvents, type HealthEvent } from "./health";
import { getConflictNewsByCountry, type ConflictNewsSignal } from "./conflictNews";
import { getPreviousComposites, getPostureHistory, recordPosture, postureKey } from "./forcePostureHistory";
import { classifyChronicity, WINDOW_DAYS, type ChronicityResult } from "./chronicity";

import { SEVERITY_RANK, byWorstFirst, worseOf, type Severity } from "./severity";
// Re-exported so the many `import type { Severity } from "./forceProtection"`
// sites keep working; the vocabulary itself now lives in lib/severity.ts.
export type { Severity };

// What counts as "elevated" for chronicity. UNKNOWN is deliberately NOT
// elevated: a dead feed must never accumulate into a chronic claim, which
// would manufacture a condition out of missing data.
const isElevated = (s: Severity): boolean => s === "amber" || s === "red";
export type ForceCategory = "conflict" | "weather" | "gps" | "airspace" | "civil" | "hazard";

export const CATEGORY_LABEL: Record<ForceCategory, string> = {
  conflict: "Conflict",
  weather: "Aviation Wx",
  gps: "GPS / Comms",
  airspace: "Airspace / NOTAM",
  civil: "Civil / Diplomatic",
  hazard: "Hazard",
};

export interface CategoryAssessment {
  category: ForceCategory;
  severity: Severity;
  signals: string[]; // human-readable drivers, worst first
  links?: { label: string; url: string }[]; // source links for verification
}

export interface ForceAssessment {
  id: string;
  label: string;
  country: string;
  cocom: string;
  kind: "country" | "base";  // country of interest vs pinned base
  lat: number;
  lon: number;
  icao?: string;
  note?: string;
  transient: boolean;        // has a presence window
  previousComposite?: Severity; // prior day's composite, only when it changed
  chronicity?: ChronicityResult; // how long this has been elevated (omitted when quiet)
  composite: Severity;       // worst category
  score: number;             // 0-100 for ranking within a severity tier
  topDriver: string;         // one-line headline ("Conflict — ...")
  categories: CategoryAssessment[];
}

export interface ForceContext {
  disasters: DisasterEvent[];
  threats: SevereThreat[];
  tropical: TropicalSystem[];
  hazards: LocationHazard[];
  advisories: TravelAdvisory[];
  conflict: ConflictPoint[];
  acled: AcledEvent[];
  inform: InformPoint[];
  gps: GpsHex[];
  aviation: Record<string, AviationWx>; // decoded METAR flight category, keyed by ICAO
  aviationTaf: Record<string, TafOutlook>; // worst forecast flight cat next ~18h, by ICAO
  notams: Record<string, Notam[]>;      // NOTAMs keyed by ICAO (DAIP)
  /** Open runways per ICAO (OurAirports); absent = count UNKNOWN. A closure
   *  of a field's only runway is the field closed, never "single-runway". */
  runwayCounts?: Record<string, number>;
  notamsConfigured: boolean;            // DoD CA bundle present → airspace category enabled
  health: HealthEvent[];                // WHO Disease Outbreak News
  conflictNews: Record<string, ConflictNewsSignal>; // active-conflict news signal, keyed by lowercased country
  nowMs: number;                        // evaluation time (civil calendar lookahead)
  // Per-source liveness: distinguishes "checked, clean" from "couldn't check".
  // A category whose source(s) weren't live scores UNKNOWN, never green — so a
  // downed feed never reads as "all clear" (the cardinal safety rule). Sources
  // that can't tell down-from-empty (conflict/advisories/etc. swallow errors to
  // []) are best-effort and assumed live; gps/weather/notams report real liveness.
  live: { weather: boolean; gps: boolean; notams: boolean };
}

export interface ForceProtectionResult {
  assessments: ForceAssessment[];
  generatedAt: string;
  sources: { gps: boolean; acled: boolean; aviationWx: boolean; notams: "live" | "down" | "off"; conflict: "ucdp" | "reliefweb" | "none" };
}

// Rank orders BOTH for sorting and for "worst category" rollup. UNKNOWN sits
// between green and amber: a blind spot deserves a look, but never outranks a
// known amber/red, and never counts as clear.
// `worse` is only ever called among KNOWN severities (unknown is filtered out
// before rollup). worseOf keeps the original `>=` tie rule.
const worse = worseOf;

// Loose country-name match (normalize, substring either way). Mirrors the loose
// matching used elsewhere for centroid/advisory lookups.
function countryMatch(a: string, b: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, "").replace(/\b(the|of|republic|democratic|peoples?)\b/g, "").trim();
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
}

// ── Per-location scoring (pure) ──────────────────────────────────────────────

// A force location is "active" now unless its presence window has ended.
export function isForceLocationActive(loc: ForceLocation, nowMs: number): boolean {
  if (!loc.end) return true;
  const end = Date.parse(`${loc.end}T23:59:59Z`);
  return !Number.isFinite(end) || end >= nowMs;
}

// Active-conflict news signal for this location's country (timeliest source —
// catches a war the structured datasets are still blind to). Looked up by name.
function conflictNewsFor(loc: ForceLocation, ctx: ForceContext): ConflictNewsSignal | undefined {
  const key = loc.country.trim().toLowerCase();
  if (ctx.conflictNews[key]) return ctx.conflictNews[key];
  for (const [k, v] of Object.entries(ctx.conflictNews)) if (countryMatch(k, loc.country)) return v;
  return undefined;
}

function assessConflict(loc: ForceLocation, ctx: ForceContext): CategoryAssessment {
  const signals: string[] = [];
  let sev: Severity = "green";
  const byCountry = (loc.kind ?? "base") === "country";
  const links: { label: string; url: string }[] = [];

  // News-driven active-conflict signal FIRST — it's the freshest read and the
  // only one that catches a sudden war (ACLED <12mo embargo, UCDP lag, INFORM
  // structural). Escalation phrasing → red; lower-intensity conflict news → amber.
  const news = conflictNewsFor(loc, ctx);
  if (news && news.count > 0) {
    const head = news.latest ? `"${news.latest.title.slice(0, 90)}"` : `${news.count} report${news.count > 1 ? "s" : ""}`;
    signals.push(`Active conflict reporting: ${head} [news]`);
    if (news.escalation) sev = worse(sev, "red");
    else if (news.count >= 2) sev = worse(sev, "amber");
    if (news.latest) links.push({ label: news.latest.source.replace(" · local", "") || "news", url: news.latest.link });
  }

  // Structured strikes (ACLED) — precise, highest fidelity when available.
  // Country watch: every in-country event; base: only those within ~400 km.
  const strikes = byCountry
    ? ctx.acled.filter((e) => countryMatch(e.country, loc.country)).map((e) => ({ e, km: null as number | null }))
    : ctx.acled.map((e) => ({ e, km: Math.round(haversineKm(loc.lat, loc.lon, e.lat, e.lon)) as number | null }))
        .filter((x) => (x.km as number) <= 400).sort((a, b) => (a.km as number) - (b.km as number));
  const topStrikes = byCountry ? [...strikes].sort((a, b) => b.e.fatalities - a.e.fatalities) : strikes;
  for (const { e, km } of topStrikes.slice(0, 2)) {
    signals.push(`${e.subType || "Strike"}${km != null ? ` ~${km}km` : ` (${e.country})`}${e.fatalities > 0 ? ` ${e.fatalities} killed` : ""} [ACLED]`);
    if ((km != null && km <= 250) || e.fatalities >= 5) sev = worse(sev, "red");
    else sev = worse(sev, "amber");
  }

  // Conflict events (UCDP precise points, or ReliefWeb country-level fallback).
  if (strikes.length === 0) {
    const conflicts = byCountry
      ? ctx.conflict.filter((c) => countryMatch(c.name, loc.country) || (c.title ? countryMatch(c.title, loc.country) : false)).map((c) => ({ c, km: null as number | null }))
      : ctx.conflict.map((c) => ({ c, km: Math.round(haversineKm(loc.lat, loc.lon, c.lat, c.lon)) as number | null }))
          .filter((x) => (x.km as number) <= 400).sort((a, b) => (a.km as number) - (b.km as number));
    for (const { c, km } of conflicts.slice(0, 2)) {
      signals.push(`${c.title || c.name}${km != null ? ` ~${km}km` : ""}${c.count > 1 ? ` (${c.count} fatalities)` : ""}`);
      if (((km != null && km <= 200) || byCountry) && c.count >= 10) sev = worse(sev, "red");
      else sev = worse(sev, "amber");
    }
  }

  // INFORM structural risk (0-10) — baseline even with no live events.
  const inform = ctx.inform.find((p) => countryMatch(p.country, loc.country));
  if (inform) {
    signals.push(`INFORM risk ${inform.score.toFixed(1)}/10`);
    if (inform.score >= 6.5) sev = worse(sev, "red");
    else if (inform.score >= 4.5) sev = worse(sev, "amber");
  }

  if (topStrikes.length) links.push({ label: "ACLED", url: "https://acleddata.com/dashboard/" });
  const ucdpLink = (strikes.length === 0 ? ctx.conflict.find((c) => c.url && (byCountry ? countryMatch(c.name, loc.country) : true)) : undefined)?.url;
  if (ucdpLink) links.push({ label: "UCDP", url: ucdpLink });
  return { category: "conflict", severity: sev, signals, ...(links.length ? { links } : {}) };
}

const FLIGHT_CAT_SEV: Record<string, Severity> = { LIFR: "red", IFR: "amber", MVFR: "amber", VFR: "green", UNKNOWN: "green" };

function assessWeather(loc: ForceLocation, ctx: ForceContext): CategoryAssessment {
  if (!ctx.live.weather) return { category: "weather", severity: "unknown", signals: ["Weather feeds unavailable — conditions UNKNOWN"] };
  const signals: string[] = [];
  let sev: Severity = "green";

  // Current observed flight category at the base (decoded METAR) — the most
  // direct "can we shoot the approach" read when an ICAO is set. MVFR is a soft
  // amber; IFR amber; LIFR red.
  if (loc.icao) {
    const wx = ctx.aviation[loc.icao.toUpperCase()];
    if (wx && wx.flightCategory !== "VFR" && wx.flightCategory !== "UNKNOWN") {
      const bits = [
        wx.ceilingFt != null ? `ceil ${wx.ceilingFt}ft` : null,
        wx.visMi != null ? `vis ${wx.visMi}sm` : null,
        wx.gustKt != null ? `gust ${wx.gustKt}kt` : (wx.windKt != null ? `wind ${wx.windKt}kt` : null),
      ].filter(Boolean);
      signals.push(`${wx.flightCategory}${bits.length ? ` (${bits.join(", ")})` : ""}`);
      sev = worse(sev, FLIGHT_CAT_SEV[wx.flightCategory] ?? "amber");
    }

    // Anticipatory TAF: forecast deterioration (IFR/LIFR) in the next ~18h that's
    // worse than what's observed now — amber (it's a forecast, not an ob).
    const taf = ctx.aviationTaf[loc.icao.toUpperCase()];
    const nowRank = wx ? CAT_RANK[wx.flightCategory] : -1;
    if (taf && CAT_RANK[taf.worst] > Math.max(nowRank, CAT_RANK.MVFR)) {
      const when = taf.fromISO ? new Date(taf.fromISO).toUTCString().slice(17, 22) + "Z" : "soon";
      signals.push(`TAF: ${taf.worst} forecast by ${when}`);
      sev = worse(sev, "amber");
    }
  }

  // Open-Meteo model hazards (worldwide, aviation-relevant: crosswind gusts,
  // IFR/LIFR vis, convection, ice, temp extremes) — keyed by the base label.
  const hz = ctx.hazards.find((h) => h.label === loc.label);
  if (hz) {
    signals.push(...hz.flags);
    sev = worse(sev, hz.severity === "severe" ? "red" : "amber");
  }

  // NWS active alerts (US territory) covering this base.
  for (const t of ctx.threats.filter((x) => x.locations.includes(loc.label)).slice(0, 2)) {
    signals.push(`${t.event}${t.tier === "warning" ? " (warning)" : ""}`);
    sev = worse(sev, t.lifeThreatening || t.severity === "Extreme" ? "red" : "amber");
  }

  // Tropical systems within reach.
  for (const tc of ctx.tropical) {
    if (tc.lat == null || tc.lon == null) continue;
    const km = Math.round(haversineKm(loc.lat, loc.lon, tc.lat, tc.lon));
    if (km > 800) continue;
    signals.push(`${tc.category} ${tc.name} ~${km}km${tc.intensityKt ? ` ${tc.intensityKt}kt` : ""}`);
    sev = worse(sev, km <= 400 ? "red" : "amber");
  }

  return { category: "weather", severity: sev, signals };
}

function assessGps(loc: ForceLocation, ctx: ForceContext): CategoryAssessment {
  // Two complementary sources: GPSJam = OBSERVED interference; RAIM NOTAMs =
  // PREDICTED outages. Cardinal rule: a down feed is UNKNOWN, never "clear".
  const raimNotams = loc.icao ? (ctx.notams[loc.icao.toUpperCase()] ?? []).filter((n) => n.category === "gps_raim") : [];
  const signals: string[] = [];
  let sev: Severity = "green";

  // Observed (GPSJam).
  if (ctx.live.gps) {
    const level = gpsLevelAt(loc.lat, loc.lon, ctx.gps);
    if (level >= 2) { signals.push("High GPS interference (GPSJam)"); sev = worse(sev, "red"); }
    else if (level === 1) { signals.push("Moderate GPS interference (GPSJam)"); sev = worse(sev, "amber"); }
  }

  // Predicted (RAIM NOTAMs) — only meaningful when NOTAMs are live.
  if (ctx.live.notams && loc.icao) {
    for (const n of raimNotams.slice(0, 2)) {
      const w = n.raimWindows?.length ? ` ${n.raimWindows.join(", ")}` : "";
      const soon = startsInLabel(n, ctx.nowMs);
      signals.push(`RAIM outage NOTAM${w}${soon ? ` (starts in ${soon})` : ""}`);
      sev = worse(sev, "amber");
    }
  }

  // Liveness: if BOTH the observed feed and (when configured) the NOTAM feed are
  // down, we genuinely couldn't check → UNKNOWN. If GPSJam is down but NOTAMs are
  // live (or vice-versa) we still have a partial read; flag the gap in a signal.
  const gpsBlind = !ctx.live.gps;
  const raimBlind = ctx.notamsConfigured && !ctx.live.notams;
  if (gpsBlind && (raimBlind || !ctx.notamsConfigured)) {
    return { category: "gps", severity: "unknown", signals: ["GPS interference feed unavailable — status UNKNOWN (check FAA SAPT for RAIM)"] };
  }
  if (gpsBlind) signals.push("Observed-interference feed down — RAIM only");
  else if (raimBlind) signals.push("RAIM NOTAM feed down — observed only");
  return { category: "gps", severity: sev, signals };
}

const AIRSPACE_CATS = new Set<Notam["category"]>(["runway", "approach", "airspace", "obstacle"]);

function assessAirspace(loc: ForceLocation, ctx: ForceContext): CategoryAssessment {
  // Only present when NOTAMs are configured (else omitted, not a blind spot).
  if (!ctx.live.notams) return { category: "airspace", severity: "unknown", signals: ["NOTAM feed unavailable — airfield/airspace status UNKNOWN"] };
  const list = loc.icao ? (ctx.notams[loc.icao.toUpperCase()] ?? []) : [];
  const signals: string[] = [];
  let sev: Severity = "green";
  const count = loc.icao ? (ctx.runwayCounts?.[loc.icao.toUpperCase()] ?? 0) : 0;
  // Routine NOTAMs (obstacles, markings, REIL / edge lighting) limit nothing
  // and are counted, never coloured (lib/notamSubject routineNotamReason —
  // review 2026-12-19: four such NOTAMs made four bases' airspace axis amber).
  const relevant = list.filter((x) => AIRSPACE_CATS.has(x.category));
  const routine = relevant.filter((x) => x.category !== "runway" || !x.runwaysClosed?.length).filter((x) => routineNotamReason(x.text));
  for (const n of relevant.filter((x) => !routine.includes(x)).slice(0, 3)) {
    // A runway CLOSURE is judged against now and the field's runway count
    // (lib/runwayClosure): red only while the sole runway (or one of an
    // unknown count) is closed NOW; a scheduled closure later is amber for a
    // sole runway, a note otherwise. Other runway/approach/airspace items
    // that are not routine (an aid U/S, approach lighting, PAPI) are amber.
    if (n.category === "runway" && n.runwaysClosed?.length) {
      const label = n.runwaysClosed.includes("ALL") ? "RWY" : `RWY ${n.runwaysClosed.join(", ")}`;
      const r = runwayClosureRead(n, ctx.nowMs, count, label);
      if (r.timing === "expired") continue;
      sev = worse(sev, r.severity);
      signals.push(r.text);
      continue;
    }
    sev = worse(sev, "amber");
    const soon = startsInLabel(n, ctx.nowMs); // tag upcoming NOTAMs
    const base = n.text.replace(/\s+/g, " ").slice(0, 90);
    signals.push(soon ? `${base} — starts in ${soon}` : base);
  }
  if (routine.length) signals.push(`${routine.length} routine NOTAM${routine.length === 1 ? "" : "s"} (obstacles, markings, lighting) — not an access limit`);
  return { category: "airspace", severity: sev, signals };
}

function assessCivil(loc: ForceLocation, ctx: ForceContext): CategoryAssessment {
  const signals: string[] = [];
  let sev: Severity = "green";
  // State advisory level for the base country (all levels available now).
  const links: { label: string; url: string }[] = [];
  // A permanent Level-4 baseline (e.g. Iran) is amber on its own, but when active
  // hostilities are being reported it escalates to red — the State level can't
  // distinguish "always dangerous" from "war started today", so the news does.
  const hostilities = !!conflictNewsFor(loc, ctx)?.escalation;
  const adv = ctx.advisories.find((a) => countryMatch(a.country, loc.country));
  if (adv) {
    if (adv.orderedDeparture) { signals.push(`State: ordered departure (${adv.country})`); sev = worse(sev, "red"); }
    else if (adv.authorizedDeparture) { signals.push(`State: authorized departure (${adv.country})`); sev = worse(sev, "red"); }
    else if (adv.level === 4) { signals.push(`State: Level 4 — Do Not Travel${hostilities ? " · active hostilities reported" : ""}`); sev = worse(sev, hostilities ? "red" : "amber"); }
    else if (adv.level === 3) { signals.push("State: Level 3 — Reconsider Travel"); sev = worse(sev, "amber"); }
    if (adv.link) links.push({ label: "State advisory", url: adv.link });
  }
  // Cultural / civil calendar — observances, national days, elections that raise
  // force-protection posture or sensitivity (amber; they're context, not threats).
  // Historical anniversaries are forward-looking AWARENESS (surfaced in the
  // Regional tab); on the board they only matter on the day itself, so an upcoming
  // anniversary is skipped here rather than ambering every location for weeks.
  if (loc.country) {
    for (const e of civilCalendarEvents(loc.country, ctx.nowMs).slice(0, 3)) {
      if (e.kind === "anniversary" && !e.active) continue;
      signals.push(e.active ? `${e.label} — active` : `${e.label} in ${e.daysUntil}d`);
      sev = worse(sev, "amber");
    }
  }
  return { category: "civil", severity: sev, signals, ...(links.length ? { links } : {}) };
}

function assessHazard(loc: ForceLocation, ctx: ForceContext): CategoryAssessment {
  const signals: string[] = [];
  let sev: Severity = "green";
  const byCountry = (loc.kind ?? "base") === "country";
  // Country watch: disasters whose country matches; base: those within ~500 km.
  const near = byCountry
    ? ctx.disasters.filter((d) => d.country && countryMatch(d.country, loc.country)).map((d) => ({ d, km: null as number | null }))
    : ctx.disasters.filter((d) => d.lat != null && d.lon != null)
        .map((d) => ({ d, km: Math.round(haversineKm(loc.lat, loc.lon, d.lat as number, d.lon as number)) as number | null }))
        .filter((x) => (x.km as number) <= 500).sort((a, b) => (a.km as number) - (b.km as number));
  const links: { label: string; url: string }[] = [];
  for (const { d, km } of near.slice(0, 2)) {
    signals.push(`${d.type} (${d.severity})${km != null ? ` ~${km}km` : ""}`);
    if (d.severity === "red" && (km == null || km <= 300)) sev = worse(sev, "red");
    else sev = worse(sev, "amber");
    if (d.link) links.push({ label: d.type, url: d.link });
  }
  // WHO Disease Outbreak News in the base country — force-health posture (amber).
  for (const h of ctx.health.filter((e) => countryMatch(e.country, loc.country)).slice(0, 2)) {
    signals.push(`WHO: ${h.disease} outbreak (${h.country})`);
    sev = worse(sev, "amber");
    if (h.link) links.push({ label: "WHO", url: h.link });
  }
  return { category: "hazard", severity: sev, signals, ...(links.length ? { links } : {}) };
}

// Rank score within a severity tier: weighted count of category severities so a
// base RED in two categories sorts above one RED in a single category.
function rankScore(categories: CategoryAssessment[]): number {
  return categories.reduce((s, c) => s + SEVERITY_RANK[c.severity] * 20 + c.signals.length, 0);
}

export function assessLocation(loc: ForceLocation, ctx: ForceContext): ForceAssessment {
  // Airfield-specific categories (aviation wx, GPS, airspace/NOTAM) only apply
  // when an ICAO is given — i.e. a pinned base. A country watch is scored purely
  // from country-keyed sources (conflict, civil/diplomatic, hazard).
  const hasAirfield = !!loc.icao;
  const categories = [
    assessConflict(loc, ctx),
    ...(hasAirfield ? [assessWeather(loc, ctx), assessGps(loc, ctx)] : []),
    // Airspace/NOTAM needs an airfield AND the DAIP feed configured.
    ...(hasAirfield && ctx.notamsConfigured ? [assessAirspace(loc, ctx)] : []),
    assessCivil(loc, ctx),
    assessHazard(loc, ctx),
  ];
  // Composite = worst KNOWN category. If nothing could be checked, the whole
  // location is UNKNOWN (a blind spot), not green.
  const known = categories.filter((c) => c.severity !== "unknown");
  const composite: Severity = known.length === 0 ? "unknown" : known.reduce<Severity>((acc, c) => worse(acc, c.severity), "green");
  // Headline: worst category with a signal (red/amber beat unknown beat green).
  const driver = [...categories]
    .filter((c) => c.signals.length > 0)
    .sort((a, b) => byWorstFirst(a.severity, b.severity))[0];
  const blind = categories.filter((c) => c.severity === "unknown").map((c) => CATEGORY_LABEL[c.category]);
  const topDriver = composite === "green" && blind.length
    ? `No active signals — blind on ${blind.join(", ")}`
    : driver ? `${CATEGORY_LABEL[driver.category]} — ${driver.signals[0]}` : "No active threat signals";
  return {
    id: loc.id, label: loc.label, country: loc.country, cocom: loc.cocom, kind: loc.kind ?? "base",
    lat: loc.lat, lon: loc.lon, ...(loc.icao ? { icao: loc.icao } : {}), ...(loc.note ? { note: loc.note } : {}),
    transient: !!(loc.start || loc.end),
    composite, score: rankScore(categories), topDriver, categories,
  };
}

// ── Fetch + assemble ─────────────────────────────────────────────────────────

// A country of interest as a scoring entry. No coordinates needed (scored by
// country name); centroid is filled best-effort for any future map use.
export function countryToEntry(c: CountryWatch): ForceLocation {
  const cen = countryCentroid(c.country);
  return {
    id: c.id, label: c.country, country: c.country, cocom: c.cocom, kind: "country",
    lat: cen?.[0] ?? 0, lon: cen?.[1] ?? 0, ...(c.note ? { note: c.note } : {}),
  };
}

export async function getForceProtection(countries: CountryWatch[], bases: ForceLocation[] = [], opts: { record?: boolean } = {}): Promise<ForceProtectionResult> {
  const locations: ForceLocation[] = [
    ...countries.map(countryToEntry),
    ...bases.map((b) => ({ ...b, kind: "base" as const })),
  ];
  const active = locations.filter((l) => isForceLocationActive(l, Date.now()));
  // Weather points only for airfield bases (ICAO present) — the only entries
  // whose weather category is scored. Disasters/tropical come globally regardless.
  const points: NamedPoint[] = active.filter((l) => l.icao).map((l) => ({ label: l.label, lat: l.lat, lon: l.lon }));
  const icaos = active.map((l) => l.icao).filter((x): x is string => !!x);

  const watchedCountries = Array.from(new Set(active.map((l) => l.country).filter(Boolean)));

  const [weather, advisories, conflict, acled, inform, gps, aviation, notams, health, taf, conflictNews] = await Promise.all([
    points.length ? getWeatherThreats(points).catch(() => null) : Promise.resolve(null),
    getAllStateAdvisories().catch(() => []),
    getConflictPoints().catch(() => [] as ConflictPoint[]),
    getAcledEvents().catch(() => [] as AcledEvent[]),
    getInformPoints("risk").catch(() => [] as InformPoint[]),
    getGpsInterference().catch(() => ({ ok: false, hexes: [] as GpsHex[], date: "" })),
    getFlightCategories(icaos).catch(() => ({ live: false, byIcao: {} as Record<string, AviationWx> })),
    getNotams(icaos).catch(() => ({ configured: false, live: false, byIcao: {} as Record<string, Notam[]> })),
    getHealthEvents().catch(() => ({ live: false, events: [] as HealthEvent[] })),
    getTafOutlook(icaos).catch(() => ({} as Record<string, TafOutlook>)),
    getConflictNewsByCountry(watchedCountries).catch(() => ({} as Record<string, ConflictNewsSignal>)),
  ]);
  // Runway counts ride the OurAirports CSV already cached for capability
  // (one load per 24 h); a failure leaves the count UNKNOWN, never 2.
  // Bounded: a cold CSV load must not hold the posture fan-out.
  const runwayCounts: Record<string, number> = {};
  await Promise.race([
    Promise.all(icaos.map(async (i) => {
      const rw = await airfieldRunways(i).catch(() => []);
      if (rw.length) runwayCounts[i.toUpperCase()] = new Set(rw.map((r) => r.pair)).size;
    })),
    new Promise((resolve) => setTimeout(resolve, 8_000)),
  ]);

  // getWeatherThreats already pulls disasters; only fetch separately if it failed.
  const disasters = weather?.disasters ?? (await getDisasters().catch(() => []));

  const ctx: ForceContext = {
    disasters,
    threats: weather?.threats ?? [],
    tropical: weather?.tropical ?? [],
    hazards: weather?.hazards ?? [],
    advisories,
    conflict,
    acled,
    inform,
    gps: gps.hexes,
    aviation: aviation.byIcao,
    aviationTaf: taf,
    notams: notams.byIcao,
    runwayCounts,
    notamsConfigured: notams.configured,
    health: health.events,
    conflictNews,
    nowMs: Date.now(),
    // weather is "live" if EITHER source returned: the Open-Meteo aggregate
    // (model hazards/alerts) OR the AWC METAR pull. Both down → UNKNOWN, never a
    // false "clear". No points to query also counts as live (nothing to check).
    live: { weather: points.length === 0 || weather !== null || aviation.live, gps: gps.ok, notams: notams.live },
  };

  const assessments = active
    .map((l) => assessLocation(l, ctx))
    .sort((a, b) => byWorstFirst(a.composite, b.composite) || b.score - a.score);

  // "What changed": attach the prior day's composite where it differs, then
  // record today's (both best-effort — never block the board).
  const [prev, history] = await Promise.all([getPreviousComposites(), getPostureHistory(WINDOW_DAYS)]);
  const today = new Date().toISOString().slice(0, 10);
  for (const a of assessments) {
    const key = postureKey(a);
    const p = prev[key];
    if (p && p !== a.composite) a.previousComposite = p;
    // Chronic vs acute. A day-over-day delta cannot tell "amber twelve of the
    // last fourteen days" from "amber since this morning", and those call for
    // different decisions. `unknown` is a real answer here — see lib/chronicity.
    const c = classifyChronicity(
      (history[key] ?? []).map((r) => ({ day: r.day, elevated: isElevated(r.composite) })),
      isElevated(a.composite),
      today,
    );
    if (c.state !== "quiet") a.chronicity = c;
  }
  // The SITREP assembles a single base through here; it must not write a
  // posture row for a field that is not in the force watch (code review
  // 2026-10-07) — only the watch assembly records.
  if (opts.record !== false) recordPosture(assessments).catch(() => {});

  return {
    assessments,
    generatedAt: new Date().toISOString(),
    sources: {
      gps: gps.ok,
      acled: acled.length > 0,
      aviationWx: aviation.live && icaos.length > 0,
      notams: !notams.configured ? "off" : (notams.live ? "live" : "down"),
      conflict: conflict.length === 0 ? "none" : (conflict[0].src === "reliefweb" ? "reliefweb" : "ucdp"),
    },
  };
}
