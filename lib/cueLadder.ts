// Cue detectors — the ladder (PURE, client-safe, tested in tests/cueLadder.test.ts).
//
// lib/cueGrammar reads one post; this module decides how sure the board is:
//   lead          one specific post (aircraft + movement + place)
//   corroborated  a second INDEPENDENT author (copies folded; two aggregators
//                 alone are not two sources)
//   confirmed     a sensor agrees (ADS-B, a hub series — phase 2 passes them in)
//   routine       an announced rotation or exercise: shown, never counted
//   quiet         the pool answered and nothing fired
//   unknown       the pool did not answer — never quiet
// A post that names no place can never pass lead. A wave heading HOME is
// read and listed (`returning`) but never lights the precursor board.
//
// The state window is CUE_WINDOW_HOURS (72 h); the history window of the
// grammar (14 d) only feeds the count of older hits.

import type { NewsItem } from "./types";
import type { Aor } from "./aor";
import type { ActorSide } from "./postureMoves";
import { ORIGIN_CUE, escapeRx, type OwnPlace } from "./mobilityChatter";
import {
  readItemForCue, cuePlaces, authorTiers, CUE_TEMPLATES,
  type CueSpec, type CueHit, type CueTemplate, type AuthorTier,
} from "./cueGrammar";
import { legForGroup, applyRotations, type KnownRotation } from "./cueSensors";

export const CUE_WINDOW_HOURS = 72;
const HOUR = 3_600_000;
/** Two posts sharing this share of their words are one post told twice. */
export const COPY_SIMILARITY = 0.7;
/** A quote is a copy of the original it shares this much of its words with. */
export const QUOTE_SIMILARITY = 0.6;

export type CueState = "unknown" | "quiet" | "routine" | "lead" | "corroborated" | "confirmed";
export const CUE_STATE_RANK: Record<CueState, number> = { unknown: -1, quiet: 0, routine: 1, lead: 2, corroborated: 3, confirmed: 4 };
export const CUE_STATE_LABEL: Record<CueState, string> = { unknown: "No data", quiet: "Quiet", routine: "Routine", lead: "Lead", corroborated: "Corroborated", confirmed: "Confirmed" };
const lit = (s: CueState) => s === "lead" || s === "corroborated" || s === "confirmed";

/** A sensor's say on one group (phase 2): `agree` raises a corroborated or
 *  lead group to confirmed; a sensor that sees nothing never lowers one. */
export interface CueSensorLeg { key: string; agree: boolean; text: string }

// ── Tanker-bridge chains (data, editable later) ─────────────────────────

export interface ChainWaypoint { id: string; name: string; forms: string[] }
export interface CueChain { id: string; name: string; endName: string; endAor: Aor; waypoints: ChainWaypoint[] }

export const CUE_CHAINS: CueChain[] = [
  { id: "atlantic", name: "Atlantic chain", endName: "the Gulf", endAor: "CENTCOM", waypoints: [
    { id: "conus-east", name: "CONUS east", forms: ["Pease", "KPSM", "McGuire", "JB MDL", "KWRI", "Bangor", "KBGR", "Dover", "KDOV", "Seymour Johnson", "KGSB", "Langley", "KLFI", "East Coast"] },
    { id: "mid-atlantic", name: "Mid-Atlantic", forms: ["Lajes", "LPLA", "Azores", "Shannon", "EINN", "Prestwick", "EGPK", "Keflavik", "BIKF", "Gander", "CYQX", "Goose Bay", "CYYR"] },
    { id: "europe", name: "Europe", forms: ["Mildenhall", "EGUN", "Fairford", "EGVA", "Lakenheath", "EGUL", "Ramstein", "ETAR", "Spangdahlem", "ETAD", "Moron", "Morón", "LEMO", "Rota", "LERT", "Istres", "LFMI"] },
    { id: "med", name: "Mediterranean", forms: ["Souda", "LGSA", "Sigonella", "LICZ", "Aviano", "LIPA", "Akrotiri", "LCRA", "Incirlik", "LTAG"] },
    { id: "gulf", name: "Gulf", forms: ["Al Udeid", "OTBH", "Prince Sultan", "PSAB", "OEPS", "Al Dhafra", "OMAM", "Muwaffaq Salti", "Azraq", "OJMS", "Isa Air Base", "OBBS", "Ali Al Salem", "OKAS", "Al Asad", "ORAA"] },
  ] },
  { id: "pacific", name: "Pacific chain", endName: "the western Pacific", endAor: "INDOPACOM", waypoints: [
    { id: "conus-west", name: "CONUS west", forms: ["Travis", "KSUU", "Fairchild", "KSKA", "McChord", "JBLM", "KTCM", "March ARB", "KRIV", "Beale", "KBAB", "West Coast"] },
    { id: "hawaii", name: "Hawaii", forms: ["Hickam", "PHIK", "Honolulu", "PHNL", "Hawaii"] },
    { id: "central-pacific", name: "Guam / Wake", forms: ["Andersen", "PGUA", "Guam", "Wake Island", "PWAK", "Tinian", "PGWT", "Saipan"] },
    { id: "west-pacific", name: "Japan / Korea / Philippines", forms: ["Kadena", "RODN", "Yokota", "RJTY", "Misawa", "RJSM", "Iwakuni", "RJOI", "Osan", "RKSO", "Kunsan", "RKJK", "Clark Air Base", "RPLC", "Darwin", "YPDN", "Tindal", "YPTN"] },
  ] },
  { id: "indian-ocean", name: "Indian Ocean chain", endName: "Diego Garcia", endAor: "INDOPACOM", waypoints: [
    { id: "io-med", name: "Spain / Mediterranean", forms: ["Moron", "Morón", "LEMO", "Rota", "LERT", "Souda", "LGSA", "Sigonella", "LICZ", "Akrotiri", "LCRA"] },
    { id: "io-gulf", name: "Gulf / Horn of Africa", forms: ["Al Udeid", "OTBH", "Al Dhafra", "OMAM", "Djibouti", "Lemonnier", "HDAM"] },
    { id: "io-dg", name: "Diego Garcia", forms: ["Diego Garcia", "FJDG"] },
  ] },
  { id: "europe-east", name: "Europe chain", endName: "the eastern flank", endAor: "EUCOM", waypoints: [
    { id: "eu-west", name: "UK / Germany", forms: ["Mildenhall", "EGUN", "Fairford", "EGVA", "Lakenheath", "EGUL", "Ramstein", "ETAR", "Spangdahlem", "ETAD"] },
    { id: "eu-east", name: "Eastern flank", forms: ["Rzeszow", "Rzeszów", "EPRZ", "Powidz", "EPPW", "Kogalniceanu", "Kogălniceanu", "LRCK", "Siauliai", "Šiauliai", "EYSA", "Amari", "Ämari", "EEEI"] },
  ] },
];
/** Waypoint matching keeps ICAO forms case-sensitive (capitals) and names case-insensitive. */
function waypointHits(text: string, w: ChainWaypoint): { i: number; origin: boolean }[] {
  const out: { i: number; origin: boolean }[] = [];
  for (const f of w.forms) {
    const re = new RegExp(`\\b${escapeRx(f)}\\b`, /^[A-Z]{4}$/.test(f) ? "g" : "gi");
    for (const m of text.matchAll(re)) out.push({ i: m.index!, origin: ORIGIN_CUE.test(text.slice(Math.max(0, m.index! - 28), m.index!)) });
  }
  return out;
}

// ── Copies ──────────────────────────────────────────────────────────────

function words(s: string): Set<string> {
  return new Set(
    s.toLowerCase()
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/@\w+/g, " ")
      .replace(/^rt\b[: ]*/, " ")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .split(" ")
      .filter((w) => w.length >= 3),
  );
}
export function similarity(a: string, b: string): number {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Originals and the copies folded under each. A copy is a post whose own
 *  words match an EARLIER post's (≥ 0.7), a retweet, or a post that matched
 *  only through its QUOTE of a post already in the pool. A relay of a post
 *  the pool does not hold stays an original: it is the only evidence there is. */
export function foldCopies(hits: CueHit[]): { originals: CueHit[]; copies: Map<string, CueHit[]> } {
  const sorted = [...hits].sort((a, b) => Date.parse(a.pubDate) - Date.parse(b.pubDate));
  const originals: CueHit[] = [];
  const copies = new Map<string, CueHit[]>();
  const fold = (orig: CueHit, h: CueHit) => { const l = copies.get(orig.id) ?? []; l.push(h); copies.set(orig.id, l); };
  for (const h of sorted) {
    let target: CueHit | undefined;
    if (h.fromQuote) {
      const quote = h.text.slice(h.own.length);
      target = originals.find((o) => similarity(o.own, quote) >= QUOTE_SIMILARITY);
    }
    if (!target) target = originals.find((o) => o.author !== h.author ? similarity(o.own, h.own) >= COPY_SIMILARITY : false);
    if (!target && /^RT\b/i.test(h.own)) target = originals.find((o) => similarity(o.own, h.own) >= QUOTE_SIMILARITY);
    if (target) fold(target, h); else originals.push(h);
  }
  return { originals, copies };
}

// ── Groups ──────────────────────────────────────────────────────────────

export interface BridgeWaypointRead { id: string; name: string; firstMs: number; authors: string[] }
export interface BridgeRead {
  chainId: string;
  chainName: string;
  heading: string;
  direction: "toward" | "away";
  reached: BridgeWaypointRead[];
  /** Waypoint indexes touched, chain order. */
  touched: number;
}

export interface CueGroup {
  key: string;
  detectorId: string;
  template: CueTemplate;
  label: string;
  side: ActorSide;
  actor: string;
  aor: Aor;
  place: string | null;
  icao: string | null;
  mine: boolean;
  state: CueState;
  why: string;
  returning: boolean;
  routine: string | null;
  /** Originals, newest first (≤ 20). */
  hits: CueHit[];
  copies: number;
  authors: { author: string; tier: AuthorTier }[];
  firstMs: number;
  lastMs: number;
  assets: string[];
  count: number | null;
  bridge?: BridgeRead;
  sensor: CueSensorLeg | null;
}

export interface CueDetectorRead {
  id: string;
  template: CueTemplate;
  name: string;
  state: CueState;
  groups: CueGroup[];
  /** Hits (originals + copies) inside the state window. */
  hits72: number;
  /** Hits older than the state window, inside the 14-day history. */
  older: number;
  observed: boolean;
  /** Command → authors whose posts matched in the 14-day history (any
   *  state) — the coverage the Sources view reads (blind ≠ quiet). */
  coverage?: Partial<Record<Aor, string[]>>;
}

const SIDE_WORD: Record<ActorSide, string> = { us: "U.S.", ally: "Ally", adversary: "", other: "" };
const sideLabel = (side: ActorSide, actor: string) => (side === "adversary" || side === "other" ? actor : SIDE_WORD[side]);
const hoursSpan = (a: number, b: number) => { const h = Math.max(0, Math.round((b - a) / HOUR)); return h < 1 ? "under an hour" : h === 1 ? "1 h" : `${h} h`; };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

function tierOf(tiers: Record<string, { tier: AuthorTier }>, a: string): AuthorTier { return tiers[a]?.tier ?? "general"; }

/** Lead / corroborated / confirmed from the evidence a group holds. */
export function groupState(args: { originals: CueHit[]; tiers: Record<string, { tier: AuthorTier }>; placed: boolean; sensor: CueSensorLeg | null; evidence?: boolean }): CueState {
  const live = args.originals.filter((h) => !h.routine);
  if (!args.originals.length) return "quiet";
  if (!live.length) return "routine";
  if (args.evidence === false) return "quiet";
  const authors = [...new Set(live.map((h) => h.author))];
  const independent = authors.filter((a) => tierOf(args.tiers, a) !== "aggregator");
  if (!args.placed) return "lead";
  if (args.sensor?.agree) return "confirmed";
  if (authors.length >= 2 && independent.length >= 1) return "corroborated";
  return "lead";
}

function baseGroup(spec: CueSpec, key: string, originals: CueHit[], copies: Map<string, CueHit[]>, tiers: Record<string, { tier: AuthorTier }>): Omit<CueGroup, "label" | "state" | "why" | "sensor"> {
  const newest = [...originals].sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate));
  const lead = newest.find((h) => !h.routine) ?? newest[0];
  const times = originals.map((h) => Date.parse(h.pubDate));
  const authors = [...new Set(originals.map((h) => h.author))].map((author) => ({ author, tier: tierOf(tiers, author) }));
  const counts = originals.map((h) => h.count).filter((c): c is number => c != null);
  return {
    key, detectorId: spec.id, template: spec.template,
    side: lead.side, actor: lead.actor, aor: lead.aor, place: lead.place, icao: lead.icao, mine: originals.some((h) => h.mine),
    returning: originals.every((h) => h.direction === "away"),
    routine: originals.every((h) => h.routine) ? lead.routine : null,
    hits: newest.slice(0, 20),
    copies: originals.reduce((n, h) => n + (copies.get(h.id)?.length ?? 0), 0),
    authors, firstMs: Math.min(...times), lastMs: Math.max(...times),
    assets: [...new Set(originals.flatMap((h) => h.assets))],
    count: counts.length ? Math.max(...counts) : null,
  };
}

function whyFor(g: Omit<CueGroup, "why" | "sensor">, sensor: CueSensorLeg | null): string {
  const what = `${g.assets.filter((a) => !/^(?:tanker|bomber|airlifter|fighter jets)$/.test(a)).join("/") || g.assets.join("/")}${g.count ? ` ×${g.count}` : ""}`;
  const where = g.place ? `at ${g.place}` : g.aor !== "UNKNOWN" ? `toward ${g.aor}` : "with no place named";
  const folded = g.copies ? ` · ${plural(g.copies, "repost")} folded` : "";
  if (g.state === "routine") return `${what} ${where} — matched ${g.routine ?? "a routine rule"}; shown, not counted${folded}`;
  const n = g.authors.length;
  const span = n > 1 ? ` in ${hoursSpan(g.firstMs, g.lastMs)}` : "";
  const base = `${what} reported ${where} by ${plural(n, "author")}${span}${folded}`;
  if (g.state === "lead" && g.aor === "UNKNOWN") return `${base} — stays a lead until a place is named`;
  if (g.state === "lead" && n > 1) return `${base} — the authors are aggregators; one independent author is needed`;
  if (g.state === "lead") return `${base} — one author so far`;
  if (g.state === "confirmed" && sensor) return `${base} · ${sensor.text}`;
  return base;
}

/** Groups for the place / command detectors (bombers, fighters, airlift). */
function placeGroups(spec: CueSpec, originals: CueHit[], copies: Map<string, CueHit[]>, tiers: Record<string, { tier: AuthorTier }>, sensors: Record<string, CueSensorLeg>): CueGroup[] {
  const by = new Map<string, CueHit[]>();
  for (const h of originals) {
    const where = spec.groupBy === "place" && h.place ? `place:${h.place}` : `aor:${h.aor}`;
    const key = `${spec.id}|${h.side}|${h.side === "adversary" ? h.actor : ""}|${where}|${h.direction === "away" ? "away" : "to"}`;
    const l = by.get(key) ?? [];
    l.push(h);
    by.set(key, l);
  }
  const out: CueGroup[] = [];
  for (const [key, hs] of by) {
    const b = baseGroup(spec, key, hs, copies, tiers);
    const sensor = sensors[key] ?? legForGroup(sensors, { template: spec.template, side: b.side, aor: b.aor, icao: b.icao });
    const state = groupState({ originals: hs, tiers, placed: b.aor !== "UNKNOWN", sensor });
    const assets = b.assets.filter((a) => !/^(?:tanker|bomber|airlifter|fighter jets)$/.test(a)).join(" / ") || b.assets.join(" / ");
    const label = `${sideLabel(b.side, b.actor)} · ${assets}${b.returning ? " · returning" : ""} ${b.place ? `→ ${b.place}` : b.aor !== "UNKNOWN" ? `→ ${b.aor}` : "· unplaced"}`.replace(/^ · /, "").trim();
    const g = { ...b, label, state };
    out.push({ ...g, why: whyFor(g, sensor), sensor });
  }
  return out;
}

const BRIDGE_TALK_KEY = "talk";

/** Tanker-bridge groups: one per chain with sightings, plus one per command
 *  for bridge talk ("air bridge", "tanker drag", "Coronet") that names no
 *  waypoint. A bridge needs tankers at ≥ 2 waypoints of the same chain
 *  inside the window; one waypoint is a sighting, not a bridge. */
function bridgeGroups(spec: CueSpec, originals: CueHit[], copies: Map<string, CueHit[]>, tiers: Record<string, { tier: AuthorTier }>, sensors: Record<string, CueSensorLeg>, chains: CueChain[]): CueGroup[] {
  const out: CueGroup[] = [];
  const live = originals.filter((h) => !h.routine);
  const placedOnChain = new Set<string>();
  for (const c of chains) {
    const sightings: { w: number; t: number; author: string; hit: CueHit; origin: boolean }[] = [];
    let votes = 0;
    for (const h of live) {
      const t = Date.parse(h.pubDate);
      const per: { w: number; i: number; origin: boolean }[] = [];
      c.waypoints.forEach((wp, w) => { for (const m of waypointHits(h.text, wp)) per.push({ w, i: m.i, origin: m.origin }); });
      if (!per.length) continue;
      placedOnChain.add(h.id);
      for (const p of per) sightings.push({ w: p.w, t, author: h.author, hit: h, origin: p.origin });
      const o = per.find((p) => p.origin);
      const d = per.find((p) => !p.origin && (!o || p.w !== o.w));
      if (o && d) votes += Math.sign(d.w - o.w);
      if (h.direction === "away") votes -= 1;
    }
    if (!sightings.length) continue;
    const touched = [...new Set(sightings.map((s) => s.w))].sort((a, b) => a - b);
    const first = new Map<number, number>();
    for (const s of sightings) first.set(s.w, Math.min(first.get(s.w) ?? Infinity, s.t));
    if (!votes && touched.length >= 2) votes = (first.get(touched[touched.length - 1])! >= first.get(touched[0])!) ? 1 : -1;
    const direction: "toward" | "away" = votes < 0 ? "away" : "toward";
    const hs = [...new Map(sightings.map((s) => [s.hit.id, s.hit])).values()];
    const talk = hs.some((h) => h.bridgeTalk);
    const key = `${spec.id}|chain:${c.id}`;
    const sensor = sensors[`bridge:${c.id}`] ?? sensors[key] ?? null;
    const b = baseGroup(spec, key, hs, copies, tiers);
    const evidence = touched.length >= 2 || talk;
    // Corroboration needs the chain itself confirmed by two authors.
    let state = groupState({ originals: hs, tiers, placed: true, sensor, evidence });
    if (state === "corroborated" && touched.length < 2) state = "lead";
    const reached: BridgeWaypointRead[] = touched.map((w) => ({
      id: c.waypoints[w].id, name: c.waypoints[w].name, firstMs: first.get(w)!,
      authors: [...new Set(sightings.filter((s) => s.w === w).map((s) => s.author))],
    }));
    const returning = direction === "away";
    const label = `${c.name} ${returning ? "· returning" : `→ ${c.endName}`}`;
    const route = reached.map((r) => r.name).join(" → ");
    const folded = b.copies ? ` · ${plural(b.copies, "repost")} folded` : "";
    const why = !evidence
      ? `Tankers reported at ${reached[0].name} only — one waypoint is not a bridge${folded}`
      : `Tankers reported at ${plural(touched.length, "waypoint")} (${route}) in ${hoursSpan(b.firstMs, b.lastMs)}, ${returning ? "heading home" : `moving toward ${c.endName}`} · ${plural(b.authors.length, "author")}${b.count ? ` · up to ${b.count} stated` : ""}${folded}${state === "lead" && b.authors.length === 1 ? " — one author so far" : ""}${state === "confirmed" && sensor ? ` · ${sensor.text}` : ""}`;
    out.push({ ...b, aor: c.endAor, place: null, icao: null, returning, label, state, why, sensor,
      bridge: { chainId: c.id, chainName: c.name, heading: c.endName, direction, reached, touched: touched.length } });
  }
  // Bridge talk that names no waypoint: a lead per command, never more.
  const talk = live.filter((h) => h.bridgeTalk && !placedOnChain.has(h.id));
  const byAor = new Map<Aor, CueHit[]>();
  for (const h of talk) byAor.set(h.aor, [...(byAor.get(h.aor) ?? []), h]);
  for (const [aor, hs] of byAor) {
    const key = `${spec.id}|${BRIDGE_TALK_KEY}:${aor}`;
    const b = baseGroup(spec, key, hs, copies, tiers);
    const g = { ...b, aor, label: `Bridge talk ${aor !== "UNKNOWN" ? `→ ${aor}` : "· unplaced"}`, state: "lead" as CueState };
    out.push({ ...g, why: `“air bridge / tanker drag / Coronet” said by ${plural(b.authors.length, "author")} with no waypoint named — a lead until tankers are placed on a chain`, sensor: null });
  }
  return out;
}

// ── The whole read ──────────────────────────────────────────────────────

export interface CueReadOpts {
  nowMs?: number;
  ownPlaces?: OwnPlace[];
  /** The own-source pool answered; false → every detector reads UNKNOWN. */
  observed?: boolean;
  sensors?: Record<string, CueSensorLeg>;
  tiers?: Record<string, { tier: AuthorTier; posts: number; specific: number }>;
  chains?: CueChain[];
  /** Known rotations (yours + official releases): matching posts read routine. */
  rotations?: KnownRotation[];
  /** Item ids the crew marked ✕ for this detector: not counted. */
  rejected?: Set<string>;
}

export function readCueDetector(items: NewsItem[], spec: CueSpec, opts: CueReadOpts = {}): CueDetectorRead {
  const now = opts.nowMs ?? Date.now();
  const observed = opts.observed !== false;
  const base = { id: spec.id, template: spec.template, name: spec.name, observed };
  if (!observed) return { ...base, state: "unknown", groups: [], hits72: 0, older: 0, coverage: {} };
  const places = cuePlaces(opts.ownPlaces);
  const tiers = opts.tiers ?? authorTiers(items);
  const read = items.map((it) => readItemForCue(it, spec, now, places).hit).filter((h): h is CueHit => !!h);
  const kept = opts.rejected?.size ? read.filter((h) => !opts.rejected!.has(h.itemId)) : read;
  const all = opts.rotations?.length ? applyRotations(kept, opts.rotations, now) : kept;
  const inWindow = all.filter((h) => now - Date.parse(h.pubDate) <= CUE_WINDOW_HOURS * HOUR);
  const { originals, copies } = foldCopies(inWindow);
  const groups = spec.groupBy === "chain"
    ? bridgeGroups(spec, originals, copies, tiers, opts.sensors ?? {}, opts.chains ?? CUE_CHAINS)
    : placeGroups(spec, originals, copies, tiers, opts.sensors ?? {});
  groups.sort((a, b) => (CUE_STATE_RANK[b.state] - CUE_STATE_RANK[a.state]) || (Number(a.returning) - Number(b.returning)) || (b.lastMs - a.lastMs));
  const counting = groups.filter((g) => !g.returning && g.state !== "routine");
  const best = counting.reduce<CueState>((s, g) => (CUE_STATE_RANK[g.state] > CUE_STATE_RANK[s] ? g.state : s), "quiet");
  const state: CueState = best !== "quiet" ? best : groups.some((g) => g.state === "routine") ? "routine" : "quiet";
  const coverage: Partial<Record<Aor, string[]>> = {};
  for (const h of all) { const l = (coverage[h.aor] ||= []); if (!l.includes(h.author)) l.push(h.author); }
  return { ...base, state, groups, hits72: inWindow.length, older: all.length - inWindow.length, coverage };
}

export const CUE_BOARD_AORS: readonly Aor[] = ["CENTCOM", "EUCOM", "INDOPACOM", "AFRICOM", "NORTHCOM", "SOUTHCOM"];

export interface PrecursorRow {
  aor: Aor;
  cells: Record<CueTemplate, CueState>;
  /** Distinct cue KINDS at lead or above — breadth, not loudness. */
  kinds: number;
}

/** One row per command, one cell per template: the best state among the
 *  groups placed there that are neither returning nor routine (a routine
 *  group shows as routine only when nothing else is there). */
export function precursorBoard(reads: CueDetectorRead[]): PrecursorRow[] {
  const observed = reads.length > 0 && reads.every((r) => r.observed);
  return CUE_BOARD_AORS.map((aor) => {
    const cells = Object.fromEntries(CUE_TEMPLATES.map((t) => [t, (observed ? "quiet" : "unknown") as CueState])) as Record<CueTemplate, CueState>;
    for (const r of reads) {
      if (!r.observed) { cells[r.template] = "unknown"; continue; }
      for (const g of r.groups) {
        if (g.aor !== aor || g.returning) continue;
        const s = g.state;
        if (CUE_STATE_RANK[s] > CUE_STATE_RANK[cells[r.template]]) cells[r.template] = s;
      }
    }
    const kinds = CUE_TEMPLATES.filter((t) => lit(cells[t])).length;
    return { aor, cells, kinds };
  }).sort((a, b) => b.kinds - a.kinds || CUE_BOARD_AORS.indexOf(a.aor) - CUE_BOARD_AORS.indexOf(b.aor));
}

/** Plain lines for a model prompt / a diag (one per lit group, worst first). */
export function cueLines(reads: CueDetectorRead[], max = 8): string[] {
  const groups = reads.flatMap((r) => r.groups.filter((g) => lit(g.state) && !g.returning).map((g) => ({ r, g })));
  groups.sort((a, b) => CUE_STATE_RANK[b.g.state] - CUE_STATE_RANK[a.g.state] || b.g.lastMs - a.g.lastMs);
  return groups.slice(0, max).map(({ r, g }) => `[${CUE_STATE_LABEL[g.state].toUpperCase()}] ${r.name} · ${g.label} — ${g.why}`);
}
