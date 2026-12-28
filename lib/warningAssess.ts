// I&W assembler — server-only. Gathers live observations, folds them through the
// pure engine against the stored baseline, persists today's daily rollup, and
// returns the scored assessment + sensor health + divergence. Lazy-on-request
// with a 10-min in-process cache (the codebase-native pattern — no cron).

import { deriveWarning, scoreIndicators, type WarningAssessment, type ObservedState, type WarningLevel } from "./warning";
import { resolveWarningProblem } from "./warningProblems";
import { gatherObservations, type SensorHealth, type DivergenceState } from "./warningSensors";
import { gatherSpectrumObservations } from "./spectrumSensors";
import { getThemeReads } from "./themesAssemble";
import { themeIndicator } from "./themes";
import { getCueReads } from "./cuesAssemble";
import { cueIndicator } from "./cueWiring";
import { recordWarningDay, getWarningBaseline, getWarningAnomalyHistory, getMobilityBaseline, recordIndicatorDay, getIndicatorHistory, getLevelSeries } from "./warningStore";
import { getSensorBaseline, recordSensorDay } from "./sensorStore";
import { sensorKey } from "./sensorKeys";
import { leadIndicators, sparkCells, stateRun, STATE_ORDER, LEVEL_ORDER, type IndicatorDay, type LevelDay, type LeadRead, type SparkCell } from "./leadIndicators";

export interface IndicatorHistory { cells: SparkCell[]; run: number; observedDays: number }

export interface WarningAssessmentPlus extends WarningAssessment {
  sensorHealth: SensorHealth[];
  divergence: DivergenceState;
  /** Per-indicator 14-day sparkline + run length (PLAN §5 C1); absent on an old cache entry. */
  history?: Record<string, IndicatorHistory>;
  /** Which indicators stepped up before the board's level-ups. */
  lead?: LeadRead;
}

const TTL = 10 * 60 * 1000;
const cache = new Map<string, { at: number; data: WarningAssessmentPlus }>();

export function resetWarningCache(): void { cache.clear(); inflight.clear(); }

// One pass per board at a time: a cold board is asked for by /api/warning,
// alerts, commands, demand, spectrum, the OE context and Ask at once, and
// each used to run its own full sensor pass (code review 2026-10-28).
const inflight = new Map<string, Promise<WarningAssessmentPlus | null>>();

export async function assessWarning(problemId: string): Promise<WarningAssessmentPlus | null> {
  const hit = cache.get(problemId);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const running = inflight.get(problemId);
  if (running) return running;
  const p = assessWarningOnce(problemId).finally(() => { if (inflight.get(problemId) === p) inflight.delete(problemId); });
  inflight.set(problemId, p);
  return p;
}

/** The board's last assessment even when past its TTL, starting a refresh
 *  when it is — so a request handler can answer at once with the previous
 *  read (stale-while-revalidate, 2026-11-24) instead of waiting up to 12 s
 *  after the 10-min cache runs out. null when nothing was ever assessed. */
export function assessWarningStale(problemId: string): WarningAssessmentPlus | null {
  const hit = cache.get(problemId);
  if (!hit) return null;
  if (Date.now() - hit.at >= TTL) assessWarning(problemId).catch(() => {});
  return hit.data;
}

async function assessWarningOnce(problemId: string): Promise<WarningAssessmentPlus | null> {
  const resolved = await resolveWarningProblem(problemId);
  if (!resolved) return null;
  const { def, geo } = resolved;

  const hit = cache.get(problemId);
  if (hit && Date.now() - hit.at < TTL) return hit.data;

  const observedAt = new Date().toISOString();
  const day = observedAt.slice(0, 10); // UTC YYYY-MM-DD

  // The observed-mobility baseline feeds the divergence sensor (surge is
  // relative to this AOR's own normal, not a static bar).
  const none = { mean: null as number | null, samples: 0, kind: "none" as const };
  const [mobilityBaseline, pntBase, ransomBase, pntCovBase, oskyBase] = await Promise.all([
    getMobilityBaseline(problemId, day, 30).catch(() => none),
    getSensorBaseline(`pnt:${problemId}`, day, 30).catch(() => none),
    getSensorBaseline(`ransom:${problemId}`, day, 30).catch(() => none),
    getSensorBaseline(`pntcov:${problemId}`, day, 30).catch(() => none),
    getSensorBaseline(`osky:${problemId}`, day, 30).catch(() => none),
  ]);
  const classic = await gatherObservations(mobilityBaseline, geo, { mean: oskyBase.mean, samples: oskyBase.samples });
  // The spectrum indicators (PNT / cyber / space) ride the same request,
  // corroborated by the own-source slice the classic sensors just gathered.
  const spectrum = await gatherSpectrumObservations(geo, problemId, { pnt: pntBase, ransom: ransomBase, pntCov: pntCovBase }, classic.userNews)
    .catch(() => ({ observations: [], health: [{ indicatorId: "pnt_denial", live: false, note: "spectrum sensors failed" }], magnitudes: { pntCells: null, victims: null, pntCoverage: null, pntDate: null } }));
  // Declared themes attached to this board ride as watching-capped
  // indicators (lib/themes `themeIndicator`). Bounded: a cold themes read
  // never holds the board — the themes are simply absent this pass.
  const themes = await getThemeReads({ maxWaitMs: 4_000 }).catch(() => null);
  const attached = (themes?.reads ?? []).filter((r) => r.boards.includes(problemId));
  const themeRows = attached.map((r) => themeIndicator(r, problemId, observedAt));
  // Early cues into the board's command (lib/cueWiring): corroborated →
  // watching, confirmed by a sensor → active; a lead stays on the cue board.
  // Bounded like the themes: a cold cue read is simply absent this pass.
  const cues = geo.aor && geo.aor !== "UNKNOWN" ? await getCueReads({ maxWaitMs: 4_000 }).catch(() => null) : null;
  const cueRow = cues && cues.detectors.length ? cueIndicator(cues.detectors, geo.aor, problemId, observedAt, cues.pool.answered) : null;
  const extraRows = [...themeRows, ...(cueRow ? [cueRow] : [])];
  const boardDef = extraRows.length ? { ...def, indicators: [...def.indicators, ...extraRows.map((t) => t.def)] } : def;
  const observations = [...classic.observations, ...spectrum.observations, ...extraRows.flatMap((t) => (t.obs ? [t.obs] : []))];
  const health: SensorHealth[] = [...classic.health, ...spectrum.health, ...extraRows.map((t) => ({ indicatorId: t.def.id, live: t.live, note: t.note }))];
  const { divergence } = classic;
  const { baseline, samples } = await getWarningBaseline(problemId, day, 30).catch(() => ({ baseline: null as number | null, samples: 0 }));
  const priorAnomalies = await getWarningAnomalyHistory(problemId, day, 10).catch(() => [] as number[]);

  // rawScore depends only on observations → compute today's anomaly, then hand
  // the full trajectory series (prior days + today) to the pure engine.
  const rawScore = scoreIndicators(boardDef.indicators, observations).reduce((s, i) => s + i.contribution, 0);
  const todayAnomaly = rawScore - (baseline ?? 0);

  const assessment = deriveWarning(boardDef, observations, {
    baseline: baseline ?? undefined,
    baselineSamples: samples,
    anomalyHistory: [...priorAnomalies, todayAnomaly],
    observedAt,
  });

  // Persist today's rollup incl. the day-peak mobility count (fire-and-forget —
  // a DB hiccup must not fail the read). Only record a count the ADS-B sensor
  // actually produced — a dead feed must not write a fake 0 into the baseline.
  // The OpenSky FALLBACK's count is a different instrument (mil by ICAO
  // range, type unknown) — it keeps its own series (osky:) and never enters
  // the community-ADS-B baseline (mobility_count stays NULL that day).
  const mobilityLive = (health.find((h) => h.indicatorId === "mobility_divergence")?.live ?? false) && divergence.source !== "opensky";
  recordWarningDay(problemId, day, assessment.rawScore, assessment.anomaly, assessment.level, mobilityLive ? divergence.observedCount : null).catch(() => {});
  if (divergence.source === "opensky") recordSensorDay(`osky:${problemId}`, day, divergence.observedCount).catch(() => {});
  // Spectrum sensor counts → their own baselines (null when the feed was dead — nothing written).
  // GPSJam publishes the PRIOR day's file: the cells and the coverage are
  // recorded under the file's own date, so a day's series is that day's sky.
  const gpsDay = spectrum.magnitudes.pntDate && /^\d{4}-\d{2}-\d{2}$/.test(spectrum.magnitudes.pntDate) ? spectrum.magnitudes.pntDate : day;
  recordSensorDay(`pnt:${problemId}`, gpsDay, spectrum.magnitudes.pntCells).catch(() => {});
  recordSensorDay(`pntcov:${problemId}`, gpsDay, spectrum.magnitudes.pntCoverage ?? null).catch(() => {});
  recordSensorDay(`ransom:${problemId}`, day, spectrum.magnitudes.victims).catch(() => {});

  // Per-indicator state of record (PLAN §5 C1) — what the composite row
  // cannot say. `live` from the sensor health so a dead day is hollow.
  const liveOf = new Map(health.map((h) => [h.indicatorId, h.live]));
  recordIndicatorDay(problemId, day, assessment.indicators.map((i) => ({
    indicatorId: i.id, state: i.state, score: i.contribution, confidence: i.confidence, live: liveOf.get(i.id) ?? true,
  }))).catch(() => {});
  // Per-hub lift (PLAN §5 C2): only when the ADS-B feed answered.
  if (mobilityLive) {
    for (const h of divergence.byHub ?? []) {
      recordSensorDay(sensorKey("mob", h.icao), day, h.mobility).catch(() => {});
      recordSensorDay(sensorKey("tanker", h.icao), day, h.tanker).catch(() => {});
    }
  }

  // History reads for the board: per-indicator sparklines + run lengths and
  // the lead-indicator read (three level-ups before any claim). Read AFTER
  // today's write so today's cell is included; both fail-safe.
  const [indHist, levels] = await Promise.all([
    getIndicatorHistory(problemId, 60).catch(() => ({} as Record<string, { day: string; state: string; live: boolean }[]>)),
    getLevelSeries(problemId, 60).catch(() => [] as { day: string; level: string }[]),
  ]);
  const todayInd = new Map(assessment.indicators.map((i) => [i.id, { day, state: i.state, live: liveOf.get(i.id) ?? true }]));
  const indicatorDays: Record<string, IndicatorDay[]> = {};
  for (const [id, rows] of Object.entries(indHist)) {
    const clean = rows.filter((r) => STATE_ORDER.includes(r.state as ObservedState)).map((r) => ({ day: r.day, state: r.state as ObservedState, live: r.live }));
    if (!clean.some((r) => r.day === day) && todayInd.has(id)) clean.push(todayInd.get(id)!);
    indicatorDays[id] = clean;
  }
  for (const [id, t] of todayInd) if (!indicatorDays[id]) indicatorDays[id] = [t];
  const levelDays: LevelDay[] = levels.filter((l) => LEVEL_ORDER.includes(l.level as WarningLevel)).map((l) => ({ day: l.day, level: l.level as WarningLevel }));
  if (!levelDays.some((l) => l.day === day)) levelDays.push({ day, level: assessment.level });
  const history: Record<string, IndicatorHistory> = {};
  for (const [id, rows] of Object.entries(indicatorDays)) {
    const run = stateRun(rows);
    history[id] = { cells: sparkCells(rows, 14), run: run.run, observedDays: rows.filter((r) => r.live).length };
  }
  const lead = leadIndicators(levelDays, indicatorDays);

  const data: WarningAssessmentPlus = { ...assessment, sensorHealth: health, divergence, history, lead };
  cache.set(problemId, { at: Date.now(), data });
  return data;
}
