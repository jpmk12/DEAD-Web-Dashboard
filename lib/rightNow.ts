// Right Now — the Glance status section rebuilt as five plain questions
// (Glance redesign phase 2, docs/mockups/glance-v2.html, approved 2026-12-21:
// "I see lots of colors, but the wording doesn't cue me what I am looking at").
//
// PURE, client-safe. Every block answers its question in words and carries a
// WORD badge, so colour backs up the meaning instead of carrying it alone:
//
//   LOOK NOW  new or worse since your last look, reaching the block's "high"
//             level, AND inside your declared AO (your fields, your boards,
//             your watched places, an access item naming your hub / spokes /
//             TDY). The rule that keeps the red badge rare.
//   WATCH     elevated but below "high", or high but outside your AO
//             (Belarus ordered departure when Belarus is not watched).
//   KNOWN     high, and already high at your last look — still bad, nothing
//             new. The age goes in the why line.
//   CLEAR     every source answered and nothing is elevated ("absence of
//             signal, not evidence of calm").
//   NO DATA   the block's sources did not answer, or what is worst is
//             UNKNOWN. Never read as clear.
//
// What "since your last look" means: the OE look (`/api/oe-delta`, levels
// seen at the last visit — posture, SITREP LEDs, I&W) for the three blocks it
// covers, and a per-browser remembered set for the two it does not (access
// items, the spectrum lead) rolled with the same one-hour session gap.

import { SESSION_GAP_MS } from "./oeDelta";

export type Badge = "look" | "watch" | "known" | "clear" | "nodata" | "loading";
export type Tone = "high" | "elevated" | "unknown" | "green";

export const BADGE_WORD: Record<Badge, string> = {
  look: "LOOK NOW", watch: "WATCH", known: "KNOWN", clear: "CLEAR", nodata: "NO DATA", loading: "READING",
};
export const BADGE_MEANS: Record<Exclude<Badge, "loading">, string> = {
  look: "new or worse since you looked",
  watch: "elevated, or new outside your AO",
  known: "still bad, nothing new",
  clear: "nothing elevated",
  nodata: "a source is not answering",
};
const BADGE_RANK: Record<Badge, number> = { look: 5, watch: 4, known: 3, nodata: 2, loading: 1, clear: 0 };

export type RnDoor =
  | { kind: "board"; id: string }
  | { kind: "field"; icao: string }
  | { kind: "country"; country: string }
  | { kind: "access" }
  | { kind: "weather" }
  | { kind: "osint" };

export interface RnBlock {
  key: "boards" | "fields" | "access" | "spectrum" | "places";
  label: string;
  question: string;
  badge: Badge;
  headline: string;
  why: string;
  /** Runners-up, already worded ("OJAQ ▲ amber · ETAD amber"). */
  also: string[];
  door: RnDoor | null;
  doorLabel: string;
}

export interface RnTransition {
  kind: "posture" | "sitrep" | "iw";
  id: string;
  label: string;
  axis?: string;
  from: string | null;
  to: string;
  direction: "worse" | "better" | "new" | "dark";
  reason: string;
}
export interface RnGap { surface: string; id: string; label: string; worsenedDay: string; daysSinceOpen: number | null }
export interface RnDelta {
  sinceMs: number | null;
  firstLook: boolean;
  worse: RnTransition[];
  better: RnTransition[];
  fresh: RnTransition[];
  dark?: RnTransition[];
  attention?: RnGap[];
}
export interface RnBoard {
  problemId: string;
  label: string;
  level: string;          // calm | watch | warning | alert
  trajectory: string;
  learning?: boolean;
  drivers?: { description: string; state?: string }[];
}
export interface RnField { icao: string; label: string; status: Record<string, string>; driver: string; worse: string[] }
export interface RnPlace {
  id: string;
  kind: "country" | "base";
  label: string;
  country: string;
  composite: string;      // green | unknown | amber | red
  previousComposite?: string;
  chronicity?: { streak: number; label: string | null } | null;
  topDriver: string;
}
export interface RnAccess { id: string; title: string; sub: string; tone: "red" | "amber"; cat: string; mine: boolean; country?: string }
export interface RnSpectrum {
  led: string;            // g | a | r | u
  headline: string;
  why: string;
  problemId?: string;
  boardLabel?: string;
  others: string[];
  pending?: boolean;
  spaceWeather?: boolean;
}

export interface RnInputs {
  nowMs: number;
  delta: RnDelta | null;
  boards: RnBoard[] | null;
  fields: RnField[] | null;
  places: RnPlace[] | null;
  access: RnAccess[] | null;
  spectrum: RnSpectrum | null;
  /** What the access and spectrum blocks showed at the last look (this
   *  browser); null = no look recorded, so nothing claims to be new. */
  seen: SeenBaseline | null;
  /** Corroborated / confirmed early cues (lib/cueWiring), worded, worst
   *  first — named on the boards block; a lead never reaches Glance. */
  cues?: string[] | null;
}

export interface RnResult {
  blocks: RnBlock[];
  counts: Record<Badge, number>;
  summary: string;
  /** Improvements since the last look, worded. */
  better: string[];
  /** Series whose source stopped answering since the last look. */
  dark: string[];
  sinceLabel: string | null;
}

// ── the one badge rule ───────────────────────────────────────────────────
/** The badge for a block's WORST item. */
export function badgeFor(tone: Tone | null, changedUp: boolean, inAO: boolean): Badge {
  if (tone === null) return "loading";
  if (tone === "green") return "clear";
  if (tone === "unknown") return "nodata";
  if (tone === "elevated") return "watch";
  if (!inAO) return "watch";
  return changedUp ? "look" : "known";
}

const ago = (ms: number): string => {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} d`;
};
const since = (d: RnDelta | null, nowMs: number): string =>
  !d ? "since your last look" : d.firstLook || !d.sinceMs ? "since yesterday" : `since you last looked (${ago(nowMs - d.sinceMs)} ago)`;
const ups = (d: RnDelta | null) => (d ? [...d.worse, ...d.fresh] : []);

// ── 1. warning boards ────────────────────────────────────────────────────
const IW_RANK: Record<string, number> = { calm: 0, watch: 1, warning: 2, alert: 3 };
function boardTone(level: string): Tone {
  return (IW_RANK[level] ?? 0) >= 2 ? "high" : level === "watch" ? "elevated" : "green";
}
function boardsBlock(i: RnInputs): RnBlock {
  const base = { key: "boards" as const, label: "Warning boards", question: "Is a crisis building?" };
  if (i.boards === null) return { ...base, badge: "loading", headline: "Reading your boards…", why: "", also: [], door: null, doorLabel: "" };
  if (i.boards.length === 0) return { ...base, badge: "nodata", headline: "No warning boards", why: "Declare an area of interest in the Mission Profile to get a board.", also: [], door: { kind: "osint" }, doorLabel: "Open OSINT →" };
  const sorted = i.boards.slice().sort((a, b) => (IW_RANK[b.level] ?? 0) - (IW_RANK[a.level] ?? 0) || a.label.localeCompare(b.label));
  const top = sorted[0];
  const upIds = new Set(ups(i.delta).filter((t) => t.kind === "iw").map((t) => t.id));
  const fromOf = (id: string) => ups(i.delta).find((t) => t.kind === "iw" && t.id === id)?.from ?? null;
  const tone = boardTone(top.level);
  const changed = upIds.has(top.problemId);
  const badge = badgeFor(tone, changed, true);
  const driver = top.drivers?.find((d) => d.state && d.state !== "dormant")?.description ?? top.drivers?.[0]?.description;
  const headline = top.level === "calm" ? "All boards calm" : `${top.label} is at ${top.level.toUpperCase()}`;
  const traj = top.trajectory === "deteriorating" ? "still getting worse" : top.trajectory === "improving" ? "easing" : "holding";
  const why = top.level === "calm"
    ? `${i.boards.length} board${i.boards.length === 1 ? "" : "s"} calm — absence of signal, not evidence of calm.`
    : `${changed ? `Up from ${fromOf(top.problemId) ?? "below"} ${since(i.delta, i.nowMs)}` : `At ${top.level} at your last look too`}, ${traj}.${driver ? ` Driver: ${driver}.` : ""}${top.learning ? " Board still learning its normal." : ""}`;
  const also: string[] = [];
  const rest = sorted.slice(1);
  for (const b of rest.filter((b) => b.level !== "calm").slice(0, 2)) also.push(`${b.label} ${upIds.has(b.problemId) ? "▲ " : ""}${b.level}`);
  const calm = rest.filter((b) => b.level === "calm").length;
  if (calm) also.push(`${calm} calm`);
  if (i.cues?.length) also.unshift(`Early cue: ${i.cues[0]}${i.cues.length > 1 ? ` (+${i.cues.length - 1})` : ""}`);
  return { ...base, badge, headline, why, also, door: { kind: "board", id: top.problemId }, doorLabel: top.level === "calm" ? "Open the boards →" : `Open the ${top.label} board →` };
}

// ── 2. my airfields ──────────────────────────────────────────────────────
const LED_RANK: Record<string, number> = { g: 0, u: 1, a: 2, r: 3 };
const AXIS_WORD: Record<string, string> = { wx: "weather", ops: "operations", threat: "threat", infra: "infrastructure", spectrum: "spectrum" };
const LED_WORD: Record<string, string> = { r: "RED", a: "amber", u: "UNKNOWN", g: "green" };
function fieldWorst(f: RnField): { led: string; axes: string[] } {
  const vals = Object.entries(f.status);
  const led = vals.reduce((w, [, v]) => ((LED_RANK[v] ?? 1) > (LED_RANK[w] ?? 1) ? v : w), "g");
  // All UNKNOWN reads unknown, never green.
  const allU = vals.length > 0 && vals.every(([, v]) => v === "u");
  const worst = allU ? "u" : led;
  return { led: worst, axes: vals.filter(([, v]) => v === worst).map(([k]) => k) };
}
function fieldsBlock(i: RnInputs): RnBlock {
  const base = { key: "fields" as const, label: "My airfields", question: "Can my fields operate?" };
  if (i.fields === null) return { ...base, badge: "loading", headline: "Reading your fields…", why: "", also: [], door: null, doorLabel: "" };
  if (i.fields.length === 0) return { ...base, badge: "nodata", headline: "No SITREP fields", why: "Mark a hub, a spoke or a ★ field to get its SITREP.", also: [], door: { kind: "osint" }, doorLabel: "Open OSINT →" };
  const upSitrep = ups(i.delta).filter((t) => t.kind === "sitrep");
  const changedAt = (icao: string, axes: string[]) =>
    upSitrep.some((t) => t.id.split(":")[0] === icao && (!t.axis || axes.includes(t.axis)));
  const ranked = i.fields.map((f) => ({ f, ...fieldWorst(f) }))
    .sort((a, b) => (LED_RANK[b.led] ?? 1) - (LED_RANK[a.led] ?? 1) || b.f.worse.length - a.f.worse.length || a.f.icao.localeCompare(b.f.icao));
  const top = ranked[0];
  const tone: Tone = top.led === "r" ? "high" : top.led === "a" ? "elevated" : top.led === "u" ? "unknown" : "green";
  const changed = changedAt(top.f.icao, top.axes) || (!i.delta && top.f.worse.some((a) => top.axes.includes(a)));
  const badge = badgeFor(tone, changed, true);
  const axisWords = top.axes.map((a) => AXIS_WORD[a] ?? a).join(" and ");
  const headline = top.led === "g" ? `All ${i.fields.length} fields green` : top.led === "u" ? `${top.f.icao}: ${axisWords} feed${top.axes.length === 1 ? "" : "s"} silent` : `${top.f.icao}: ${axisWords} ${LED_WORD[top.led]}`;
  const why = top.led === "g"
    ? "Every light answered green — absence of signal, not evidence of calm."
    : top.led === "u"
      ? "Not answering — UNKNOWN, not clear."
      : `${changed ? `Went ${LED_WORD[top.led]} ${since(i.delta, i.nowMs)}.` : `${LED_WORD[top.led]} at your last look too.`}${top.f.driver ? ` ${cap(top.f.driver)}.` : ""}`;
  const also = ranked.slice(1).filter((r) => r.led !== "g").slice(0, 3).map((r) => {
    const up = changedAt(r.f.icao, r.axes) ? "▲ " : "";
    return r.led === "u" ? `${r.f.icao} ${r.axes.length} feed${r.axes.length === 1 ? "" : "s"} dark` : `${r.f.icao} ${up}${LED_WORD[r.led]}${r.f.driver ? ` (${r.f.driver})` : ""}`;
  });
  const green = ranked.slice(1).filter((r) => r.led === "g").length;
  if (green && top.led !== "g") also.push(`${green} green`);
  return { ...base, badge, headline, why, also, door: { kind: "field", icao: top.f.icao }, doorLabel: `Open the ${top.f.icao} SITREP →` };
}

// ── 3. access & crises ───────────────────────────────────────────────────
const CAT_NOUN: Record<string, [string, string]> = {
  neo: ["departure / NEO", "departures / NEO"], disaster: ["disaster", "disasters"], weather: ["weather hazard", "weather hazards"],
  conflict: ["conflict near a field", "conflict near fields"], gps: ["GPS alert", "GPS alerts"], airspace: ["airspace limit", "airspace limits"],
};
function accessBlock(i: RnInputs): RnBlock {
  const base = { key: "access" as const, label: "Access & crises", question: "Could access close?" };
  if (i.access === null) return { ...base, badge: "loading", headline: "Reading access threats…", why: "", also: [], door: null, doorLabel: "" };
  if (i.access.length === 0) return { ...base, badge: "clear", headline: "Nothing closing access", why: "No evacuation, disaster, weather or airspace item touches your reach — absence of signal, not evidence of calm.", also: [], door: { kind: "weather" }, doorLabel: "Open Weather →" };
  const seen = i.seen ? new Set(i.seen.access) : null;
  const isNew = (a: RnAccess) => !!seen && !seen.has(a.id);
  const score = (a: RnAccess) => (a.tone === "red" ? 4 : 2) + (a.mine ? 2 : 0) + (isNew(a) ? 1 : 0);
  const sorted = i.access.slice().sort((a, b) => score(b) - score(a) || a.title.localeCompare(b.title));
  const top = sorted[0];
  const tone: Tone = top.tone === "red" ? "high" : "elevated";
  const badge = badgeFor(tone, isNew(top), top.mine);
  const why = `${isNew(top) ? "New since your last look" : seen ? "Already there at your last look" : "On the list now"}${top.mine ? ", and it touches your hub, spokes or TDY." : top.tone === "red" ? ", outside your AO." : "."} ${top.sub}`.trim();
  const counts = new Map<string, number>();
  for (const a of sorted.slice(1)) counts.set(a.cat, (counts.get(a.cat) ?? 0) + 1);
  const also = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, n]) => `${n} ${(CAT_NOUN[c] ?? [c, c])[n === 1 ? 0 : 1]}`);
  const newer = seen ? sorted.slice(1).filter(isNew).length : 0;
  if (newer) also.unshift(`${newer} more new`);
  return { ...base, badge, headline: `${top.title}: ${shortSub(top.sub)}`, why, also, door: { kind: "access" }, doorLabel: `All ${i.access.length} access item${i.access.length === 1 ? "" : "s"} →` };
}
function shortSub(sub: string): string {
  const s = sub.split(/\s+[—·]\s+/)[0].trim();
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
}

// ── 4. GPS · cyber · space ───────────────────────────────────────────────
export function spectrumSig(s: RnSpectrum | null): string | null {
  return s ? `${s.led}|${s.headline}` : null;
}
function spectrumBlock(i: RnInputs): RnBlock {
  const base = { key: "spectrum" as const, label: "GPS · cyber · space", question: "Is the signal environment degraded?" };
  const s = i.spectrum;
  if (!s || (s.pending && s.led === "u")) return { ...base, badge: "loading", headline: "Reading PNT, cyber and space weather…", why: "", also: [], door: null, doorLabel: "" };
  const tone: Tone = s.led === "r" ? "high" : s.led === "a" ? "elevated" : s.led === "u" ? "unknown" : "green";
  const changed = !!i.seen && i.seen.spectrum !== spectrumSig(s);
  const badge = badgeFor(tone, changed, true);
  const why = tone === "green" ? "All four sources answered. Absence of signal, not evidence of calm." : tone === "unknown" ? `${s.why || "Sources not answering"} — UNKNOWN, not clear.` : `${tone === "high" ? (changed ? "New since your last look. " : i.seen ? "Unchanged since your last look. " : "") : ""}${s.why}`;
  const door: RnDoor = s.problemId ? { kind: "board", id: s.problemId } : s.spaceWeather ? { kind: "weather" } : { kind: "osint" };
  return { ...base, badge, headline: s.headline, why: why.trim(), also: s.others.slice(0, 3), door, doorLabel: s.problemId ? `Open ${s.boardLabel ?? "the board"} →` : s.spaceWeather ? "Open space weather →" : "Open OSINT →" };
}

// ── 5. watched places ────────────────────────────────────────────────────
export function placeKey(p: Pick<RnPlace, "kind" | "country" | "label">): string {
  return p.kind === "country" ? `c:${p.country.toLowerCase().trim()}` : `b:${p.label.toLowerCase().trim()}`;
}
const SEV_RANK: Record<string, number> = { green: 0, unknown: 1, amber: 2, red: 3 };
function placesBlock(i: RnInputs): RnBlock {
  const base = { key: "places" as const, label: "Watched places", question: "Is anywhere I watch dangerous?" };
  if (i.places === null) return { ...base, badge: "loading", headline: "Reading your watch…", why: "", also: [], door: null, doorLabel: "" };
  if (i.places.length === 0) return { ...base, badge: "nodata", headline: "Nothing watched", why: "Track a country or a base to see its posture here.", also: [], door: { kind: "osint" }, doorLabel: "Open OSINT →" };
  const upPosture = new Set(ups(i.delta).filter((t) => t.kind === "posture" && t.to === "red").map((t) => t.id));
  const wentRed = (p: RnPlace) => p.composite === "red" && (upPosture.has(placeKey(p)) || (!i.delta && !!p.previousComposite && (SEV_RANK[p.previousComposite] ?? 0) < 3));
  const reds = i.places.filter((p) => p.composite === "red");
  const amber = i.places.filter((p) => p.composite === "amber").length;
  const unknown = i.places.filter((p) => p.composite === "unknown").length;
  const gaps = (i.delta?.attention ?? []).filter((g) => g.surface === "country");
  const gapLine = gaps.length ? `⚑ You haven't opened ${gaps[0].label} since it went ${gaps[0].worsenedDay ? `up (${gaps[0].worsenedDay.slice(5)})` : "up"}` : null;
  const also: string[] = [];
  if (gapLine) also.push(gapLine);
  also.push([amber ? `${amber} amber` : "", unknown ? `${unknown} UNKNOWN` : "", `${i.places.length} watched`].filter(Boolean).join(" · "));
  const doorPlace = (p: RnPlace | undefined): RnDoor | null => (p ? { kind: "country", country: p.country || p.label } : null);
  if (reds.length) {
    const fresh = reds.filter(wentRed);
    const badge = badgeFor("high", fresh.length > 0, true);
    if (fresh.length) {
      const f = fresh[0];
      return { ...base, badge, headline: fresh.length === 1 ? `${f.label} went RED` : `${fresh.length} places went RED`,
        why: `${fresh.map((x) => x.label).join(", ")} went red ${since(i.delta, i.nowMs)}. ${f.topDriver}`.trim(),
        also: [reds.length > fresh.length ? `${reds.length - fresh.length} other red, standing` : "", ...also].filter(Boolean), door: doorPlace(f), doorLabel: `Open ${f.label} →` };
    }
    const streaks = reds.map((r) => r.chronicity?.streak ?? 0).filter((n) => n > 0);
    const age = streaks.length ? (Math.min(...streaks) === Math.max(...streaks) ? `${streaks[0]} days` : `${Math.min(...streaks)}–${Math.max(...streaks)} days`) : null;
    const names = reds.slice(0, 3).map((r) => r.label).join(", ") + (reds.length > 3 ? ` +${reds.length - 3}` : "");
    const target = gaps.length ? reds.find((r) => r.label.toLowerCase() === gaps[0].label.toLowerCase() || r.country.toLowerCase() === gaps[0].label.toLowerCase()) ?? reds[0] : reds[0];
    return { ...base, badge, headline: `${reds.length} place${reds.length === 1 ? "" : "s"} red, none new`,
      why: `${names} ${age ? `have been red ${age}` : "were red at your last look too"}. Unchanged since you last looked.`,
      also, door: doorPlace(target), doorLabel: `Open ${target.label} →` };
  }
  if (amber) {
    const a = i.places.filter((p) => p.composite === "amber").sort((x, y) => x.label.localeCompare(y.label))[0];
    return { ...base, badge: "watch", headline: `${amber} place${amber === 1 ? "" : "s"} amber, none red`, why: `${a.label}: ${a.topDriver}`, also, door: doorPlace(a), doorLabel: `Open ${a.label} →` };
  }
  if (unknown === i.places.length) return { ...base, badge: "nodata", headline: "Posture UNKNOWN everywhere", why: "No posture source answered — UNKNOWN, not clear.", also: [], door: { kind: "osint" }, doorLabel: "Open OSINT →" };
  return { ...base, badge: unknown ? "nodata" : "clear", headline: unknown ? `${unknown} place${unknown === 1 ? "" : "s"} UNKNOWN, the rest green` : "Every watched place green",
    why: unknown ? "Sources not answering for some places — UNKNOWN, not clear." : "Absence of signal, not evidence of calm.", also, door: { kind: "osint" }, doorLabel: "Open OSINT →" };
}

// ── assembly ─────────────────────────────────────────────────────────────
export function buildRightNow(i: RnInputs): RnResult {
  const made = [boardsBlock(i), fieldsBlock(i), accessBlock(i), spectrumBlock(i), placesBlock(i)];
  // Stable order within a look: LOOK NOW first, then by the fixed order above.
  const order = made.map((b, n) => ({ b, n }));
  order.sort((x, y) => BADGE_RANK[y.b.badge] - BADGE_RANK[x.b.badge] || x.n - y.n);
  const blocks = order.map((o) => o.b);
  const counts: Record<Badge, number> = { look: 0, watch: 0, known: 0, clear: 0, nodata: 0, loading: 0 };
  for (const b of blocks) counts[b.badge]++;
  return {
    blocks, counts, summary: summaryLine(counts),
    better: (i.delta?.better ?? []).slice(0, 4).map((t) => `${t.label}${t.axis ? ` ${AXIS_WORD[t.axis] ?? t.axis}` : ""} → ${levelWord(t.to)}`),
    dark: (i.delta?.dark ?? []).slice(0, 6).map((t) => `${t.label}${t.axis ? ` ${AXIS_WORD[t.axis] ?? t.axis}` : ""}`),
    sinceLabel: i.delta && !i.delta.firstLook && i.delta.sinceMs ? `your last look ${ago(i.nowMs - i.delta.sinceMs)} ago` : i.delta?.firstLook ? "first look — compared with yesterday" : null,
  };
}
function levelWord(l: string): string { return LED_WORD[l] ?? l; }
function cap(s: string): string { return s ? s[0].toUpperCase() + s.slice(1) : s; }

export function summaryLine(c: Record<Badge, number>): string {
  const parts: string[] = [];
  if (c.look) parts.push(`${c.look} need${c.look === 1 ? "s" : ""} a look now`);
  if (c.watch) parts.push(`${c.watch} to watch`);
  if (c.known) parts.push(`${c.known} known and unchanged`);
  if (c.nodata) parts.push(`${c.nodata} with no data`);
  if (c.loading) parts.push(`${c.loading} still reading`);
  if (parts.length === 0) return "Nothing needs a look — all five answered clear";
  return parts.join(" · ");
}

// ── per-browser "seen at the last look" for access + spectrum ────────────
export interface SeenSnapshot { access: string[]; spectrum: string | null }
export interface SeenBaseline extends SeenSnapshot { at: number }
export interface SeenState { lastAt: number; last: SeenSnapshot; baseline: SeenBaseline | null }

/** Same rule as the OE look (lib/oeDelta rollLook): a look an hour or more
 *  after the previous one starts a new visit whose baseline is what was last
 *  seen; a look inside the hour keeps the visit's baseline, so a reload never
 *  wipes what is new. Returns the baseline to compare with and the next state. */
export function rollSeen(state: SeenState | null, current: SeenSnapshot, nowMs: number): { baseline: SeenBaseline | null; next: SeenState } {
  if (!state) return { baseline: null, next: { lastAt: nowMs, last: current, baseline: null } };
  const baseline = nowMs - state.lastAt >= SESSION_GAP_MS ? { ...state.last, at: state.lastAt } : state.baseline;
  return { baseline, next: { lastAt: nowMs, last: current, baseline } };
}

/** Untrusted storage → a state, or null. */
export function parseSeenState(raw: unknown): SeenState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const snap = (x: unknown): SeenSnapshot | null => {
    if (!x || typeof x !== "object") return null;
    const o = x as Record<string, unknown>;
    return { access: Array.isArray(o.access) ? o.access.filter((s): s is string => typeof s === "string").slice(0, 400) : [], spectrum: typeof o.spectrum === "string" ? o.spectrum : null };
  };
  const last = snap(r.last);
  if (typeof r.lastAt !== "number" || !last) return null;
  const b = r.baseline && typeof r.baseline === "object" ? r.baseline as Record<string, unknown> : null;
  const bs = b ? snap(b) : null;
  return { lastAt: r.lastAt, last, baseline: bs && typeof b!.at === "number" ? { ...bs, at: b!.at as number } : null };
}
