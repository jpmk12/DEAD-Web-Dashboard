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

import { getOwnSourcePool } from "./warningSensors";
import { getOwnPlaces } from "./ownPlaces";
import { listCues } from "./cueStore";
import { buildCueSpec, cueRegister, cuePlaces, authorTiers, explainCue, explainLines, type CueRow, type CueExplain } from "./cueGrammar";
import { readCueDetector, precursorBoard, type CueDetectorRead, type PrecursorRow } from "./cueLadder";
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
  pending?: boolean;
  note?: string;
}

const TTL = 5 * 60 * 1000;
let cache: { at: number; body: CuesBody } | null = null;
let inflight: Promise<CuesBody> | null = null;
// Bumped on a write: an older in-flight read must not be cached over a save.
let gen = 0;

const emptyPool = { items: 0, answered: false, authors: 0, spotters: 0, aggregators: 0 };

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
  return { generatedAt: new Date().toISOString(), register: null, detectors: [], board: [], pool: emptyPool, pending: true, note: "reading your sources — ask again shortly" };
}

export function resetCuesCache(): void { cache = null; inflight = null; gen++; }

async function gather(): Promise<{ items: NewsItem[]; answered: boolean; stored: CueRow[] | null; own: Awaited<ReturnType<typeof getOwnPlaces>> }> {
  const [pool, stored, own] = await Promise.all([
    withTimeout(getOwnSourcePool(), 20_000),
    withTimeout(listCues(), 4_000),
    withTimeout(getOwnPlaces(), 4_000),
  ]);
  return { items: pool?.window ?? [], answered: !!pool && pool.answered > 0, stored: stored ?? null, own: own ?? [] };
}

async function assemble(): Promise<CuesBody> {
  const now = Date.now();
  const { items, answered, stored, own } = await gather();
  const register = cueRegister(stored ?? []);
  const tiers = authorTiers(items);
  const detectors = register.filter((r) => r.enabled).map((r) =>
    readCueDetector(items, buildCueSpec(r.template, r.config, r.id, r.name), { nowMs: now, ownPlaces: own, observed: answered, tiers }));
  const t = Object.values(tiers);
  return {
    generatedAt: new Date(now).toISOString(),
    register: stored === null ? null : register,
    detectors,
    board: precursorBoard(detectors),
    pool: { items: items.length, answered, authors: t.length, spotters: t.filter((x) => x.tier === "spotter").length, aggregators: t.filter((x) => x.tier === "aggregator").length },
    note: stored === null ? "the detector register did not answer — running the four built-in detectors" : !answered ? "your sources did not answer — every detector reads UNKNOWN" : undefined,
  };
}

/** The owner's tuning read: what each enabled detector made of the pool —
 *  fires, refusals by reason, near misses, unknown places — plus the author
 *  tiers. Read-only, never cached, never feeds a level. */
export async function diagnoseCues(): Promise<{ lines: string[]; pool: CuesBody["pool"]; detectors: CueExplain[]; spotters: { author: string; posts: number; specific: number }[] }> {
  const now = Date.now();
  const { items, answered, stored, own } = await gather();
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
    spotters.length ? `spotters: ${spotters.slice(0, 10).map((s) => `${s.author} ${s.specific}/${s.posts}`).join(", ")}` : "spotters: none — add spotter lists to the capture extension",
  ];
  return { lines, pool, detectors, spotters };
}
