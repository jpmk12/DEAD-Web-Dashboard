// Server assembly for the cue detectors — the PURE grammar and ladder
// (lib/cueGrammar, lib/cueLadder) over the operator's OWN 14-day pool (X
// captures, newsletters, captured articles, OSINT feeds — the same pool the
// themes and lift chatter read) and the tracked fields (getOwnPlaces, so a
// post naming your spoke is placed and marked yours).
//
// No model call, no new fetch, no series yet: phase 2 records per-detector
// series and passes the sensor legs (ADS-B, hub series, NOTAMs) in as
// `sensors`. Bounded like every assembly: a request handler gets a warm
// cache at once, an expired one at once flagged `pending` while the next
// runs, else what settles within maxWaitMs, else a pending stub.

import { getOwnSourcePool, getMilAircraft } from "./warningSensors";
import { getOwnPlaces } from "./ownPlaces";
import { listCues, listRotations, listTierOverrides, listCueFeedback, type CueVerdict } from "./cueStore";
import { buildCueSpec, cueRegister, cuePlaces, authorTiers, explainCue, explainLines, type CueRow, type CueExplain, type AuthorTier } from "./cueGrammar";
import { readCueDetector, precursorBoard, CUE_CHAINS, CUE_STATE_RANK, CUE_BOARD_AORS, type CueDetectorRead, type PrecursorRow, type CueSensorLeg } from "./cueLadder";
import { getConflictZones } from "./conflictZonesFetch";
import { getAllStateAdvisories } from "./stateAdvisories";
import { adsbCounts, waypointCounts, buildSensorLegs, allAdsbKeys, airspaceLegs, drawdownLegs, officialRotations, type KnownRotation } from "./cueSensors";
import { recordSensorDay, getSensorSeriesMany } from "./sensorStore";
import { bestBaseline, type Baseline } from "./series";
import type { NewsItem } from "./types";
import { withTimeout } from "@/lib/withTimeout";

export interface CuesBody {
  generatedAt: string;
  /** The register (built-ins + stored rows); NULL when the store did not
   *  answer — the built-ins still run and `note` says so. */
  register: CueRow[] | null;
  detectors: CueDetectorRead[];
  board: PrecursorRow[];
  pool: { items: number; answered: boolean; authors: number; spotters: number; aggregators: number };
  /** Sensor state this pass: ADS-B answered, aircraft seen, the legs keyed
   *  adsb:/bridge:/hub: (what each would say), rotations in force. */
  sensors: { adsb: boolean; aircraft: number; legs: Record<string, CueSensorLeg>; rotations: KnownRotation[]; rotationsStore: boolean };
  /** Author → tier (suggested, with the crew's override applied) and posts. */
  tiers: Record<string, { tier: AuthorTier; posts: number; specific: number; overridden?: boolean }>;
  /** `<detectorId>|<itemId>` → ✓ / ✕ (null when the store did not answer). */
  feedback: Record<string, CueVerdict> | null;
  pending?: boolean;
  note?: string;
}

const TTL = 5 * 60 * 1000;
let cache: { at: number; body: CuesBody } | null = null;
let inflight: Promise<CuesBody> | null = null;
// Bumped on a write: an older in-flight read must not be cached over a save.
let gen = 0;

const emptyPool = { items: 0, answered: false, authors: 0, spotters: 0, aggregators: 0 };
const emptySensors = { adsb: false, aircraft: 0, legs: {}, rotations: [], rotationsStore: false };

export async function getCueReadsFull(): Promise<CuesBody> {
  if (cache && Date.now() - cache.at < TTL) return cache.body;
  if (inflight) return inflight;
  const mine = gen;
  const p: Promise<CuesBody> = assemble()
    .then((body) => { if (mine === gen) cache = { at: Date.now(), body }; return body; })
    .finally(() => { if (inflight === p) inflight = null; });
  inflight = p;
  return p;
}

export async function getCueReads(opts: { maxWaitMs?: number; force?: boolean } = {}): Promise<CuesBody> {
  if (opts.force) resetCuesCache();
  if (cache && Date.now() - cache.at < TTL) return cache.body;
  if (cache) { getCueReadsFull().catch(() => {}); return { ...cache.body, pending: true }; }
  const settled = await withTimeout(getCueReadsFull(), opts.maxWaitMs ?? 8_000);
  if (settled) return settled;
  return { generatedAt: new Date().toISOString(), register: null, detectors: [], board: [], pool: emptyPool, sensors: emptySensors, tiers: {}, feedback: null, pending: true, note: "reading your sources — ask again shortly" };
}

export function resetCuesCache(): void { cache = null; inflight = null; gen++; }

type Own = Awaited<ReturnType<typeof getOwnPlaces>>;
interface Gathered {
  items: NewsItem[]; answered: boolean; stored: CueRow[] | null; own: Own;
  mil: { type: string; lat: number; lon: number }[] | null;
  rotations: KnownRotation[] | null; overrides: Record<string, AuthorTier> | null; feedback: Record<string, CueVerdict> | null;
}

async function gather(withSensors = true): Promise<Gathered> {
  const [pool, stored, own, mil, rotations, overrides, feedback] = await Promise.all([
    withTimeout(getOwnSourcePool(), 20_000),
    withTimeout(listCues(), 4_000),
    withTimeout(getOwnPlaces(), 4_000),
    withSensors ? withTimeout(getMilAircraft(), 10_000) : Promise.resolve(null),
    withTimeout(listRotations(), 4_000),
    withTimeout(listTierOverrides(), 4_000),
    withTimeout(listCueFeedback(), 4_000),
  ]);
  return { items: pool?.window ?? [], answered: !!pool && pool.answered > 0, stored: stored ?? null, own: own ?? [], mil: mil ?? null, rotations: rotations ?? null, overrides: overrides ?? null, feedback: feedback ?? null };
}

const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Today's counts recorded (only from a live feed) and every key's normal. */
async function sensorInputs(mil: Gathered["mil"], own: Own, today: string) {
  const adsb = mil ? adsbCounts(mil) : null;
  const waypoints = mil ? waypointCounts(mil, CUE_CHAINS) : null;
  const icaos = [...new Set(own.map((p) => p.icao).filter(Boolean))].slice(0, 24);
  if (adsb && waypoints) {
    // Every key the legs read gets a value (0 included) — a live feed that
    // saw no tankers at Lajes is an observed 0, a dead feed writes nothing.
    const all: Record<string, number> = {};
    for (const k of allAdsbKeys()) all[k] = adsb[k] ?? 0;
    Object.assign(all, waypoints);
    await Promise.all(Object.entries(all).map(([k, v]) => recordSensorDay(k, today, v).catch(() => {})));
  }
  const keys = [
    ...allAdsbKeys(),
    ...Object.keys(waypoints ?? {}),
    ...icaos.flatMap((i) => [`tanker:${i.toLowerCase()}`, `mob:${i.toLowerCase()}`]),
  ];
  const series = (await withTimeout(getSensorSeriesMany([...new Set(keys)], 120), 6_000)) ?? {};
  const baselines: Record<string, Baseline> = {};
  const hubs: Record<string, number> = {};
  for (const [k, pts] of Object.entries(series)) {
    baselines[k] = bestBaseline(pts, today);
    if (/^(?:tanker|mob):/.test(k)) { const t = pts.find((p) => p.day === today); if (t) hubs[k] = t.value; }
  }
  return { inputs: { adsb, waypoints, baselines, hubs }, icaos };
}

async function assemble(): Promise<CuesBody> {
  const now = Date.now();
  const today = ymd(now);
  const g = await gather();
  const { items, answered, stored, own } = g;
  const register = cueRegister(stored ?? []);
  const suggested = authorTiers(items);
  const tiers: CuesBody["tiers"] = { ...suggested };
  for (const [a, t] of Object.entries(g.overrides ?? {})) tiers[a] = { ...(tiers[a] ?? { posts: 0, specific: 0 }), tier: t, overridden: true };
  const [{ inputs, icaos }, zones, advisories] = await Promise.all([
    sensorInputs(g.mil, own, today),
    withTimeout(getConflictZones(), 6_000),
    withTimeout(getAllStateAdvisories(), 6_000),
  ]);
  const legs = {
    ...buildSensorLegs(inputs, CUE_CHAINS, icaos),
    ...airspaceLegs(zones && zones.live ? zones.zones : null, now),
    ...drawdownLegs(advisories ?? null, now),
  };
  const rotations = [...(g.rotations ?? []), ...officialRotations(items, cuePlaces(own), now)];
  const rejectedFor = (id: string) => new Set(Object.entries(g.feedback ?? {}).filter(([k, v]) => v === "wrong" && k.startsWith(`${id}|`)).map(([k]) => k.slice(id.length + 1)));
  const detectors = register.filter((r) => r.enabled).map((r) =>
    readCueDetector(items, buildCueSpec(r.template, r.config, r.id, r.name), { nowMs: now, ownPlaces: own, observed: answered, tiers, sensors: legs, rotations, rejected: rejectedFor(r.id) }));
  if (answered) {
    // The detector's best state per command — the series phase 5 scores.
    const rec: Promise<void>[] = [];
    for (const d of detectors) for (const aor of CUE_BOARD_AORS) {
      const best = d.groups.filter((x) => x.aor === aor && !x.returning).reduce((m, x) => Math.max(m, CUE_STATE_RANK[x.state]), 0);
      rec.push(recordSensorDay(`cue:${d.id.toLowerCase()}:${aor.toLowerCase()}`, today, best).catch(() => {}));
    }
    await Promise.all(rec);
  }
  const t = Object.values(tiers);
  return {
    generatedAt: new Date(now).toISOString(),
    register: stored === null ? null : register,
    detectors,
    board: precursorBoard(detectors),
    pool: { items: items.length, answered, authors: t.length, spotters: t.filter((x) => x.tier === "spotter").length, aggregators: t.filter((x) => x.tier === "aggregator").length },
    sensors: { adsb: !!g.mil, aircraft: g.mil?.length ?? 0, legs, rotations, rotationsStore: g.rotations !== null },
    tiers,
    feedback: g.feedback,
    note: stored === null ? "the detector register did not answer — running the built-in detectors" : !answered ? "your sources did not answer — every detector reads UNKNOWN" : undefined,
  };
}

/** The owner's tuning read: what each enabled detector made of the pool —
 *  fires, refusals by reason, near misses, unknown places — plus the author
 *  tiers. Read-only, never cached, never feeds a level. */
export async function diagnoseCues(): Promise<{ lines: string[]; pool: CuesBody["pool"]; detectors: CueExplain[]; spotters: { author: string; posts: number; specific: number }[] }> {
  const now = Date.now();
  const { items, answered, stored, own, mil, rotations } = await gather(true);
  const register = cueRegister(stored ?? []).filter((r) => r.enabled);
  const places = cuePlaces(own);
  const detectors = register.map((r) => explainCue(items, buildCueSpec(r.template, r.config, r.id, r.name), now, places));
  const tiers = authorTiers(items);
  const t = Object.entries(tiers);
  const spotters = t.filter(([, v]) => v.tier === "spotter").sort((a, b) => b[1].specific - a[1].specific).slice(0, 20).map(([author, v]) => ({ author, posts: v.posts, specific: v.specific }));
  const pool = { items: items.length, answered, authors: t.length, spotters: t.filter(([, v]) => v.tier === "spotter").length, aggregators: t.filter(([, v]) => v.tier === "aggregator").length };
  const lines = [
    `pool: ${pool.items} items in 14 d · ${answered ? "answered" : "DID NOT ANSWER"} · ${pool.authors} authors (${pool.spotters} spotters | ${pool.aggregators} aggregators)`,
    `register: ${stored === null ? "store did not answer — built-ins" : `${register.length} enabled`}`,
    ...detectors.flatMap(explainLines),
    mil ? `adsb: ${mil.length} aircraft · ${Object.entries(adsbCounts(mil)).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k.slice(5)} ${v}`).join(", ") || "none classed"}` : "adsb: DID NOT ANSWER — every leg reads UNKNOWN",
    `rotations: ${rotations === null ? "store did not answer" : `${rotations.length} yours`} · ${officialRotations(items, places, now).length} announced in your sources (21 d)`,
    spotters.length ? `spotters: ${spotters.slice(0, 10).map((s) => `${s.author} ${s.specific}/${s.posts}`).join(", ")}` : "spotters: none — add spotter lists to the capture extension",
  ];
  return { lines, pool, detectors, spotters };
}
