// Cue detectors — who feeds them, where they are blind, and how they have
// done (PURE, client-safe, tested in tests/cueSources.test.ts).
//
//   sourceRows      one row per author: tier (suggested, or the crew's
//                   override), posts in 14 d, share specific, how often they
//                   were FIRST on a cue now on the board, which detectors and
//                   commands their posts fed.
//   blindSpots      commands × detectors no author fed in 14 d — said as
//                   blind, never quiet (decision "blind is never quiet").
//   suggestHandles  handles your sources QUOTE or credit (h/t, via) that are
//                   not themselves in your pool — the people to add to an X
//                   list. The app cannot follow anyone; it names them.
//   scoreCues       did a lead climb (corroborated / confirmed) inside its
//                   72-h window, and did a corroborated cue PRECEDE a real
//                   event in its command (an I&W board level-up or a posture
//                   escalation) within CUE_EVENT_LAG_DAYS. Tallies below
//                   CUE_MIN_SCORED; nothing re-weights on its own.

import type { Aor } from "./aor";
import type { AuthorTier, CueTemplate } from "./cueGrammar";
import { CUE_TEMPLATE_LABEL } from "./cueGrammar";
import type { CueDetectorRead } from "./cueLadder";
import { CUE_BOARD_AORS } from "./cueLadder";
import { precedes, verdict, dayDiff, type SeriesPoint } from "./series";

export interface TierInfo { tier: AuthorTier; posts: number; specific: number; overridden?: boolean }

export interface SourceRow {
  author: string;
  tier: AuthorTier;
  overridden: boolean;
  posts: number;
  specificShare: number;
  /** Groups on the board (lead or above) whose earliest original is theirs. */
  firstOn: number;
  feeds: CueTemplate[];
  covers: Aor[];
}

export function sourceRows(tiers: Record<string, TierInfo>, reads: CueDetectorRead[]): SourceRow[] {
  const first = new Map<string, number>();
  const feeds = new Map<string, Set<CueTemplate>>();
  const covers = new Map<string, Set<Aor>>();
  for (const r of reads) {
    for (const [aor, authors] of Object.entries(r.coverage ?? {})) for (const a of authors) {
      (feeds.get(a) ?? feeds.set(a, new Set()).get(a)!).add(r.template);
      if (aor !== "UNKNOWN") (covers.get(a) ?? covers.set(a, new Set()).get(a)!).add(aor as Aor);
    }
    for (const g of r.groups) {
      if (g.state !== "lead" && g.state !== "corroborated" && g.state !== "confirmed") continue;
      const earliest = [...g.hits].sort((x, y) => Date.parse(x.pubDate) - Date.parse(y.pubDate))[0];
      if (earliest) first.set(earliest.author, (first.get(earliest.author) ?? 0) + 1);
    }
  }
  const rank: Record<AuthorTier, number> = { spotter: 0, general: 1, aggregator: 2 };
  return Object.entries(tiers)
    .map(([author, t]) => ({
      author, tier: t.tier, overridden: !!t.overridden, posts: t.posts,
      specificShare: t.posts ? t.specific / t.posts : 0,
      firstOn: first.get(author) ?? 0,
      feeds: [...(feeds.get(author) ?? [])],
      covers: [...(covers.get(author) ?? [])],
    }))
    .sort((a, b) => b.firstOn - a.firstOn || rank[a.tier] - rank[b.tier] || b.feeds.length - a.feeds.length || b.posts - a.posts);
}

export interface BlindSpot { aor: Aor; templates: CueTemplate[]; sentence: string }

/** Commands where no author fed a detector in 14 d. A command blind on every
 *  detector is named as wholly blind. Nothing is said when the pool did not
 *  answer (that is UNKNOWN, everywhere, not blind here). */
export function blindSpots(reads: CueDetectorRead[], observed: boolean): BlindSpot[] {
  if (!observed || !reads.length) return [];
  const out: BlindSpot[] = [];
  for (const aor of CUE_BOARD_AORS) {
    const blind = reads.filter((r) => !(r.coverage?.[aor]?.length)).map((r) => r.template);
    if (!blind.length) continue;
    const all = blind.length === reads.length;
    out.push({
      aor, templates: blind,
      sentence: all
        ? `${aor}: no source posted a cue of any kind in 14 days — every detector there reads blind, not quiet.`
        : `${aor}: no source for ${blind.map((t) => CUE_TEMPLATE_LABEL[t]).join(", ")} — those read blind, not quiet.`,
    });
  }
  return out.sort((a, b) => b.templates.length - a.templates.length);
}

export interface XLite { handle: string; text: string; quoted: { handle: string; text: string } | null }
export interface HandleSuggestion { handle: string; quoted: number; credited: number; byAuthors: number; specificShare: number; sample: string }

const CREDIT_RX = /\b(?:h\/t|ht|via|per|credit(?: to)?|source:?|from)\s+@(\w{2,15})\b/gi;
const SPECIFIC_RX = /\b(?:KC-?\d{2,3}|C-?17|C-?5M?|C-?130|B-?(?:52|1B?|2|21)|F-?(?:15|16|22|35)|RC-?135|E-?3|P-?8|RQ-?4|MQ-?9|Tu-?(?:95|160|22)|Il-?\d{2}|USS [A-Z]|CVN-?\d{2})\b|\b[A-Z]{3,7}\s?\d{2}\b/;

/** Handles quoted or credited by the pool's authors that are not authors in
 *  the pool themselves, ranked by how many distinct authors pointed at them.
 *  Needs ≥ 2 mentions; the share of quoted posts naming a specific asset is
 *  shown (a spotter quoted for designators is the one to add). */
export function suggestHandles(xs: XLite[], known: Set<string>, max = 8): HandleSuggestion[] {
  const by = new Map<string, { quoted: number; credited: number; authors: Set<string>; specific: number; sample: string }>();
  const knownL = new Set([...known].map((k) => k.replace(/^@/, "").toLowerCase()));
  const bump = (h: string, author: string, kind: "quoted" | "credited", text: string) => {
    const k = h.replace(/^@/, "");
    if (!k || knownL.has(k.toLowerCase()) || k.toLowerCase() === author.toLowerCase()) return;
    const r = by.get(k.toLowerCase()) ?? { quoted: 0, credited: 0, authors: new Set<string>(), specific: 0, sample: "" };
    r[kind]++;
    r.authors.add(author.toLowerCase());
    if (kind === "quoted" && SPECIFIC_RX.test(text)) { r.specific++; if (!r.sample) r.sample = text.slice(0, 160); }
    if (!r.sample && text) r.sample = text.slice(0, 160);
    by.set(k.toLowerCase(), r);
  };
  const display = new Map<string, string>();
  for (const x of xs) {
    if (x.quoted?.handle) { display.set(x.quoted.handle.toLowerCase(), x.quoted.handle); bump(x.quoted.handle, x.handle, "quoted", x.quoted.text ?? ""); }
    for (const m of (x.text ?? "").matchAll(CREDIT_RX)) { display.set(m[1].toLowerCase(), m[1]); bump(m[1], x.handle, "credited", ""); }
  }
  return [...by.entries()]
    .filter(([, r]) => r.quoted + r.credited >= 2)
    .map(([k, r]) => ({ handle: `@${display.get(k) ?? k}`, quoted: r.quoted, credited: r.credited, byAuthors: r.authors.size, specificShare: r.quoted ? r.specific / r.quoted : 0, sample: r.sample }))
    .sort((a, b) => b.byAuthors - a.byAuthors || b.specificShare - a.specificShare || (b.quoted + b.credited) - (a.quoted + a.credited))
    .slice(0, max);
}

// ── Scoring ─────────────────────────────────────────────────────────────

export const CUE_MIN_SCORED = 5;
export const CUE_EVENT_LAG_DAYS = 7;

export interface CueScore {
  detectorId: string;
  /** Episodes (consecutive days at lead or above) seen in the window. */
  episodes: number;
  climbed: number;
  climb: { rate: number | null; label: string };
  /** Corroborated-or-better days preceding an event in the same command. */
  preceded: { hits: number; events: number; label: string } | null;
  sentence: string;
}

/** `series` keyed `cue:<detector>:<aor>` (state rank per day: 2 lead, 3
 *  corroborated, 4 confirmed); `events` = days an I&W board in the command
 *  levelled up or a watched place escalated, per command. */
export function scoreCues(detectorIds: string[], series: Record<string, SeriesPoint[]>, events: Partial<Record<Aor, string[]>>): CueScore[] {
  return detectorIds.map((id) => {
    let episodes = 0, climbed = 0;
    const strongDays: Record<string, string[]> = {};
    for (const aor of CUE_BOARD_AORS) {
      const pts = (series[`cue:${id.toLowerCase()}:${aor.toLowerCase()}`] ?? []).slice().sort((a, b) => a.day.localeCompare(b.day));
      let inEp = false, epStrong = false, prev: string | null = null;
      for (const p of pts) {
        const lit = p.value >= 2;
        const contiguous = prev != null && dayDiff(prev, p.day) === 1;
        if (lit && (!inEp || !contiguous)) { if (inEp && epStrong) climbed++; episodes++; inEp = true; epStrong = false; }
        if (!lit && inEp) { if (epStrong) climbed++; inEp = false; }
        if (lit && p.value >= 3) { epStrong = true; (strongDays[aor] ||= []).push(p.day); }
        prev = p.day;
      }
      if (inEp && epStrong) climbed++;
    }
    let hits = 0, evs = 0;
    for (const aor of CUE_BOARD_AORS) {
      const r = precedes(strongDays[aor] ?? [], events[aor] ?? [], CUE_EVENT_LAG_DAYS);
      if (r) { hits += r.hits; evs += r.events; }
    }
    const climb = verdict(climbed, episodes, CUE_MIN_SCORED);
    const preceded = evs ? { hits, events: evs, label: `${verdict(hits, evs, CUE_MIN_SCORED).label} events in its commands had a corroborated cue in the ${CUE_EVENT_LAG_DAYS} d before` } : null;
    const sentence = !episodes
      ? "nothing on record yet — the cue series starts the day this build runs"
      : `leads that climbed: ${climb.label}${preceded ? ` · ${preceded.label}` : " · not enough board level-ups in its commands to score lead time (3 needed)"}`;
    return { detectorId: id, episodes, climbed, climb, preceded, sentence };
  });
}

/** Level-up days per command from the I&W level history (calm < watch <
 *  warning < alert), the event side of scoreCues. */
export function levelUpDays(history: Record<string, { day: string; level: string }[]>, aorOf: Record<string, Aor | undefined>): Partial<Record<Aor, string[]>> {
  const rank: Record<string, number> = { calm: 0, watch: 1, warning: 2, alert: 3 };
  const out: Partial<Record<Aor, string[]>> = {};
  for (const [pid, rows] of Object.entries(history)) {
    const aor = aorOf[pid];
    if (!aor || aor === "UNKNOWN") continue;
    const sorted = rows.slice().sort((a, b) => a.day.localeCompare(b.day));
    for (let i = 1; i < sorted.length; i++) if ((rank[sorted[i].level] ?? 0) > (rank[sorted[i - 1].level] ?? 0)) (out[aor] ||= []).push(sorted[i].day);
  }
  return out;
}
