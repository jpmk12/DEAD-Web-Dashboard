// The daily heartbeat — server-only (docs/PLAN-TREND-LEARNING.md §3 A4).
//
// Every daily series in this app is written lazily, inside an assembler, on
// the days that assembler runs. The capture extension already polls
// /api/alerts/check every 15 minutes whether or not the dashboard is open,
// and that route runs force protection + I&W, so warning_daily and
// force_posture_daily accrue on unopened days. Demand horizon, SITREP, crew,
// energy and spectrum do NOT run from it, so their series would have a gap
// on every day the dashboard stayed closed — and "of observed days" ratios
// are only as good as the days observed.
//
// touchDailySeries() runs those assemblers in the background, once per
// INTERVAL per process, each bounded and individually fail-safe. Every one
// is already cached and deterministic: this spends no model tokens and makes
// no fetch a page open would not make. It records nothing itself — the
// recorders live inside the assemblers, so a series added later is picked up
// by adding nothing here.

import { getUserPrefs } from "./userPrefs";
import { getDemandHorizon } from "./demandAssemble";
import { assembleSitrep, sitrepSummary } from "./sitrep";
import { getEnergyQuotes, backfillEnergyCloses } from "./energyPrices";
import { getSpectrumSummary } from "./spectrum";
import { listCrewRows, snapshotCrewDay } from "./crewStore";
import { warmCounterspace } from "./counterspaceAssemble";
import { pruneOldUsage } from "./anthropicLog";
import { pruneOldTrips } from "./trips";
import { pruneHouseholdBills } from "./householdStore";
import { pruneLineReads } from "./missionLineStore";
import { pruneDailySeries } from "./sensorStore";
import { getLineReads } from "./lineReadAssemble";

export const HEARTBEAT_INTERVAL_MS = 6 * 60 * 60_000;
const STEP_TIMEOUT_MS = 60_000;

let lastRunAt = 0;
let running: Promise<void> | null = null;

function bounded<T>(p: Promise<T>, ms = STEP_TIMEOUT_MS): Promise<T | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(null); });
  });
}

/** Fire-and-forget. Returns true when a pass was started this call. */
export function touchDailySeries(nowMs = Date.now()): boolean {
  if (running || nowMs - lastRunAt < HEARTBEAT_INTERVAL_MS) return false;
  // The FIRST pass of a fresh process starts a minute after the call that
  // triggered it (2026-11-24, the load-time review): that call is usually a
  // page load's alert check, and the pass — the demand horizon, a SITREP per
  // base, the counterspace sweep, three prunes — competed with the page for
  // the database pool, the GDELT queue and the AWC weather service.
  const delay = lastRunAt === 0 ? FIRST_PASS_DELAY_MS : 0;
  lastRunAt = nowMs;
  running = new Promise<void>((res) => setTimeout(res, delay)).then(runPass).finally(() => { running = null; });
  running.catch(() => {});
  return true;
}

const FIRST_PASS_DELAY_MS = 60_000;

/** For tests and the diag route: forget the last run. */
export function resetHeartbeat(): void { lastRunAt = 0; }

async function runPass(): Promise<void> {
  const prefs = await bounded(getUserPrefs(), 10_000);
  await Promise.all([
    bounded(getDemandHorizon()),
    bounded(getEnergyQuotes().then(() => backfillEnergyCloses())),
    bounded(getSpectrumSummary({ maxWaitMs: 8_000 })),
    bounded(listCrewRows().then(snapshotCrewDay)),
    // The counterspace catalogue: Space-Track's three queries + the SGP4
    // sweep, so the rpo:/prox: series accrue on days nobody opens the board.
    bounded(warmCounterspace(), 90_000),
    ...((prefs?.sitrepBases ?? []).map((b) => bounded(assembleSitrep(b).then(sitrepSummary)))),
  ]);
  // The declared lines' daily read (line_read_daily) — AFTER the SITREPs, so
  // the read finds them warm; without this a line read only on days someone
  // opened Glance, and its outcome would be scored against a gap.
  await bounded(getLineReads({ maxWaitMs: 60_000, force: true }));
  // Retention: each store states its window (usage 90 d, trips a year after
  // they end, bills 500 d — longer than the silence watch's longest cadence).
  // The prunes were written with the tables and never called, so every one
  // grew without bound (code review 2026-10-28). Each is best-effort.
  await Promise.all([
    bounded(pruneOldUsage(), 20_000),
    bounded(pruneOldTrips(), 20_000),
    bounded(pruneHouseholdBills(), 20_000),
    bounded(pruneLineReads(), 20_000),
    bounded(pruneDailySeries(), 20_000),
  ]);
}
