// Server sweep for force-posture moves — the defense/strategic/overview RSS
// sources the News tab already reads (fetchFeed, 5-min cache) plus ONE GDELT
// query (cached an hour), PLUS the user's own captured sources (X posts and
// reader-captured articles, 2026-10-27) — read by the PURE detector
// (lib/postureMoves) and cached 15 min. Feeds the Glance "Posture moves"
// strip (/api/posture-moves) and the demand horizon's `move` driver
// (lib/demandAssemble). No model call.
//
// The same pass reads the own sources for LIFT CHATTER (lib/mobilityChatter —
// tanker / airlift movement the plane-spotting community reports, named by
// destination): the clusters ride the body as `chatter`, the ones placed in
// a command and not returning home join `moves` as kind `lift`, and the
// distinct-handle count toward each command is recorded as the `chatter:`
// series so the app can later learn whether chatter precedes the ADS-B
// surge (lib/series.precedes). Newsletters are deliberately NOT read here —
// the Glance client already reads them, and the merge would double-count.
//
// Bounded like the other assemblies: a request handler calls
// getPostureMoves(maxWaitMs) and gets a `pending` stub on a cold start; the
// demand assembler, which already runs in the background, awaits the whole
// sweep.

import { fetchFeed } from "./rss";
import { BASE_NEWS_SOURCES } from "./newsSources";
import { gdeltSearch } from "./localNews";
import { detectPostureMoves, mergePostureMoves, setAsideItems, POSTURE_GDELT_QUERY, type PostureMove, type SetAsideItem } from "./postureMoves";
import { readChatter, clusterChatter, FOREIGN_SIDES, chatterToMoves, chatterSurge, chatterForIcao, explainChatter, type ChatterCluster, type ChatterExplain, type FieldChatter } from "./mobilityChatter";
import { getOwnPlaces } from "./ownPlaces";
import { getXItemsWindow } from "./xStore";
import { getCapturedArticles, articleToNewsItem } from "./articleStore";
import { recordSensorDay, getSensorSeriesMany } from "./sensorStore";
import { getMobilityHistory } from "./demandStore";
import { activeWarningProblems } from "./warningProblems";
import { chatterLeadRead, type ChatterLead } from "./seriesReads";
import { sensorKey } from "./sensorKeys";
import { AOR_LABELS, type Aor } from "./aor";
import type { NewsItem } from "./types";
import { withTimeout } from "@/lib/withTimeout";

export interface PostureMovesBody {
  generatedAt: string;
  moves: PostureMove[];
  /** Headlines that only looked like moves (an award, a fleet tracker, an
   *  opinion piece) — set aside, named so the panel can say so. ≤8. */
  setAside?: SetAsideItem[];
  /** Lift chatter clusters from the user's own sources (newest-first inside
   *  each; corroborated first). Empty when nothing was read. */
  chatter: ChatterCluster[];
  /** Watched countries' and allies' own mobility moves, read from the same
   *  pool — a category apart from U.S. lift; it feeds no level, no demand
   *  driver and no series. */
  foreignChatter: ChatterCluster[];
  /** Chatter naming each of the operator's OWN fields (destination or
   *  origin) in the sensor window, keyed by ICAO — the SITREP Ops row reads
   *  its own entry. Absent ICAO = no post named it. */
  fieldChatter: Record<string, FieldChatter>;
  /** Per command with chatter on record: does chatter toward it come before
   *  its ADS-B lift surges (lib/seriesReads `chatterLeadRead`)? A tally
   *  until three surges are on record; absent when the history read failed. */
  chatterLead?: Record<string, ChatterLead>;
  /** RSS feeds that answered, whether GDELT did, how many own-source items were read, and how many own fields joined the place list. */
  sources: { rss: number; rssTotal: number; gdelt: boolean; own: number; ownFields: number };
  pending?: boolean;
  note?: string;
}

const TTL = 15 * 60 * 1000;
let cache: { at: number; body: PostureMovesBody } | null = null;
let inflight: Promise<PostureMovesBody> | null = null;

/** The whole sweep, however long it takes (background callers only). */
export async function getPostureMovesFull(): Promise<PostureMovesBody> {
  if (cache && Date.now() - cache.at < TTL) return cache.body;
  if (inflight) return inflight;
  inflight = sweep().then((body) => { cache = { at: Date.now(), body }; return body; }).finally(() => { inflight = null; });
  return inflight;
}

/** Bounded for request handlers: warm cache instantly; a cold sweep is
 *  started and what settles within `maxWaitMs` is returned, else the last
 *  body flagged pending, else a pending stub. */
export async function getPostureMoves(maxWaitMs = 8_000): Promise<PostureMovesBody> {
  if (cache && Date.now() - cache.at < TTL) return cache.body;
  // Stale-while-revalidate (2026-11-24): an expired sweep is served at once,
  // flagged `pending`, while the next one runs.
  if (cache) { getPostureMovesFull().catch(() => {}); return { ...cache.body, pending: true }; }
  const settled = await withTimeout(getPostureMovesFull(), maxWaitMs);
  if (settled) return settled;
  return { generatedAt: new Date().toISOString(), moves: [], chatter: [], foreignChatter: [], fieldChatter: {}, sources: { rss: 0, rssTotal: 0, gdelt: false, own: 0, ownFields: 0 }, pending: true, note: "sweeping the defense feeds — ask again shortly" };
}

export function resetPostureMovesCache(): void { cache = null; }

/** The user's own captured sources as items: every X post in the 14-day
 *  window (fair by handle — the chatter and posture grammars window by date
 *  themselves) and reader-captured articles. */
async function ownSourceItems(): Promise<NewsItem[]> {
  const [xs, arts] = await Promise.all([withTimeout(getXItemsWindow(), 6_000), withTimeout(getCapturedArticles(200), 6_000)]);
  const items: NewsItem[] = [];
  if (xs) for (const x of xs) items.push({ id: `x-${x.id}`, title: x.text.replace(/\s+/g, " ").trim(), source: `𝕏 @${x.handle}`, category: "social", pubDate: x.postedAt ?? x.importedAt, summary: x.quoted?.text ?? "", link: x.url });
  if (arts) for (const a of arts) items.push({ ...articleToNewsItem(a, 1200), source: `📄 ${a.source}` });
  return items;
}

/** The owner's tuning read: what the chatter grammar made of the own-source
 *  pool right now (matches, near misses, unknown places and designators). Runs
 *  the same two reads the sweep does; never touches the cache or a series. */
export async function diagnoseChatter(): Promise<ChatterExplain & { ownFields: number }> {
  const [own, ownPlaces] = await Promise.all([
    ownSourceItems().catch(() => [] as NewsItem[]),
    withTimeout(getOwnPlaces(), 4_000).then((p) => p ?? []),
  ]);
  return { ...explainChatter(own, Date.now(), { ownPlaces }), ownFields: ownPlaces.length };
}

async function sweep(): Promise<PostureMovesBody> {
  const feeds = BASE_NEWS_SOURCES.filter((s) => s.category === "defense" || s.category === "strategic" || s.category === "overview");
  const items: NewsItem[] = [];
  let rss = 0;
  const [results, g, own, ownPlaces] = await Promise.all([
    Promise.all(feeds.map((f) => withTimeout(fetchFeed(f.url, f.name, f.category), 8_000))),
    withTimeout(gdeltSearch(POSTURE_GDELT_QUERY, { timespan: "3d", maxrecords: 50, keep: 50, cacheKey: "posture-moves" }), 8_000),
    ownSourceItems().catch(() => [] as NewsItem[]),
    // The operator's tracked fields join the place list, so a post naming
    // their spoke places and is marked `mine` (lib/ownPlaces).
    withTimeout(getOwnPlaces(), 4_000).then((p) => p ?? []),
  ]);
  for (const r of results) {
    if (!r || !r.ok) continue;
    rss++;
    items.push(...r.items);
  }
  if (g) items.push(...g);

  const now = Date.now();
  // The posture grammar reads the own sources too (a defense reporter's
  // post is a report like any other; distinct handles are distinct
  // sources). The chatter grammar reads ONLY the own sources — the wires
  // do not write "6x KC-135 out of Mildenhall heading east".
  const moves = detectPostureMoves([...items, ...own], now);
  const setAside = setAsideItems([...items, ...own], now).slice(0, 8);
  const posts = readChatter(own, now, { ownPlaces });
  const chatter = clusterChatter(posts);
  const foreignChatter = clusterChatter(readChatter(own, now, { ownPlaces, sides: FOREIGN_SIDES }));
  const liftMoves = chatterToMoves(chatter);
  // Per own field: the chatter naming it, for the SITREP Ops row beside ADS-B.
  const fieldChatter: Record<string, FieldChatter> = {};
  for (const p of ownPlaces) {
    const f = chatterForIcao(posts, p.icao, now);
    if (f) fieldChatter[p.icao] = f;
  }

  // The series: distinct handles reporting lift TOWARD each command in the
  // trailing 72 h (peak). Nothing written for a command with no chatter —
  // absence of a post is not an observation. Fire-and-forget.
  const today = new Date(now).toISOString().slice(0, 10);
  for (const aor of Object.keys(AOR_LABELS) as Aor[]) {
    if (aor === "UNKNOWN") continue;
    const s = chatterSurge(posts, aor, now);
    if (s) recordSensorDay(sensorKey("chatter", aor), today, s.sources).catch(() => {});
  }

  const chatterLead = await chatterLeads(today);

  return {
    generatedAt: new Date(now).toISOString(),
    moves: mergePostureMoves(moves, liftMoves),
    setAside,
    chatter,
    foreignChatter,
    fieldChatter,
    ...(chatterLead ? { chatterLead } : {}),
    sources: { rss, rssTotal: feeds.length, gdelt: !!g, own: own.length, ownFields: ownPlaces.length },
  };
}

/** The `chatter:<AOR>` series against each command's observed ADS-B lift —
 *  the max day-peak mobility count across the command's I&W boards, the
 *  demand verifier's own proxy. Only commands with chatter on record get a
 *  read. Bounded; a failure leaves the field absent (never "no lead"). */
async function chatterLeads(today: string): Promise<Record<string, ChatterLead> | null> {
  const aors = (Object.keys(AOR_LABELS) as Aor[]).filter((a) => a !== "UNKNOWN");
  const work = (async () => {
    const [series, mobility, problems] = await Promise.all([
      getSensorSeriesMany(aors.map((a) => sensorKey("chatter", a)), 90),
      getMobilityHistory(90),
      activeWarningProblems(),
    ]);
    const aorOf = new Map(problems.map((p) => [p.def.id, p.geo.aor as string]));
    const lift = new Map<string, Map<string, number>>();
    for (const m of mobility) {
      const a = aorOf.get(m.problemId);
      if (!a) continue;
      const days = lift.get(a) ?? new Map<string, number>();
      days.set(m.day, Math.max(days.get(m.day) ?? 0, m.count));
      lift.set(a, days);
    }
    const out: Record<string, ChatterLead> = {};
    for (const a of aors) {
      const c = series[sensorKey("chatter", a)] ?? [];
      if (!c.length) continue;
      const l = Array.from(lift.get(a)?.entries() ?? []).map(([day, value]) => ({ day, value }));
      out[a] = chatterLeadRead(c, l, today);
    }
    return out;
  })();
  return Promise.race([work.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 6_000))]);
}
