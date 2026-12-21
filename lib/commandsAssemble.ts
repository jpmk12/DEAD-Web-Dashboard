// Gathers the OSINT command board's inputs — server-only. The join is in
// lib/commandBoard.ts and the ranking in lib/primer.ts (both pure, tested).
//
// Every source here is one the dashboard already caches in-process (force
// protection 10 min via forceProtectionCached, SITREP 10 min per base, I&W
// 10 min per board, demand 10 min, alerts 5 min, convergence 5 min), so a
// warm server answers in milliseconds. LATENCY RULE (the SITREP-read 502,
// the economy board, the demand tile): a request handler never awaits the
// bare assembly — `getCommandBoardBounded` serves a warm cache instantly,
// STARTS a cold assembly in the background and returns what settled within
// the wait, else the last body flagged `pending`, else a `pending` stub the
// client polls. The shared part (team surfaces) is cached once; the per-user
// part (the delta since YOUR last look) is layered on per request from the
// cheap history series.

import { getUserPrefs } from "./userPrefs";
import { getMissionProfile } from "./missionProfileApply";
import { getForceProtectionCached } from "./forceProtectionCached";
import { assembleSitrep, sitrepSummary, sitrepStub, sitrepPendingStub, type SitrepSummary } from "./sitrep";
import { activeWarningProblems } from "./warningProblems";
import { assessWarning } from "./warningAssess";
import { getDemandHorizon } from "./demandAssemble";
import { computeAlerts } from "./alerts";
import { getWeatherThreats, type NamedPoint } from "./severeWeather";
import { getAllStateAdvisories } from "./stateAdvisories";
import { getConflictPoints } from "./conflictEvents";
import { getConvergence } from "./convergenceAssemble";
import { listDueDecisions } from "./decisionStore";
import { listCrewRows } from "./crewStore";
import { deriveAvailability, postureAgainstDemand } from "./crewState";
import { getDeclaredLinesBounded } from "./lineReadAssemble";
import { getAllLastSeen } from "./surfaceState";
import { buildOeSeries } from "./oeDeltaAssemble";
import { lookDelta } from "./levelLooks";
import { aorFromCoords, aorFromCountry, classifyAor, AOR_LABELS, type Aor } from "./aor";
import { ALL_AIRFIELDS } from "./airfields";
import { normalizeCountryName } from "./countryNames";
import { EMPTY_MUST_TRACK, allHubs, type MissionProfile, type MustTrack } from "./missionProfile";
import {
  commandBoard, type CommandBoard, type CommandInput, type CbPosture, type CbBoard, type CbSitrep, type CbDemand,
  type CbEvent, type CbDelta, type CbAlert, type CbOwnField,
} from "./commandBoard";
import { primer, type Primer, type PrimerConvergence, type PrimerDecision } from "./primer";
import { functionalRows, type FcRow, type FcCrew, type FcStrait, type FcOutageSources, type FcRouting, type FcTraffic } from "./functionalCommands";
import { getSpectrumSummary } from "./spectrum";
import { getChokepointReads } from "./chokepointReads";
import { getIodaOutageAlerts } from "./cyberSources";
import { getRadar, getRadarBgp, getRadarTraffic, trackedRadarCodes } from "./cloudflareRadar";
import { bgpReadsFor } from "./radarBgp";

export interface CommandsBody {
  generatedAt: string;
  /** The user's last look at the OSINT tab (ms) the delta is anchored on; 0 = none. */
  sinceMs: number;
  board: CommandBoard;
  primer: Primer;
  /** USTRANSCOM · USSPACECOM · USCYBERCOM — domain rows over the same gather (lib/functionalCommands). null on a stub. */
  functional: FcRow[] | null;
  mustTrack: MustTrack;
  ownFields: CbOwnField[];
  pending?: boolean;
  /** The QUICK tier (2026-11-24): only the declaration and the SITREP
   *  summaries — your airfields and the room — while the rest of the board
   *  assembles. Posture, boards, demand, events and alerts are absent (not
   *  quiet); the client shows "assembling" where they go. Always `pending`. */
  partial?: boolean;
  /** Set when the shared assembly threw — the board is a stub and says so. */
  error?: string;
}

const TTL = 5 * 60 * 1000;
/** How long the route waits for the full assembly before answering what it
 *  has (the previous picture flagged `pending`, else the quick tier). It was
 *  8 s, and the page showed nothing at all for those 8 s and every poll after
 *  — "the entire page is useless until the whole thing loads" (2026-11-24). */
export const DEFAULT_WAIT_MS = 2_500;
/** The quick tier waits this long for each base's SITREP summary (they are
 *  usually warm — Glance asks for them at load); a base still assembling
 *  reads "assembling", never "assembly failed". */
const QUICK_SITREP_MS = 1_500;

interface Shared {
  at: number;
  profile: MissionProfile;
  input: Omit<CommandInput, "sinceMs" | "delta">;
  convergence: PrimerConvergence[] | null;
  decisionsDue: PrimerDecision[] | null;
  sourcesDown: string[];
  alertsRaw: CbAlert[] | null;
  functional: FcRow[];
}

let cache: Shared | null = null;
let inflight: Promise<Shared> | null = null;
let lastFailure: { at: number; message: string } | null = null;

const isAor = (s: string | null | undefined): s is Aor => !!s && Object.hasOwn(AOR_LABELS, s) && s !== "UNKNOWN";
const settle = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(null); });
  });
}

/** Drop the cache after a tracking write. The last body is KEPT as stale (not
 *  nulled): the next read starts the re-assembly and, past the bounded wait,
 *  answers the previous picture flagged `pending` instead of an EMPTY stub —
 *  which the board rendered as every section blanking and regenerating after
 *  each change (bug report 2026-10-07). */
export function resetCommandsCache(): void { if (cache) cache = { ...cache, at: 0 }; lastFailure = null; }

// Country strings reach the board from four stores (posture rows, SITREP
// bases, the profile's hub/spokes, the resolver) and older rows carry ISO2
// codes ("DE", "IQ") from before `normalizeCountryName` existed. The board
// keys countries by name, so "DE" and "Germany" became two rows and "IQ"
// (Erbil) fell under the wrong command (REVIEW-2026-10 §11 R4). Normalise at
// THIS boundary — the one place every store meets — and classify the command
// from coordinates when they exist, else from the normalised name.
const country = (raw: string | null | undefined): string => normalizeCountryName(raw);
/** The command: the country decides when known (`classifyAor` is country-first),
 *  else the coordinates; a declared command is trusted only if it names one. */
function aorOf(lat: number | null | undefined, lon: number | null | undefined, name: string, declared?: string | null): Aor {
  const byCountry = aorFromCountry(name);
  if (byCountry !== "UNKNOWN") return byCountry;
  if (isAor(declared)) return declared;
  return classifyAor({ lat, lon, name });
}

function toCbSitrep(s: SitrepSummary): CbSitrep {
  return { icao: s.icao, label: s.label, country: country(s.country), aor: isAor(s.aor) ? s.aor : aorOf(null, null, country(s.country)), status: s.status, driver: s.driver, worse: s.worse, band72: s.band72 ?? null };
}

function ownFieldsOf(profile: MissionProfile): CbOwnField[] {
  const out: CbOwnField[] = [];
  for (const hub of allHubs(profile)) if (!out.some((o) => o.icao === hub.icao)) out.push({ icao: hub.icao, label: hub.label, role: "hub", country: country(hub.country) || "United States", lat: hub.lat, lon: hub.lon });
  for (const s of profile.spokes) if (!out.some((o) => o.icao === s.icao)) out.push({ icao: s.icao, label: s.label, role: "spoke", country: country(s.country) || "United States", lat: s.lat, lon: s.lon });
  return out;
}

async function gatherShared(): Promise<Shared> {
  const [prefs, profile] = await Promise.all([getUserPrefs().catch(() => null), getMissionProfile().catch(() => null)]);
  const mt = profile?.mustTrack ?? EMPTY_MUST_TRACK;
  const ownFields = profile ? ownFieldsOf(profile) : [];
  const countries = prefs?.countriesOfInterest ?? [];
  const bases = prefs?.forceLocations ?? [];
  const sourcesDown: string[] = [];

  // Posture.
  const postureP = settle(getForceProtectionCached(countries, bases).then((fp): CbPosture[] => fp.assessments.map((a) => ({
    id: a.id, label: a.label, kind: a.kind, country: country(a.country) || (a.kind === "country" ? country(a.label) : ""), aor: aorOf(a.lat, a.lon, country(a.country) || a.label, a.cocom),
    icao: a.icao, lat: a.lat, lon: a.lon, composite: a.composite, previousComposite: a.previousComposite ?? null,
    chronicity: a.chronicity?.state ?? null, topDriver: a.topDriver,
  }))));

  // SITREP summaries — every configured base, stubbed when its assembly fails.
  const sitrepBases = prefs?.sitrepBases ?? [];
  const sitrepP = settle(Promise.all(sitrepBases.map((b) => assembleSitrep(b).then(sitrepSummary).catch(() => sitrepStub(b)))).then((rows: SitrepSummary[]): CbSitrep[] => rows.map(toCbSitrep)));

  // Boards — the declared command from ProblemGeo.aor.
  const boardsP = settle(activeWarningProblems().then(async (ps): Promise<CbBoard[]> => {
    const out: CbBoard[] = [];
    // All boards at once, in declaration order (code review 2026-10-28).
    const as = await Promise.all(ps.map((p) => assessWarning(p.def.id).catch(() => null)));
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i], a = as[i];
      if (!a) continue;
      out.push({ problemId: a.problemId, label: a.label, aor: p.geo.aor, level: a.level, anomaly: a.anomaly, trajectory: a.trajectory, learning: a.learning, drivers: (a.drivers ?? []).map((d) => d.description), bbox: p.geo.bbox });
    }
    return out;
  }));

  // Demand (unbounded here — this runs in the background).
  const demandP = settle(getDemandHorizon().then((d): CbDemand[] => d.outlooks.map((o) => ({ aor: o.aor, direction: o.direction, score: o.score, confidence: o.confidence, line: o.line }))));

  // Events — significant disasters, departure advisories, kinetic events.
  const points: NamedPoint[] = [
    ...bases.map((b) => ({ label: b.label, lat: b.lat, lon: b.lon })),
    ...(prefs?.trackedLocations ?? []).map((t) => ({ label: t.label, lat: t.lat, lon: t.lon })),
  ];
  const eventsP = (async (): Promise<CbEvent[] | null> => {
    const [wx, adv, conflict] = await Promise.all([settle(getWeatherThreats(points)), settle(getAllStateAdvisories()), settle(getConflictPoints())]);
    if (!wx && !adv && !conflict) return null;
    if (!wx) sourcesDown.push("disasters"); if (!adv) sourcesDown.push("State advisories"); if (!conflict) sourcesDown.push("conflict events");
    const out: CbEvent[] = [];
    for (const d of wx?.disasters ?? []) {
      if (!(d.severity === "red" || d.nearLocations.length > 0 || d.hadrScore >= 55)) continue;
      out.push({ id: `d-${d.id}`, kind: "disaster", title: d.title, aor: d.aor, country: d.country, severity: d.severity === "red" || d.hadrScore >= 60 ? "red" : "amber", timeISO: d.time || null, lat: d.lat, lon: d.lon });
    }
    for (const z of wx?.hazards ?? []) {
      if (z.severity !== "severe") continue;
      out.push({ id: `hz-${z.label}`, kind: "weather", title: `${z.label}: ${z.flags.slice(0, 2).join(" · ")}`, aor: aorFromCoords(z.lat, z.lon), severity: "red", timeISO: null, lat: z.lat, lon: z.lon });
    }
    for (const a of adv ?? []) {
      if (!a.orderedDeparture && !a.authorizedDeparture) continue;
      out.push({ id: `neo-${a.country}`, kind: "neo", title: `${a.country} — ${a.orderedDeparture ? "ordered" : "authorized"} departure`, aor: isAor(a.aor) ? a.aor : classifyAor({ name: a.country }), country: a.country, severity: a.orderedDeparture ? "red" : "amber", timeISO: a.pubDate || null });
    }
    const top = (conflict ?? []).slice().sort((a, b) => b.count - a.count).slice(0, 24);
    for (const c of top) {
      out.push({ id: `k-${c.lat.toFixed(2)}-${c.lon.toFixed(2)}`, kind: "kinetic", title: c.title || c.name || "Kinetic activity", aor: aorFromCoords(c.lat, c.lon), country: c.country, severity: "red", timeISO: c.date ? `${c.date}T00:00:00Z` : null, lat: c.lat, lon: c.lon });
    }
    return out;
  })();

  // Convergence (the former "Forming" fold) and calls due.
  const convP = settle(getConvergence().then((c): PrimerConvergence[] => c.items.map((it) => {
    const aor = classifyAor({ name: it.subject });
    return { subject: it.subject, breadth: it.breadth, kinds: it.signals.map((s) => s.kind), aor: aor === "UNKNOWN" ? null : aor, country: aor === "UNKNOWN" ? null : it.subject };
  })));
  const dueP = settle(listDueDecisions(12));

  const [posture, sitreps, boards, demand, events, conv, due] = await Promise.all([postureP, sitrepP, boardsP, demandP, eventsP, convP, dueP]);
  if (!posture) sourcesDown.push("force posture"); if (!boards) sourcesDown.push("I&W"); if (!demand) sourcesDown.push("demand horizon");

  // Alerts, given an AOR by their subject.
  const alertsRaw = await settle(computeAlerts().then((c): CbAlert[] => c.alerts.map((a) => {
    let aor: Aor | null = null;
    if (a.id.startsWith("force-")) aor = posture?.find((p) => a.id === `force-${p.label}-red`)?.aor ?? null;
    else if (a.id.startsWith("neo-")) { const c = a.id.slice(4).replace(/-ordered$/, ""); aor = classifyAor({ name: c }); }
    else if (a.id.startsWith("iw-")) aor = boards?.find((b) => a.id.startsWith(`iw-${b.problemId}-`))?.aor ?? null;
    else if (a.id.startsWith("outage-")) aor = classifyAor({ name: a.id.slice(7).replace(/^cf-/, "") });
    // Routing and traffic alerts name their country too (code review 2026-10-28).
    else if (a.id.startsWith("bgp-")) aor = classifyAor({ name: a.id.slice(4) });
    else if (a.id.startsWith("traffic-cf-")) aor = classifyAor({ name: a.id.slice(11) });
    return { id: a.id, severity: a.severity, kind: a.kind, title: a.title, sub: a.sub, aor: aor === "UNKNOWN" ? null : aor };
  })));

  // Crew mismatch per command — and the crew picture for the TRANSCOM row.
  const crewMismatchAors: Aor[] = [];
  let crew: FcCrew | null = null;
  try {
    const [rows, declared] = await Promise.all([listCrewRows(), getDeclaredLinesBounded(3_000)]);
    const summary = deriveAvailability(rows);
    const p = postureAgainstDemand(summary, (demand ?? []).map((o) => ({ aor: o.aor, direction: o.direction, score: o.score })), AOR_LABELS as Record<string, string>, declared);
    for (const l of p.lines) if (l.mismatch && isAor(l.aor)) crewMismatchAors.push(l.aor);
    crew = { declared: rows.length > 0, line: summary.line, stale: summary.stale, staleHours: summary.staleHours, lines: p.lines.map((l) => ({ aor: l.aor, direction: l.direction, posture: l.posture, mismatch: l.mismatch, line: l.line })) };
  } catch { /* no crew state → no mismatch claim */ }

  // The functional commands' domain picture — the spectrum summary and the
  // strait reads, both bounded (each keeps its own cache and assembles in
  // the background past the wait; the row says "assembling" meanwhile).
  const radarCodes = trackedRadarCodes(prefs);
  const [spectrum, cpBody, ioda, radar, bgp, netflows] = await Promise.all([
    within(getSpectrumSummary({ maxWaitMs: 8_000 }), 9_000),
    within(getChokepointReads(), 12_000).catch(() => null),
    // The two outage sources, so the USCYBERCOM Outages cell can say which
    // answered (both are cached in their libs; the alerts pass already
    // asked them, so these are usually cache hits).
    within(getIodaOutageAlerts(24), 6_000),
    within(getRadar(), 6_000),
    // Routing (BGP hijacks / leaks) and the raw traffic under the
    // annotations (NetFlows per tracked country) — same token, same caches.
    within(getRadarBgp(), 6_000),
    within(getRadarTraffic([...radarCodes.keys()]), 12_000),
  ]);
  const outages: FcOutageSources = {
    ioda: !!ioda?.live,
    radar: radar ? { configured: radar.configured, live: radar.live, reason: radar.reason } : { configured: false, live: false, reason: "Radar read unavailable" },
  };
  const nameOf = (code: string) => radarCodes.get(code) ?? code;
  const routing: FcRouting | null = bgp
    ? { configured: bgp.configured, live: bgp.live, reason: bgp.reason, tracked: radarCodes.size,
        reads: bgp.configured ? bgpReadsFor(bgp.hijacks, bgp.leaks, bgp.asnInfo, [...radarCodes.keys()], Date.now()).map((r) => ({ code: r.code, name: nameOf(r.code), level: r.level, why: r.why, ongoing: r.ongoing })) : [] }
    : null;
  const traffic: FcTraffic | null = netflows
    ? { configured: netflows.configured, live: netflows.live, reason: netflows.reason, failed: netflows.failed,
        reads: Object.entries(netflows.reads).flatMap(([code, r]) => (r ? [{ code, name: nameOf(code), state: r.state, ratio: r.ratio, why: r.why }] : [])) }
    : null;
  const straits: FcStrait[] | null = cpBody
    ? cpBody.signals.filter((s) => s.id !== "russia-ovf").map((s) => ({ id: s.id, name: s.name, aor: classifyAor({ lat: s.lat, lon: s.lon, name: s.name }), score: s.score, acts: s.acts, threats: s.threats, line: s.line, transit: s.transit?.state ?? null }))
    : null;
  const functional = functionalRows({ spectrum, demand, crew, straits, sitreps, ownFields, alerts: alertsRaw, outages, routing, traffic });

  const countryAors: Record<string, Aor> = {};
  for (const c of mt.countries) countryAors[c.trim().toLowerCase()] = classifyAor({ name: c });

  const dueRows: PrimerDecision[] | null = due
    ? due.map((d) => {
        const b = boards?.find((x) => x.problemId === d.problemId);
        return { problemId: d.problemId, label: b?.label ?? d.problemId, aor: b?.aor ?? null, call: d.call, dueISO: d.dueAt };
      })
    : null;

  return {
    at: Date.now(),
    profile: profile ?? ({ mustTrack: mt } as MissionProfile),
    input: { nowMs: Date.now(), mustTrack: mt, ownFields, posture, boards, sitreps, demand, events, alerts: alertsRaw, crewMismatchAors, countryAors },
    convergence: conv, decisionsDue: dueRows, sourcesDown, alertsRaw, functional,
  };
}

/** The functional rows from the shared cache, bounded — for the Ask pack.
 *  null when nothing has assembled within the wait. */
export async function getFunctionalRowsBounded(maxWaitMs = 6_000): Promise<FcRow[] | null> {
  if (cache && Date.now() - cache.at < TTL) return cache.functional;
  const shared = await within(getShared(), maxWaitMs);
  return shared?.functional ?? cache?.functional ?? null;
}

function getShared(): Promise<Shared> {
  if (!inflight) {
    inflight = gatherShared()
      .then((s) => { cache = s; lastFailure = null; return s; })
      .catch((e) => { lastFailure = { at: Date.now(), message: e instanceof Error ? e.message : String(e) }; throw e; })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

/** The per-user delta since the OSINT tab was last looked at, against the
 *  LEVELS the user saw at that look (lib/levelLooks — the whole-day
 *  comparison missed every change made the same day). A look within an hour
 *  of the previous one is the same visit and keeps its baseline, so a poll
 *  mid-session keeps the same anchor; `sinceOverride` is no longer needed
 *  for that and is used only when no look is stored yet. */
async function userDelta(email: string, sinceOverride?: number, write = true): Promise<{ sinceMs: number; delta: CbDelta[] | null; shared: Shared | null }> {
  const [lastSeen, series] = await Promise.all([
    settle(getAllLastSeen(email)),
    settle(buildOeSeries()),
  ]);
  const legacySince = sinceOverride ?? ((lastSeen as Record<string, number> | null)?.osint ?? 0);
  if (!series) return { sinceMs: legacySince, delta: null, shared: null };
  const d = await lookDelta(email, "osint", series, { write, max: 40 });
  return { sinceMs: d.sinceMs ?? legacySince, delta: [...d.worse, ...d.better, ...d.fresh] /* "went dark" is not a board delta */.map((t) => ({
    kind: t.kind, id: t.id, label: t.label, axis: t.axis, from: t.from, to: t.to, direction: t.direction as CbDelta["direction"], aor: null,
  })), shared: null };
}

function placeDeltas(deltas: CbDelta[] | null, shared: Shared): CbDelta[] | null {
  if (!deltas) return null;
  const posture = shared.input.posture ?? [];
  const sitreps = shared.input.sitreps ?? [];
  const boards = shared.input.boards ?? [];
  const lc = (s: string) => s.trim().toLowerCase();
  return deltas.map((d) => {
    if (d.kind === "posture") {
      const key = d.id.replace(/^[cb]:/, "");
      const p = posture.find((x) => lc(x.label) === key || lc(x.country) === key || lc(x.label) === lc(d.label));
      return { ...d, aor: p?.aor ?? null, country: p?.country ?? null, icao: p?.icao ?? null };
    }
    if (d.kind === "sitrep") {
      const icao = d.id.split(":")[0];
      const s = sitreps.find((x) => x.icao === icao) ?? null;
      const p = posture.find((x) => x.icao === icao) ?? null;
      return { ...d, aor: s?.aor ?? p?.aor ?? null, country: s?.country ?? p?.country ?? null, icao };
    }
    const b = boards.find((x) => x.problemId === d.id);
    return { ...d, aor: b?.aor ?? null };
  });
}

function bodyFrom(shared: Shared, sinceMs: number, delta: CbDelta[] | null, pending = false): CommandsBody {
  const placed = placeDeltas(delta, shared);
  const input: CommandInput = { ...shared.input, nowMs: Date.now(), sinceMs, delta: placed };
  const board = commandBoard(input);
  const pr = primer({ ...input, convergence: shared.convergence, decisionsDue: shared.decisionsDue, sourcesDown: shared.sourcesDown, functional: shared.functional });
  return { generatedAt: new Date(shared.at).toISOString(), sinceMs, board, primer: pr, functional: shared.functional, mustTrack: shared.input.mustTrack, ownFields: shared.input.ownFields, ...(pending ? { pending: true } : {}) };
}

/** The quick tier's inputs: the declaration (hubs, spokes, ★) and each SITREP
 *  base's summary within `QUICK_SITREP_MS`. Two DB reads plus the SITREP
 *  cache — the same assemblies the full gather is running (deduped in
 *  lib/sitrep), so asking for them here costs nothing extra. */
async function quickParts(): Promise<{ mustTrack: MustTrack; ownFields: CbOwnField[]; sitreps: CbSitrep[] } | null> {
  const [prefs, profile] = await Promise.all([getUserPrefs().catch(() => null), getMissionProfile().catch(() => null)]);
  if (!prefs && !profile) return null;
  const bases = prefs?.sitrepBases ?? [];
  const sums = await Promise.all(bases.map((b) => within(assembleSitrep(b).then(sitrepSummary), QUICK_SITREP_MS).then((x) => x ?? sitrepPendingStub(b))));
  return { mustTrack: profile?.mustTrack ?? EMPTY_MUST_TRACK, ownFields: profile ? ownFieldsOf(profile) : [], sitreps: sums.map(toCbSitrep) };
}

/** Exported for tests: the quick body from its parts. Every team surface the
 *  full gather reads is null (absent, said "assembling" by the client), so the
 *  pure join yields My airfields and the field rows under their commands —
 *  enough for the room to open a SITREP. */
export function quickBodyFrom(parts: { mustTrack: MustTrack; ownFields: CbOwnField[]; sitreps: CbSitrep[] }, sinceMs: number): CommandsBody {
  const input: CommandInput = { nowMs: Date.now(), sinceMs, mustTrack: parts.mustTrack, ownFields: parts.ownFields, posture: null, boards: null, sitreps: parts.sitreps, demand: null, events: null, delta: null, alerts: null, crewMismatchAors: [] };
  const board = commandBoard(input);
  const pr = primer({ ...input, convergence: null, decisionsDue: null, sourcesDown: [] });
  return { generatedAt: new Date().toISOString(), sinceMs, board, primer: pr, functional: null, mustTrack: parts.mustTrack, ownFields: parts.ownFields, pending: true, partial: true };
}

function stub(sinceMs: number, note: string, error?: string): CommandsBody {
  const input: CommandInput = { nowMs: Date.now(), sinceMs, mustTrack: EMPTY_MUST_TRACK, ownFields: [], posture: null, boards: null, sitreps: null, demand: null, events: null, delta: null, alerts: null, crewMismatchAors: [] };
  const board = commandBoard(input);
  const pr = primer({ ...input, convergence: null, decisionsDue: null, sourcesDown: [note] });
  return { generatedAt: new Date().toISOString(), sinceMs, board, primer: pr, functional: null, mustTrack: EMPTY_MUST_TRACK, ownFields: [], pending: !error, ...(error ? { error } : {}) };
}

/** Bounded: a warm shared cache + this user's delta instantly; a cold shared
 *  assembly is started and whatever settles within `maxWaitMs` is returned;
 *  else the last body flagged `pending`; else a pending stub. */
export async function getCommandBoardBounded(email: string, opts: { maxWaitMs?: number; since?: number; /** false = read without moving the user's OSINT look (the daily snapshot is not a look). */ writeLook?: boolean } = {}): Promise<CommandsBody> {
  const maxWaitMs = opts.maxWaitMs ?? DEFAULT_WAIT_MS;
  const deltaP = userDelta(email, opts.since, opts.writeLook ?? true);
  if (cache && Date.now() - cache.at < TTL) {
    const u = await deltaP;
    return bodyFrom(cache, u.sinceMs, u.delta);
  }
  if (lastFailure && Date.now() - lastFailure.at < 60_000 && !inflight) {
    const u = await deltaP;
    return cache ? bodyFrom(cache, u.sinceMs, u.delta) : stub(u.sinceMs, `assembly failed: ${lastFailure.message}`, lastFailure.message);
  }
  // Nothing to show at all → build the quick tier WHILE the full assembly
  // gets its wait (both read the same SITREP assemblies).
  const quickP = cache ? null : quickParts().catch(() => null);
  const shared = await within(getShared(), maxWaitMs);
  const u = await deltaP;
  if (shared) return bodyFrom(shared, u.sinceMs, u.delta);
  if (cache) return bodyFrom(cache, u.sinceMs, u.delta, true);
  if (lastFailure && Date.now() - lastFailure.at < 60_000) return stub(u.sinceMs, `assembly failed: ${lastFailure.message}`, lastFailure.message);
  const quick = quickP ? await quickP : null;
  if (quick) return quickBodyFrom(quick, u.sinceMs);
  return stub(u.sinceMs, "assembling the command picture — first load takes a moment");
}

/** The whole board, however long it takes — exports and the AI read use this. */
export async function getCommandBoard(email: string, since?: number): Promise<CommandsBody> {
  const shared = cache && Date.now() - cache.at < TTL ? cache : await getShared();
  const u = await userDelta(email, since);
  return bodyFrom(shared, u.sinceMs, u.delta);
}
