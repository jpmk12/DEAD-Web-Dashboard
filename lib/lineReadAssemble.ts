// The line reads, server-only (docs/PLAN-MISSION-OBJECT.md §4): the lines in
// the horizon joined to readings the app already keeps — SITREP assemblies
// (10-min cache), force posture (forceProtectionCached), the TAF outlook
// (30-min cache) and OurAirports runway capability (24-h cache). No new
// fetch, no model call. Every family is bounded (`within`) and a dead one is
// NAMED on every read, never implied clear. Follows the latency rule: a
// cold pass answers what settled within the wait.

import { getUserPrefs } from "./userPrefs";
import { listLines, recordLineReads, lineReadHistory, listScoredLines } from "./missionLineStore";
import { readDayFrom, lineCall, callLine, verifyLines, type LineReadDay, type LineVerify } from "./lineVerify";
import { linesInHorizon, todayZulu, addDaysYmd, LINE_HORIZON_DAYS, OUTCOME_LOOKBACK_DAYS, type MissionLine } from "./missionLines";
import { readLine, linesByCommand, type LineRead, type LineFieldInput, type LineCommandSummary } from "./lineRead";
import { classifyAor, type Aor } from "./aor";
import { getDemandHorizonBounded } from "./demandAssemble";
import { assembleSitrep, sitrepSummary } from "./sitrep";
import { getForceProtectionCached } from "./forceProtectionCached";
import { getTafOutlook } from "./aviationWx";
import { airfieldCapabilities } from "./ourAirports";
import { normalizeCountryName, sameCountry } from "./countryNames";
import { resolveAirfield } from "./resolveAirfield";

export interface LineReadsBody {
  today: string;
  horizonDays: number;
  /** The horizon's last day (inclusive). */
  lastDay: string;
  /** NULL when the store did not answer — UNAVAILABLE, never "no lines". */
  lines: MissionLine[] | null;
  reads: LineRead[];
  /** The reads folded per command — only commands with a line appear. */
  byCommand: Record<string, LineCommandSummary>;
  /** Source families that did not answer this pass. */
  unavailable: string[];
  atISO: string;
  /** The read is still assembling: `reads` are not in yet (the lines are). */
  pending?: boolean;
}

function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p.catch(() => null), new Promise<null>((r) => { t = setTimeout(() => r(null), ms); })]).finally(() => clearTimeout(t)) as Promise<T | null>;
}

const TTL_MS = 5 * 60 * 1000;
let cache: { at: number; body: LineReadsBody } | null = null;
let inflight: Promise<LineReadsBody> | null = null;
// Bumped on every write: a read that STARTED before a save must not be cached
// over it (code review 2026-10-28 — the new line vanished for five minutes).
let gen = 0;
/** The per-family wait the ASSEMBLY uses. Callers bound their own wait from
 *  outside; a short caller (the demand card's 3 s) must not cut every SITREP
 *  family short and then cache that degraded read for everyone. */
const FAMILY_WAIT_MS = 8_000;
/** A read with a dead family is kept a minute, not five. */
const DEGRADED_TTL_MS = 60_000;

export function resetLineReadsCache(): void { cache = null; inflight = null; gen++; }

export async function getLineReads(opts: { maxWaitMs?: number; force?: boolean } = {}): Promise<LineReadsBody> {
  if (opts.force) { cache = null; inflight = null; gen++; }
  if (cache && Date.now() - cache.at < (cache.body.unavailable.length ? DEGRADED_TTL_MS : TTL_MS)) return cache.body;
  if (!inflight) {
    const mine = gen;
    const p: Promise<LineReadsBody> = assemble(FAMILY_WAIT_MS)
      .then((b) => { if (mine === gen) cache = { at: Date.now(), body: b }; return b; })
      .finally(() => { if (inflight === p) inflight = null; });
    inflight = p;
  }
  // `maxWaitMs` was accepted and never applied, so the Glance strip's GET
  // waited out the whole serial assembly (~19 s cold) — 2026-11-24, the
  // load-time review. Now: an expired read is served at once (refreshing
  // behind); a cold one gets the wait, then answers the declared lines with
  // no reads yet, flagged `pending`.
  if (opts.maxWaitMs == null) return inflight;
  if (cache) { inflight.catch(() => {}); return { ...cache.body, pending: true }; }
  const settled = await within(inflight, opts.maxWaitMs);
  if (settled) return settled;
  const today = todayZulu();
  const lastDay = addDaysYmd(today, LINE_HORIZON_DAYS - 1);
  const lines = await within(listLines(today, lastDay), 2_000);
  return { today, horizonDays: LINE_HORIZON_DAYS, lastDay, lines: lines ?? null, reads: [], byCommand: {}, unavailable: lines ? [] : ["lines store"], atISO: new Date().toISOString(), pending: true };
}

async function assemble(wait: number): Promise<LineReadsBody> {
  const atISO = new Date().toISOString();
  const today = todayZulu();
  const lastDay = addDaysYmd(today, LINE_HORIZON_DAYS - 1);
  const lines = await listLines(today, lastDay);
  const active = lines ? linesInHorizon(lines, today) : [];
  const empty: LineReadsBody = { today, horizonDays: LINE_HORIZON_DAYS, lastDay, lines, reads: [], byCommand: {}, unavailable: [], atISO };
  if (!active.length) return empty;

  const icaos = Array.from(new Set(active.flatMap((l) => l.fields)));
  const prefs = await within(getUserPrefs(), 3_000);
  const slots = new Map((prefs?.sitrepBases ?? []).map((b) => [b.icao.toUpperCase(), b]));

  // Place every field (country for the posture fallback, command by country
  // then coordinates) — the shared door the Track picker and the SITREP base
  // add use. Unplaceable → no country, no command.
  const placed = new Map<string, { country: string; aor: Aor; lat: number; lon: number } | null>();
  await Promise.all(icaos.map(async (icao) => {
    const slot = slots.get(icao);
    if (slot) {
      const country = normalizeCountryName(slot.country) || "";
      placed.set(icao, { country, aor: classifyAor({ lat: slot.lat, lon: slot.lon, name: country }), lat: slot.lat, lon: slot.lon });
      return;
    }
    const r = await within(resolveAirfield(icao), 4_000);
    const country = r ? normalizeCountryName(r.country) || "" : "";
    placed.set(icao, r ? { country, aor: classifyAor({ lat: r.lat, lon: r.lon, name: country }), lat: r.lat, lon: r.lon } : null);
  }));

  const [sitreps, fp, taf, caps] = await Promise.all([
    within(Promise.all(icaos.filter((i) => slots.has(i)).map(async (i) => {
      const p = await within(assembleSitrep(slots.get(i)!), wait);
      return [i, p] as const;
    })), wait + 500),
    prefs ? within(getForceProtectionCached(prefs.countriesOfInterest ?? [], prefs.forceLocations ?? []), wait) : Promise.resolve(null),
    within(getTafOutlook(icaos, 30), Math.min(wait, 10_000)),
    within(airfieldCapabilities(icaos), Math.min(wait, 10_000)),
  ]);

  const sitrepBy = new Map<string, NonNullable<Awaited<ReturnType<typeof assembleSitrep>>> | null>();
  for (const [i, p] of sitreps ?? []) sitrepBy.set(i, p);
  // One SITREP that did not settle inside the wait is a dead family for this
  // pass (review 2026-12-21): its field reads UNKNOWN, and recording that as
  // the day's read would let a timeout outrank the real one in the day-peak store.
  const sitrepsAll = sitreps !== null && sitreps.every(([, p]) => p != null);
  const sources = { sitrep: sitrepsAll, posture: fp !== null, taf: taf !== null, cap: caps !== null };

  const fieldInput = (icao: string): LineFieldInput => {
    const payload = sitrepBy.get(icao) ?? null;
    const sum = payload ? sitrepSummary(payload) : null;
    const place = placed.get(icao) ?? null;
    let posture: LineFieldInput["posture"] = null;
    if (fp) {
      const own = fp.assessments.find((a) => a.kind === "base" && a.icao?.toUpperCase() === icao);
      const host = !own && place?.country ? fp.assessments.find((a) => a.kind === "country" && sameCountry(a.country, place.country)) : undefined;
      const a = own ?? host;
      if (a) posture = { composite: a.composite, topDriver: a.topDriver, country: a.country, via: own ? "base" : "country" };
    }
    const c = caps?.[icao];
    return {
      icao,
      aor: place?.aor ?? null,
      // Coordinates for the map's line routes; 0/0 is "not placed", never the Gulf of Guinea.
      at: place && !(place.lat === 0 && place.lon === 0) && Number.isFinite(place.lat) && Number.isFinite(place.lon) ? { lat: place.lat, lon: place.lon } : null,
      sitrepSlot: slots.has(icao),
      sitrep: sum ? { status: sum.status, driver: sum.driver, worse: sum.worse, closure: payload?.ops.closure ?? null } : null,
      posture,
      taf: taf?.[icao] ? { worst: taf[icao].worst, fromISO: taf[icao].fromISO } : null,
      cap: c ? { lengthFt: c.lengthFt, surface: c.surface, cls: c.cls } : null,
    };
  };

  const reads = active.map((line) => readLine({
    line: { id: line.id, day: line.day, airframe: line.airframe, fields: line.fields, status: line.status },
    fields: line.fields.map(fieldInput),
    sources,
    today,
  }));
  // The 7-day outlook of each command a line enters — CONTEXT on the line,
  // never a driver. The horizon's own cache answers; a cold one is skipped.
  const demand = await within(getDemandHorizonBounded(3_000), 3_500);
  if (demand && !demand.pending && demand.outlooks.length) {
    const byAor = new Map(demand.outlooks.map((o) => [o.aor, o.direction]));
    for (const r of reads) {
      const ctx = r.commands.filter((a) => byAor.has(a)).map((a) => ({ aor: a, direction: byAor.get(a)! }));
      if (ctx.length) r.outlook = ctx;
    }
  }
  const unavailable = (["sitrep", "posture", "taf", "cap"] as const).filter((k) => !sources[k]).map((k) => ({ sitrep: "SITREP", posture: "force posture", taf: "TAF", cap: "runway capability" })[k]);
  // The day's read of each line, for scoring against the one-tap outcome
  // (lib/lineVerify). Only from a pass where every family answered — a dead
  // feed's UNKNOWN must not overwrite the day's real read (day-peak would
  // rank it above green). Best-effort, never awaited by the caller's wait.
  if (!unavailable.length) {
    const rows = reads.map((r) => readDayFrom(r, today)).filter((r): r is NonNullable<typeof r> => r != null);
    void recordLineReads(rows, Object.fromEntries(reads.map((r) => [r.id, r.day])));
  }
  return { today, horizonDays: LINE_HORIZON_DAYS, lastDay, lines, reads, byCommand: linesByCommand(reads), unavailable, atISO };
}

/** Lines per command for the demand card and the crews rule, bounded and
 *  fail-safe: null when the store did not answer, {} when nothing is
 *  declared — either way the callers show nothing extra. */
export async function getLinesByCommandBounded(maxWaitMs = 3_000): Promise<{ byCommand: Record<string, LineCommandSummary>; total: number } | null> {
  const body = await within(getLineReads({ maxWaitMs }), maxWaitMs + 500);
  // A pending body has the lines but no reads yet — that is not "no lines".
  if (!body || body.lines === null || (body.pending && !body.reads.length)) return null;
  return { byCommand: body.byCommand, total: body.reads.length };
}

/** The declared lines in the shape crew posture takes (lib/crewState
 *  `postureAgainstDemand`'s fourth argument), bounded. Null when nothing is
 *  declared or the store did not answer — the posture rule then reads
 *  exactly as without lines. One door for every caller (code review
 *  2026-10-28: only the crew route passed it, so the primer and the
 *  assistant never saw "7 lines against 6 available crews"). */
export async function getDeclaredLinesBounded(maxWaitMs = 3_000): Promise<{ total: number; byAor: Record<string, number> } | null> {
  const d = await getLinesByCommandBounded(maxWaitMs).catch(() => null);
  if (!d || d.total <= 0) return null;
  return { total: d.total, byAor: Object.fromEntries(Object.entries(d.byCommand).map(([k, v]) => [k, v.count])) };
}

/** The lines awaiting an outcome (their day has come, inside the lookback,
 *  none said yet) with the read each carried into its day, and the scoring of
 *  every line that has one. NULL pieces = the store did not answer. */
export async function getLineOutcomes(): Promise<{
  today: string;
  awaiting: { line: MissionLine; call: string; worst: string | null }[] | null;
  verify: LineVerify | null;
}> {
  const today = todayZulu();
  const from = addDaysYmd(today, -OUTCOME_LOOKBACK_DAYS);
  const [recent, scored] = await Promise.all([
    within(listLines(from, today), 6_000),
    within(listScoredLines(addDaysYmd(today, -365)), 6_000),
  ]);
  const awaitingLines = recent ? recent.filter((l) => !l.outcome && l.day < today).sort((a, b) => b.day.localeCompare(a.day)) : null;
  const ids = Array.from(new Set([...(awaitingLines ?? []).map((l) => l.id), ...(scored ?? []).map((l) => l.id)]));
  const history = await within(lineReadHistory(ids), 6_000);
  const byLine = new Map<string, LineReadDay[]>();
  for (const h of history ?? []) byLine.set(h.lineId, [...(byLine.get(h.lineId) ?? []), h]);
  const awaiting = awaitingLines ? awaitingLines.slice(0, 20).map((line) => {
    const c = lineCall(byLine.get(line.id) ?? []);
    return { line, call: history ? callLine(c) : "read history UNAVAILABLE", worst: c.worst };
  }) : null;
  const verify = scored && history ? verifyLines(scored.map((l) => ({ id: l.id, day: l.day, outcome: l.outcome! })), history) : null;
  return { today, awaiting, verify };
}
