// LIMFAC / Mission-Impact derivation — PURE, client-safe, unit-tested. Turns
// the assembled SITREP signals (weather, NOTAMs, force protection, infra) plus
// any commander-entered LIMFACs into a leadership-facing mission-capability
// picture: per-function FMC/PMC/NMC, a ranked LIMFAC register, and CCIR flags.
//
// Discipline (mirrors the rest of the SITREP): CONSERVATIVE. Only field-closed
// and the NAVAID×forecast-weather fusion produce an automatic NMC; everything
// else caps at PMC so the tool never overstates. When the driving feed is
// UNREACHABLE the function is UNKNOWN, never FMC — a dead source must not read
// as "green". These are planning aids for the commander's judgment, not
// directive readiness calls.

import { WORKS_RE } from "./runwayClosure";
import type { SitrepPayload } from "./sitrep";
import { closureWindows, type ClosureWindow } from "./sitrepSignals";
import { notamSubject } from "./notamSubject";
import { readApproachNotam, precisionOutageCover } from "./approachNotam";

export type Capability = "fmc" | "pmc" | "nmc" | "unknown";

export interface MissionFunctionStatus {
  key: string;
  label: string;
  capability: Capability;
  driver: string;
  window: string | null;
  limfacIds: string[];
  derived?: boolean;      // marks the NAVAID×weather fusion
}

export type LimfacSource = "auto" | "manual";
export type LimfacStatus = "new" | "ongoing" | "improving" | "worsening" | "resolved";

export interface Limfac {
  id: string;
  fn: string;             // mission-function key
  fnLabel: string;
  capability: Capability;
  source: LimfacSource;
  status: LimfacStatus;
  window: string | null;
  driver: string;
  impact: string;
  mitigation?: string;
  ask?: string;
  ccir?: boolean;
  enteredBy?: string;     // manual attribution (display name/email)
  stale?: boolean;        // manual LIMFAC whose window has passed but still active
}

export interface CcirFlag { key: string; text: string }

export interface MissionImpact {
  state: Capability;
  functions: MissionFunctionStatus[];
  limfacs: Limfac[];
  ccir: CcirFlag[];
  /** Per function: how long it has been PMC/NMC, of observed days (lib/limfacTrend, PLAN §6 D3). */
  chronicity?: Record<string, { state: string; label: string | null }>;
  /** Per function: typical days to resolve a manual LIMFAC here. */
  resolution?: { fn: string; n: number; medianDays: number | null; label: string }[];
  /** The next runway closure inside the 48-h horizon while the runway is
   *  open now — stated with the runway count so no reader (human or model)
   *  has to guess whether it is the only one. Null when none. */
  upcoming?: UpcomingClosure | null;
}

/** A runway closure that has not started yet. `sole` = the field has no
 *  other runway (an undesignated "RWY CLSD", or OurAirports counts one), so
 *  the window is a FIELD closure, never "single-runway operations".
 *  `runwayCount` 0 = OurAirports did not answer — the count is UNKNOWN and
 *  every sentence built from this says so. `routine` = a published schedule
 *  or works wording (WIP / construction / maintenance / resurfacing). */
export interface UpcomingClosure {
  label: string;
  window: string;
  startsInH: number;
  sole: boolean;
  runwayCount: number;
  recurring: boolean;
  routine: boolean;
}

/** One sentence for a runway closure that has not started: the plain fact,
 *  the runway count stated, never "single-runway" for a sole runway. PURE. */
export function upcomingClosureLine(u: UpcomingClosure): string {
  const why = u.routine ? (u.recurring ? "scheduled works, recurring NOTAM" : "scheduled works") : "NOTAM";
  const lead = u.startsInH >= 1 ? `in ~${u.startsInH} h` : "within the hour";
  if (u.sole) return `sole runway${u.label === "RWY" ? "" : ` ${u.label}`} closes ${u.window} (${lead}; ${why}) — no launch or recovery inside that window, field open outside it`;
  if (u.runwayCount > 1) return `${u.label} closes ${u.window} (${lead}; ${why}) — ${u.runwayCount === 2 ? "the other runway stays" : `${u.runwayCount - 1} other runways stay`} open`;
  return `${u.label} closes ${u.window} (${lead}; ${why}) — runway count UNKNOWN: if it is the only runway the field is closed for that window`;
}

// Commander-entered LIMFAC as stored (lib/limfacStore). Windows are ISO or null.
export interface ManualLimfac {
  id: string;
  icao: string;
  fn: string;
  capability: Capability;
  driver: string;
  impact: string;
  mitigation?: string | null;
  ask?: string | null;
  ccir?: boolean;
  fromISO?: string | null;
  toISO?: string | null;
  status: LimfacStatus;
  enteredBy?: string | null;
  createdAt: string;
  /** Last status change — the resolution time when status is "resolved". */
  updatedAt?: string | null;
}

export const MISSION_FUNCTIONS: { key: string; label: string }[] = [
  { key: "launch_recovery", label: "Launch & Recovery" },
  { key: "all_weather_night", label: "All-Weather / Night" },
  { key: "throughput", label: "Throughput / Parking" },
  { key: "fuel_servicing", label: "Fuel / Servicing" },
  { key: "arff", label: "Fire / Crash Rescue (ARFF)" },
  { key: "c2_comms", label: "C2 / Comms" },
  { key: "force_protection", label: "Force Protection / Access" },
];
const FN_LABEL: Record<string, string> = Object.fromEntries(MISSION_FUNCTIONS.map((f) => [f.key, f.label]));
export function functionLabel(key: string): string { return FN_LABEL[key] ?? key; }

const CAP_RANK: Record<Capability, number> = { fmc: 0, unknown: 1, pmc: 2, nmc: 3 };
const worse = (a: Capability, b: Capability): Capability => (CAP_RANK[a] >= CAP_RANK[b] ? a : b);

export const CAP_LONG: Record<Capability, string> = {
  fmc: "Fully Mission Capable",
  pmc: "Partially Mission Capable",
  nmc: "Non-Mission Capable",
  unknown: "Status Unknown",
};

const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getUTCHours()).padStart(2, "0")}${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

// Format a window from a closure bar for display: "1330–2200Z" / "–1400Z"
// (already in effect) / "1330Z–UFN" (open-ended).
function windowLabelFor(w: ClosureWindow, nowMs: number): string {
  const start = w.fromMs <= nowMs + 60_000 ? "" : hhmm(w.fromMs);
  const end = w.openEnded ? "UFN" : hhmm(w.toMs);
  return `${start}–${end}Z`;
}

function isoWindow(fromISO?: string | null, toISO?: string | null): string | null {
  const f = fromISO ? Date.parse(fromISO) : NaN;
  const t = toISO ? Date.parse(toISO) : NaN;
  if (!Number.isFinite(f) && !Number.isFinite(t)) return null;
  const start = Number.isFinite(f) ? hhmm(f) : "";
  const end = Number.isFinite(t) ? hhmm(t) : "UFN";
  return `${start}–${end}Z`;
}

const NAVAID_RE = /\bILS|LOC|VOR|TACAN|RNAV|GLIDESLOPE|\bGS\b|PAPI|VASI|APCH|APPROACH/i;
// A NAVAID / approach NOTAM is an OUTAGE only when it says so. "ILS RWY 24 GS
// UNMONITORED" or a RAIM prediction is advisory and must not, under forecast
// IFR, read as "no usable precision approach".
const OUTAGE_RE = /\bU\/S\b|\bUNSERVICEABLE\b|\bOTS\b|\bOUT OF SERVICE\b|\bINOP(?:ERATIVE)?\b|\bCLSD\b|\bCLOSED\b|\bNOT\s+AUTH(?:ORIZED)?\b|\bNA\b|\bUNUSABLE\b|\bWITHDRAWN\b|\bSUSPENDED\b/i;
// The runway is the primary driver of airfield capability. A taxiway or apron
// closure caps THROUGHPUT at PMC and may never drive launch/recovery or the
// approach picture, whatever runways and aids its text names to place the
// closed segment (lib/notamSubject).
const isSurfaceOnly = (text: string) => { const s = notamSubject(text); return s === "taxiway" || s === "apron"; };

// ── Core derivation ──────────────────────────────────────────────────────────

export function deriveMissionImpact(p: SitrepPayload, manual: ManualLimfac[] = []): MissionImpact {
  const nowMs = Date.parse(p.generatedAt) || Date.now();
  const daipUp = p.ops.configured && p.ops.live;
  const windows = daipUp ? closureWindows(p.ops.groups.flatMap((g) => g.items), nowMs, 48) : [];

  const limfacs: Limfac[] = [];
  const ccir: CcirFlag[] = [];
  let n = 0;
  const nextId = () => `L-${String(++n).padStart(2, "0")}`;

  const push = (l: Omit<Limfac, "id" | "fnLabel" | "source" | "status"> & Partial<Pick<Limfac, "status">>): string => {
    const id = nextId();
    limfacs.push({ id, fnLabel: functionLabel(l.fn), source: "auto", status: l.status ?? "ongoing", ...l } as Limfac);
    return id;
  };

  const funcs: MissionFunctionStatus[] = [];
  let upcoming: UpcomingClosure | null = null;
  const addFn = (key: string, capability: Capability, driver: string, window: string | null, limfacIds: string[], derived?: boolean) =>
    funcs.push({ key, label: functionLabel(key), capability, driver, window, limfacIds, derived });

  // 1. Launch & Recovery ─────────────────────────────────────────────────────
  {
    // Runway / airfield closure windows (a scheduled NOTAM yields one per
    // occurrence). A window IN EFFECT at nowMs drives capability; the next
    // future one is named on the driver, never painted as the state now — a
    // closure at 1400Z is not single-runway ops at 0900Z. An unreadable
    // schedule is excluded (an extent the app cannot claim).
    const rwyWindows = windows.filter((w) => /^RWY|^Airfield/.test(w.label) && w.kind === "closure" && !w.indeterminate && !isSurfaceOnly(w.text));
    const rwyClose = rwyWindows.find((w) => w.fromMs <= nowMs && w.toMs > nowMs) ?? null;
    const rwyNext = rwyClose ? null : rwyWindows.filter((w) => w.fromMs > nowMs).sort((a, b) => a.fromMs - b.fromMs)[0] ?? null;
    // "RWY CLSD" with no designator is THE runway; so is a designated one at a
    // field OurAirports says has exactly one. Either way nothing can launch or
    // recover for the window — that is NMC, not "single-runway operations".
    const soleRunway = Boolean(rwyClose && !/^Airfield/.test(rwyClose.label) && (rwyClose.label === "RWY" || p.ops.runwayCount === 1));
    const countUnknown = !(p.ops.runwayCount > 0);
    if (rwyNext && !/^Airfield/.test(rwyNext.label)) {
      upcoming = {
        label: rwyNext.label,
        window: windowLabelFor(rwyNext, nowMs),
        startsInH: Math.round((rwyNext.fromMs - nowMs) / 3_600_000),
        sole: rwyNext.label === "RWY" || p.ops.runwayCount === 1,
        runwayCount: p.ops.runwayCount > 0 ? p.ops.runwayCount : 0,
        recurring: Boolean(rwyNext.recurring),
        routine: Boolean(rwyNext.recurring) || WORKS_RE.test(rwyNext.text),
      };
    }
    // Crosswind on the BEST runway end — a field with an aligned runway is not
    // limited by the crossing one. Payloads without the outlook keep the old rule.
    const xwNow = p.weather.crosswind ? p.weather.crosswind.now : null;
    const xwRed = p.weather.crosswind ? (xwNow?.flag === "r" ? xwNow : null) : p.ops.runwayWinds.find((r) => r.flag === "r");
    // Freezing precipitation OBSERVED at the field (the icing read's METAR red).
    const fzObserved = (p.weather.icing?.drivers ?? []).find((d) => d.tone === "r" && d.source === "METAR") ?? null;
    const lifr = p.weather.now?.flightCategory === "LIFR";
    const closure = p.ops.closure ?? { now: p.ops.fieldClosed, next: null, indeterminate: false };
    if (!daipUp) {
      addFn("launch_recovery", "unknown", "DAIP unreachable — runway/airfield status UNKNOWN", null, []);
    } else if (p.ops.fieldClosed) {
      const win = windowFromClose(windows, nowMs);
      const id = push({ fn: "launch_recovery", capability: "nmc", window: win, driver: "Airfield closed (NOTAM)", impact: "Airfield cannot support launch or recovery.", status: "new", ccir: true });
      addFn("launch_recovery", "nmc", `Airfield closed (NOTAM)${win ? ` ${win}` : ""}`, win, [id]);
      ccir.push({ key: "field_closed", text: `Airfield closed (NOTAM)${win ? ` ${win}` : ""}` });
    } else if (rwyClose && soleRunway) {
      const win = windowLabelFor(rwyClose, nowMs);
      const id = push({ fn: "launch_recovery", capability: "nmc", window: win, driver: `Sole runway closed (NOTAM${rwyClose.recurring ? ", scheduled" : ""})`, impact: "The only runway is closed for this window; no launch or recovery except as the NOTAM permits.", mitigation: "Plan arrivals/departures outside the window; confirm the EXC EMERG / special-flight clause with tower.", status: "new", ccir: true });
      addFn("launch_recovery", "nmc", `Sole runway closed ${win}`, win, [id]);
      ccir.push({ key: "runway_closed", text: `Sole runway closed (NOTAM) ${win}` });
    } else if (rwyClose && countUnknown) {
      // OurAirports did not answer: the runway count is UNKNOWN. Claiming
      // "single-runway operations" would assume a second runway exists.
      const win = windowLabelFor(rwyClose, nowMs);
      const id = push({ fn: "launch_recovery", capability: "pmc", window: win, driver: `Runway closure (${rwyClose.label}) — runway count unknown`, impact: "If this is the field's only runway, nothing launches or recovers in the window; if not, the field runs on its other runway(s). Confirm with the airfield.", mitigation: "Confirm the runway configuration before planning inside the window." });
      addFn("launch_recovery", "pmc", `${rwyClose.label} closed — runway count UNKNOWN`, win, [id]);
    } else if (rwyClose) {
      const win = windowLabelFor(rwyClose, nowMs);
      const id = push({ fn: "launch_recovery", capability: "pmc", window: win, driver: `Runway closure (${rwyClose.label})`, impact: "Single-runway operations; reduced surge capacity, no simultaneous ops.", mitigation: "Slot deconfliction with tower; brief crews on active-runway change." });
      addFn("launch_recovery", "pmc", `Single-runway ops — ${rwyClose.label} closed`, win, [id]);
      ccir.push({ key: "single_runway", text: `Single-runway operations (${rwyClose.label} closed ${win})` });
    } else if (closure.indeterminate) {
      // A closure NOTAM whose schedule the app could not read: not CLOSED (a
      // guess), not FMC (a dead certainty it lacks) — PMC with the NOTAM named.
      const id = push({ fn: "launch_recovery", capability: "pmc", window: null, driver: "Airfield closure NOTAM — schedule not parsed", impact: "An AD CLSD NOTAM carries a day/hour schedule the board could not read; the closure extent is UNKNOWN. Read the NOTAM.", mitigation: "Confirm the closure hours with the airfield before planning." });
      addFn("launch_recovery", "pmc", "AD closure NOTAM — schedule not parsed, see NOTAM", null, [id]);
    } else if (xwRed) {
      const id = push({ fn: "launch_recovery", capability: "pmc", window: null, driver: `Crosswind exceedance RWY ${xwRed.ident} (${xwRed.crossKt}kt${xwRed.gustCrossKt ? `G${xwRed.gustCrossKt}` : ""})`, impact: "Crosswind above advisory threshold; recovery limited to favourable runway ends." });
      addFn("launch_recovery", "pmc", `Crosswind exceedance RWY ${xwRed.ident}`, null, [id]);
    } else if (fzObserved) {
      const id = push({ fn: "launch_recovery", capability: "pmc", window: null, driver: "Freezing precipitation at the field (METAR)", impact: "Airframe and runway icing now: de-ice / anti-ice before departure, holdover times apply, braking action degraded and crosswind limits reduced on a contaminated runway.", mitigation: "Confirm de-ice capacity and fluid stock with the field; request braking action / RCR; plan holdover-time sequencing." });
      addFn("launch_recovery", "pmc", "Freezing precipitation — de-ice, braking degraded", null, [id]);
      ccir.push({ key: "freezing_precip", text: "Freezing precipitation observed at the field" });
    } else if (lifr) {
      const id = push({ fn: "launch_recovery", capability: "pmc", window: null, driver: "LIFR conditions", impact: "Ceiling/visibility at LIFR; launch/recovery restricted to lowest-minima aircraft/crews." });
      addFn("launch_recovery", "pmc", "LIFR conditions", null, [id]);
    } else {
      // Open now. A closure later in the horizon is said, with its window —
      // the capability is FMC until it starts.
      const sched = closure.next ? `airfield closure scheduled ${closure.next}`
        : upcoming ? upcomingClosureLine(upcoming)
        : rwyNext ? `${rwyNext.label} closure scheduled ${windowLabelFor(rwyNext, nowMs)}`
        : null;
      addFn("launch_recovery", "fmc", `${p.weather.now?.flightCategory ?? "VFR"}; runway open${sched ? ` — ${sched}` : ""}`, rwyNext ? windowLabelFor(rwyNext, nowMs) : closure.next, []);
    }
  }

  // 2. All-Weather / Night — the NAVAID × forecast-weather fusion ─────────────
  {
    const navaidGroup = p.ops.groups.find((g) => g.key === "navaid");
    // Only a NOTAM that takes the aid away is an outage: an ILS MONITOR out,
    // a CAT II restriction, a lighting component or an obstacle light on an
    // aid's mast leaves the approach (lib/approachNotam, ETAD 2026-12-13).
    const isOutage = (text: string) => !isSurfaceOnly(text) && OUTAGE_RE.test(text) && readApproachNotam(text).effect === "outage";
    const navaidWin = windows.find((w) => NAVAID_RE.test(w.label) && isOutage(w.text));
    const navaidItems = (navaidGroup?.items ?? []).filter((it) => isOutage(it.text));
    const reads = navaidItems.map((it) => readApproachNotam(it.text));
    const notes = (navaidGroup?.items ?? []).map((it) => readApproachNotam(it.text))
      .filter((a) => a.effect === "restricted" || (a.effect === "advisory" && /monitor/i.test(a.why)));
    const noteLine = notes.length
      ? ` — ${[...new Set(notes.map((a) => `${a.aid ?? "approach"}${a.runway ? ` RWY ${a.runway}` : ""}: ${a.effect === "restricted" ? "CAT II/III not authorised" : "monitor out, CAT I usable"}`))].slice(0, 2).join("; ")}`
      : "";
    const navaidOut = Boolean(navaidWin) || navaidItems.length > 0;
    // A precision outage on ONE runway end, at a field whose other end(s) the
    // NOTAMs leave alone, is not "no usable precision approach".
    const ends = p.ops.runwayEnds ?? [];
    const cover = precisionOutageCover(reads, ends);
    const otherEnds = navaidOut && !cover.all && cover.others.length > 0 ? cover.others : null;
    const tafBad = p.weather.tafWorst?.worst === "IFR" || p.weather.tafWorst?.worst === "LIFR"
      || p.weather.now?.flightCategory === "IFR" || p.weather.now?.flightCategory === "LIFR";
    const win = navaidWin ? windowLabelFor(navaidWin, nowMs) : null;
    if (!daipUp) {
      addFn("all_weather_night", "unknown", "DAIP unreachable — approach/NAVAID status UNKNOWN", null, []);
    } else if (navaidOut && tafBad && otherEnds) {
      const drv = navaidWin ? `${navaidWin.label} U/S` : (navaidItems[0]?.text.slice(0, 60) ?? "NAVAID/approach U/S");
      const ends2 = otherEnds.map((e) => `RWY ${e.padStart(2, "0")}`).join(" / ");
      const id = push({ fn: "all_weather_night", capability: "pmc", window: win, driver: `${drv} × TAF ${p.weather.tafWorst?.worst ?? p.weather.now?.flightCategory} — ${ends2} not reported out`, impact: `Precision approach to the affected end lost in forecast instrument conditions; recovery relies on ${ends2} — tailwind and crosswind decide whether it can be flown.`, mitigation: `Confirm the ${ends2} approach is up and its minimums with the field; check the wind for ${ends2}; pre-coordinate an alternate if it is out of limits.` });
      addFn("all_weather_night", "pmc", `${drv} × forecast IFR — ${ends2} approach not reported out`, win, [id], true);
    } else if (navaidOut && tafBad) {
      const drv = navaidWin ? `${navaidWin.label} U/S` : (navaidItems[0]?.text.slice(0, 60) ?? "NAVAID/approach U/S");
      const id = push({ fn: "all_weather_night", capability: "nmc", window: win, driver: `${drv} × TAF ${p.weather.tafWorst?.worst ?? p.weather.now?.flightCategory}`, impact: "No usable precision approach in forecast instrument conditions; night/IFR arrivals at divert risk.", mitigation: "Request ASR/GCA from approach control; pre-coordinate an alternate.", status: "new", ccir: true });
      addFn("all_weather_night", "nmc", `${drv} × forecast IFR — no usable approach`, win, [id], true);
      ccir.push({ key: "no_approach", text: `No usable precision approach in forecast conditions${win ? ` (${win})` : ""}` });
    } else if (navaidOut) {
      const drv = navaidWin ? `${navaidWin.label} U/S` : "NAVAID/approach U/S";
      const id = push({ fn: "all_weather_night", capability: "pmc", window: win, driver: drv, impact: "Approach unavailable (VFR — not currently required); night/instrument capability reduced." });
      addFn("all_weather_night", "pmc", `${drv} (VFR — not required now)`, win, [id]);
    } else if ((p.weather.icing?.sigmets ?? []).some((x) => x.inEffect && !x.unplaced)) {
      // A SIGMET icing is severe icing; one in effect over the approach band
      // limits who can fly the approach, whatever the ceiling.
      const sg = p.weather.icing!.sigmets.find((x) => x.inEffect && !x.unplaced)!;
      const win = sg.toMs ? `until ${new Date(sg.toMs).toISOString().slice(11, 16).replace(":", "")}Z` : null;
      const id = push({ fn: "all_weather_night", capability: "pmc", window: win, driver: "SIGMET icing over the approach", impact: "Severe icing forecast in the approach band — aircraft not certified for known icing cannot fly the approach; certified aircraft should minimise time in it.", mitigation: "Plan descents above / below the band where possible; brief anti-ice use; pre-coordinate an alternate outside the area.", ccir: true });
      addFn("all_weather_night", "pmc", `SIGMET icing over the approach${win ? ` ${win}` : ""}`, win, [id]);
      ccir.push({ key: "icing_sigmet", text: `Severe icing SIGMET over the approach${win ? ` (${win})` : ""}` });
    } else {
      // A field whose TAF verifies as under-forecasting is noted, never
      // downgraded — the capability is real, the forecast is the caveat.
      addFn("all_weather_night", "fmc", (p.weather.tafSkill?.warn ? `Approaches available (TAF under-forecasts here: ${p.weather.tafSkill.under} of ${p.weather.tafSkill.paired} days)` : "Approaches available") + noteLine, null, []);
    }
  }

  // 3. Throughput / Parking ──────────────────────────────────────────────────
  {
    const twyWin = windows.find((w) => /^TWY|Apron/i.test(w.label));
    if (!daipUp) {
      addFn("throughput", "unknown", "DAIP unreachable — taxiway/apron status UNKNOWN", null, []);
    } else if (twyWin) {
      const win = windowLabelFor(twyWin, nowMs);
      const id = push({ fn: "throughput", capability: "pmc", window: win, driver: `${twyWin.label} ${twyWin.kind === "closure" ? "closed" : "limited"}`, impact: "Reduced taxi routing / ramp capacity; added time to launch/recovery turn.", mitigation: "Marshal via alternate taxiway; sequence departures to hold congestion." });
      addFn("throughput", "pmc", `${twyWin.label} ${twyWin.kind === "closure" ? "closed" : "limited"}`, win, [id]);
    } else {
      addFn("throughput", "fmc", "Taxiways/ramp open", null, []);
    }
  }

  // 4. Fuel / Servicing ──────────────────────────────────────────────────────
  {
    const fuel = p.ops.fuel;
    if (!fuel || !fuel.live) {
      addFn("fuel_servicing", "unknown", "Fuel NOTAM feed unreachable — UNKNOWN", null, []);
    } else if (fuel.items.length > 0) {
      const unavbl = fuel.items.some((t) => /UNAVBL|NOT\s+AVBL/i.test(t));
      const id = push({ fn: "fuel_servicing", capability: "pmc", window: null, driver: fuel.items[0].slice(0, 80), impact: unavbl ? "Fuel unavailable per NOTAM — sortie generation at risk." : "Fuel limitation per NOTAM; refuel throughput reduced." });
      addFn("fuel_servicing", "pmc", unavbl ? "Fuel unavailable (NOTAM)" : "Fuel limitation (NOTAM)", null, [id]);
      if (unavbl) ccir.push({ key: "fuel_unavbl", text: "Fuel unavailable (NOTAM)" });
    } else {
      addFn("fuel_servicing", "fmc", "No fuel NOTAMs", null, []);
    }
  }

  // 5. ARFF — no automated feed; manual-only (a stub function unless a manual
  //    LIMFAC covers it). Shows UNKNOWN→FMC baseline of "no reported limitation".
  addFn("arff", "fmc", "No reported ARFF limitation", null, []);

  // 6. C2 / Comms ────────────────────────────────────────────────────────────
  {
    const inet = p.infra.internet;
    const nasDown = p.infra.nas?.live && p.infra.nas.nearby.some((x) => x.kind === "closure" || x.kind === "groundStop");
    // Spectrum drivers (REVIEW-CYBER-SPACE §3.2): the field inside a HIGH
    // GPS-interference cell, a severe space-weather ops impact, or a KEV
    // entry in ransomware use on a declared edge vendor each cap C2/Comms
    // at PMC — conservative, never NMC, and never FMC from a dead sensor.
    const spec = p.spectrum;
    const specLed = p.status.spectrum ?? "u";
    const specDriver = spec
      ? spec.pnt.live && spec.pnt.cellLevel >= 2 ? "Field inside a HIGH GPS-interference cell (GPSJam)"
        : spec.spaceWx.impacts.find((i) => i.led === "r") ? `Space weather: ${spec.spaceWx.impacts.find((i) => i.led === "r")!.label} — ${spec.spaceWx.impacts.find((i) => i.led === "r")!.now}`
        : spec.edge.hits.some((h) => h.ransomware) ? `KEV in known ransomware use on declared vendor ${spec.edge.hits.find((h) => h.ransomware)!.vendor} (${spec.edge.hits.find((h) => h.ransomware)!.cve})`
        : null
      : null;
    if (!inet.live && !p.infra.nas?.live && specLed === "u") {
      addFn("c2_comms", "unknown", "Connectivity and spectrum sensors unreachable — UNKNOWN", null, []);
    } else if (inet.led === "r") {
      const id = push({ fn: "c2_comms", capability: "pmc", window: null, driver: `Internet degradation (${inet.entity ?? "region"})`, impact: "Regional connectivity degraded; C2 / reachback may be affected." });
      addFn("c2_comms", "pmc", "Internet degradation detected", null, [id]);
      ccir.push({ key: "comms", text: "Internet/comms degradation detected" });
    } else if (specLed === "r" && specDriver) {
      const id = push({ fn: "c2_comms", capability: "pmc", window: null, driver: specDriver, impact: spec!.pnt.cellLevel >= 2 ? "GPS-dependent approaches and PNT-timed systems unreliable at the field; plan ILS/TACAN alternates and verify RAIM." : specDriver.startsWith("Space") ? "HF / SATCOM / GPS margins reduced; brief lost-comms and PNT-degraded procedures." : "An exploited vulnerability on a declared edge device sits on the wing's networks; C2 exposure until patched.", mitigation: spec!.pnt.cellLevel >= 2 ? "Non-GPS approach briefed; EW awareness on arrival/departure." : undefined });
      addFn("c2_comms", "pmc", specDriver, null, [id]);
      ccir.push({ key: "spectrum", text: specDriver });
    } else if (inet.led === "a" || nasDown || p.infra.commsNews.length > 0 || specLed === "a") {
      addFn("c2_comms", "fmc", specLed === "a" && !nasDown && inet.led !== "a" ? "Spectrum signal (watch) — see Spectrum card" : nasDown ? "FAA NAS program nearby (watch)" : "Minor connectivity signal (watch)", null, []);
    } else {
      addFn("c2_comms", "fmc", "Connectivity and spectrum nominal", null, []);
    }
  }

  // 7. Force Protection / Access ─────────────────────────────────────────────
  {
    const fp = p.threats.fp;
    if (!fp) {
      addFn("force_protection", "unknown", "Force Protection assessment unavailable — UNKNOWN", null, []);
    } else if (fp.composite === "red") {
      const id = push({ fn: "force_protection", capability: "pmc", window: null, driver: fp.topDriver, impact: "Elevated force-protection posture; access/operations may require posture change." });
      addFn("force_protection", "pmc", `FP RED — ${fp.topDriver}`, null, [id]);
      ccir.push({ key: "fp_red", text: `Force protection posture RED — ${fp.topDriver}` });
    } else if (fp.composite === "amber") {
      addFn("force_protection", "fmc", `FP amber (watch) — ${fp.topDriver}`, null, []);
    } else {
      addFn("force_protection", "fmc", "No elevated force-protection drivers", null, []);
    }
  }

  // ── Merge commander-entered LIMFACs ────────────────────────────────────────
  for (const m of manual) {
    if (m.status === "resolved") continue;
    // A commander LIMFAC whose end window is in the past but which hasn't been
    // resolved — prompt the entrant to confirm or clear it so leadership never
    // sees a stale limitation. (Auto LIMFACs self-clear as their NOTAM expires.)
    const endMs = m.toISO ? Date.parse(m.toISO) : NaN;
    const stale = Number.isFinite(endMs) && endMs < nowMs;
    const lf: Limfac = {
      id: m.id, fn: m.fn, fnLabel: functionLabel(m.fn), capability: m.capability,
      source: "manual", status: m.status, window: isoWindow(m.fromISO, m.toISO),
      driver: m.driver, impact: m.impact,
      mitigation: m.mitigation ?? undefined, ask: m.ask ?? undefined,
      ccir: m.ccir, enteredBy: m.enteredBy ?? undefined, stale,
    };
    limfacs.push(lf);
    if (m.ccir) ccir.push({ key: `manual_${m.id}`, text: `${functionLabel(m.fn)}: ${m.driver}` });
    // Worsen the matching function's capability if the manual entry is worse.
    const fn = funcs.find((f) => f.key === m.fn);
    if (fn) {
      if (CAP_RANK[m.capability] > CAP_RANK[fn.capability]) {
        fn.capability = m.capability;
        fn.driver = m.driver;
        fn.window = lf.window ?? fn.window;
      }
      fn.limfacIds.push(m.id);
    }
  }

  // Rank the register: NMC first, then PMC, then unknown; CCIR-flagged float up.
  limfacs.sort((a, b) =>
    (CAP_RANK[b.capability] - CAP_RANK[a.capability]) ||
    (Number(Boolean(b.ccir)) - Number(Boolean(a.ccir))));

  // Overall airfield state = worst function.
  const state = funcs.reduce<Capability>((acc, f) => worse(acc, f.capability), "fmc");

  return { state, functions: funcs, limfacs, ccir, upcoming };
}

// Helper: the airfield closure window IN EFFECT now (for the closed case) —
// a future occurrence is not the window the field is closed for right now.
function windowFromClose(windows: ClosureWindow[], nowMs: number): string | null {
  const w = windows.find((x) => /^Airfield/.test(x.label) && x.kind === "closure" && !x.indeterminate && x.fromMs <= nowMs && x.toMs > nowMs)
    ?? windows.find((x) => /^Airfield/.test(x.label) && x.kind === "closure" && !x.indeterminate);
  return w ? windowLabelFor(w, nowMs) : null;
}

// Deterministic Commander's Read built PURELY from the mission picture — the
// non-AI fallback so leadership never sees a blank card when the model call
// fails or AI is disabled. No synthesis beyond what the signals already state;
// clearly flagged as auto (ai:false) at the call site so it's not mistaken for
// the AI leadership read. Client-safe + unit-tested.
export function fallbackCommanderRead(
  mi: MissionImpact,
  icao: string,
): { bluf: string[]; watch: string[]; asks: string[] } {
  const limiting = mi.limfacs.filter(
    (l) => l.capability === "nmc" || l.capability === "pmc" || l.capability === "unknown",
  );
  const drivers = limiting.slice(0, 2).map((l) => `${l.fnLabel}${l.window ? ` (${l.window})` : ""}`).join("; ");
  const bluf: string[] = [];

  const tail = drivers
    ? ` — driven by ${drivers}.`
    : mi.state === "fmc"
      ? " — no limiting factors reported."
      : ".";
  bluf.push(`${icao} is ${CAP_LONG[mi.state]}${tail}`);

  const worst = limiting[0];
  bluf.push(worst
    ? `Greatest impact: ${worst.driver} — ${worst.impact}.`
    : "Airfield operating within normal parameters; watch weather and NOTAM changes.");

  const timed = limiting.find((l) => l.window);
  bluf.push(timed
    ? `Projected recovery when the ${timed.fnLabel} window clears (${timed.window}).`
    : mi.state === "fmc"
      ? "No time-bound limiting factors."
      : "Recovery time not established — LIMFAC window(s) open-ended.");

  const asks = mi.limfacs.map((l) => l.ask).filter((a): a is string => Boolean(a && a.trim())).slice(0, 3);
  const watch = mi.ccir.map((c) => c.text).slice(0, 3);
  return { bluf, watch, asks };
}
