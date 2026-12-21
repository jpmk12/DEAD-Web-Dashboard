// "Your watchlist today" — Glance's On your radar reframed (Glance redesign
// phase 4: "less clear why some of these things are getting my attention").
// The watch terms are the one part that answers "why is this on my radar"
// (because you said so); this makes them say what they caught.
//
// PURE, client-safe, tested (tests/watchlistToday.test.ts). Per term:
//   - today's count against the term's OWN normal, from the trend store's
//     `watch` series (signal_daily_counts — the news + OSINT recorder);
//   - where the last 24 h of hits came from (news, OSINT feeds, X,
//     newsletters, analysis), read from the items themselves;
//   - the newest hit;
//   - a term that caught nothing in 30 days says so, with a likely spelling
//     fix when a near word in the same reading did catch ("Tawain" →
//     "Taiwan" 18);
//   - steady and quiet terms fold into one line.
// Today is a PARTIAL day: it is judged against the normal scaled to the part
// of the day that has passed (never below a quarter of it), so a quiet
// morning is not called a fall and nothing is ever called "fading" here.

export type HitKind = "news" | "osint" | "x" | "newsletters" | "analysis";
export const HIT_LABEL: Record<HitKind, string> = { news: "news", osint: "OSINT", x: "X", newsletters: "newsletters", analysis: "analysis" };

export interface HitItem { kind: HitKind; title: string; link: string; source: string; pubDate: string; text?: string }

export type WatchTag = "rising" | "new" | "steady" | "learning" | "quiet" | "spelling";

export interface WatchRow {
  term: string;
  today: number;
  /** Mean per day over the prior 14 days (missing day = 0). */
  normal: number;
  /** Days of the prior 14 with any count — below 3, the normal is forming. */
  daysSeen: number;
  /** The last 7 days, oldest first, today last. */
  spark: number[];
  total30: number;
  tag: WatchTag;
  /** "×2.7 RISING" · "NEW" · "STEADY" · "LEARNING" · "QUIET 30 D" · "0 · SPELLING?". */
  tagText: string;
  hits24: number;
  where: Partial<Record<HitKind, number>>;
  top: HitItem | null;
  hint: { word: string; count: number } | null;
}

export const termKey = (t: string): string => t.trim().toLowerCase().slice(0, 120);

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Word-bounded, any case, a plural / possessive allowed: "Iran" is not
 *  "Tirana"; "carrier" catches "carriers" and "carrier's". */
const termReCache = new Map<string, RegExp | null>();
/** Compiled once per term (review 2026-12-21: rebuilt for every item × term). No `g` flag, so sharing is safe. */
export function termRegex(term: string): RegExp | null {
  if (termReCache.has(term)) return termReCache.get(term)!;
  if (termReCache.size > 2_000) termReCache.clear();
  const re = buildTermRegex(term);
  termReCache.set(term, re);
  return re;
}

function buildTermRegex(term: string): RegExp | null {
  const t = term.trim();
  if (t.length < 2) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}])${esc(t)}(?:'?s|es)?(?![\\p{L}\\p{N}])`, "iu");
}

export function hitsTerm(term: string, text: string): boolean {
  const re = termRegex(term);
  return !!re && re.test(text);
}

/** The own-source pool marks its items by a source prefix. */
export function poolKind(source: string): HitKind {
  if (source.startsWith("𝕏")) return "x";
  if (source.startsWith("✉")) return "newsletters";
  if (source.startsWith("📄")) return "analysis";
  return "osint";
}

function ymdOf(ms: number): string { return new Date(ms).toISOString().slice(0, 10); }
function addDays(ymd: string, n: number): string { return ymdOf(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000); }

/** Edit distance, bounded (stops early past `max`). */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** A word in the same reading that is ONE or TWO edits from a term that
 *  caught nothing (one edit for a short term), counted across the texts.
 *  The best is the most frequent; ties go to the smaller edit. Only
 *  single-word terms of ≥4 letters; never the term itself. */
export function spellingHint(term: string, texts: string[]): { word: string; count: number } | null {
  const t = term.trim().toLowerCase();
  if (t.length < 4 || /\s/.test(t)) return null;
  const max = t.length <= 5 ? 1 : 2;
  const counts = new Map<string, { word: string; n: number; d: number }>();
  for (const text of texts) {
    const seen = new Set<string>();
    for (const m of text.matchAll(/[\p{L}][\p{L}'-]{2,}/gu)) {
      const w = m[0].replace(/'s$/, "");
      const lw = w.toLowerCase();
      if (lw === t || seen.has(lw)) continue;
      if (lw[0] !== t[0] && lw.slice(-1) !== t.slice(-1)) continue;
      const d = editDistance(t, lw, max);
      if (d > max) continue;
      seen.add(lw);
      const cur = counts.get(lw);
      if (cur) cur.n++; else counts.set(lw, { word: w, n: 1, d });
    }
  }
  let best: { word: string; n: number; d: number } | null = null;
  for (const c of Array.from(counts.values())) if (!best || c.n > best.n || (c.n === best.n && c.d < best.d)) best = c;
  return best && best.n >= 2 ? { word: best.word, count: best.n } : null;
}

const NORMAL_DAYS = 14;
const LEARNING_DAYS = 3;
const RISE_FACTOR = 2;
const RISE_MIN = 3;

export function watchRow(
  term: string,
  series: Record<string, number>,
  items: HitItem[],
  nowMs: number,
  hintTexts: string[] = [],
): WatchRow {
  const today = ymdOf(nowMs);
  const todayN = series[today] ?? 0;
  let sum = 0, daysSeen = 0, total30 = todayN;
  for (let i = 1; i <= NORMAL_DAYS; i++) { const n = series[addDays(today, -i)] ?? 0; sum += n; if (n > 0) daysSeen++; }
  for (let i = 1; i < 30; i++) total30 += series[addDays(today, -i)] ?? 0;
  const normal = sum / NORMAL_DAYS;
  const spark = Array.from({ length: 7 }, (_, i) => series[addDays(today, i - 6)] ?? 0);

  const cutoff = nowMs - 86_400_000;
  const hits = items
    .filter((it) => { const t = Date.parse(it.pubDate); return Number.isFinite(t) && t >= cutoff && t <= nowMs + 3_600_000; })
    .filter((it) => hitsTerm(term, `${it.title} ${it.text ?? ""}`));
  const where: Partial<Record<HitKind, number>> = {};
  for (const h of hits) where[h.kind] = (where[h.kind] ?? 0) + 1;
  const top = hits.slice().sort((a, b) => (Date.parse(b.pubDate) || 0) - (Date.parse(a.pubDate) || 0))[0] ?? null;

  const dayFrac = ((nowMs - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const expected = normal * Math.max(0.25, dayFrac);
  let tag: WatchTag;
  let tagText: string;
  let hint: WatchRow["hint"] = null;
  if (total30 === 0 && hits.length === 0) {
    hint = spellingHint(term, hintTexts);
    tag = hint ? "spelling" : "quiet";
    tagText = hint ? "0 · SPELLING?" : "QUIET 30 D";
  } else if (daysSeen < LEARNING_DAYS && normal < 1) {
    tag = todayN > 0 && sum === 0 ? "new" : "learning";
    tagText = tag === "new" ? "NEW" : "LEARNING";
  } else if (todayN >= RISE_MIN && todayN >= RISE_FACTOR * expected) {
    tag = "rising";
    tagText = expected > 0 ? `×${(todayN / Math.max(normal, 0.1)).toFixed(1)} RISING` : "RISING";
  } else {
    tag = "steady";
    tagText = "STEADY";
  }
  return { term, today: todayN, normal, daysSeen, spark, total30, tag, tagText, hits24: hits.length, where, top, hint };
}

const TAG_ORDER: Record<WatchTag, number> = { rising: 0, new: 1, spelling: 2, learning: 3, steady: 4, quiet: 5 };

/** Rows that earn a line (rising, new, a spelling fix) and the folded rest
 *  (steady, learning, quiet) — the fold lists every term with its count. */
export function splitWatch(rows: WatchRow[]): { shown: WatchRow[]; folded: WatchRow[] } {
  const sorted = rows.slice().sort((a, b) => TAG_ORDER[a.tag] - TAG_ORDER[b.tag] || b.today - a.today || b.hits24 - a.hits24);
  const shown = sorted.filter((r) => r.tag === "rising" || r.tag === "new" || r.tag === "spelling");
  // Nothing moving: still show the two busiest, so the block is never only a fold.
  if (shown.length === 0) return { shown: sorted.slice(0, 2), folded: sorted.slice(2) };
  return { shown, folded: sorted.filter((r) => !shown.includes(r)) };
}

/** "news 6 · OSINT 3 · X 2" — biggest first. */
export function whereLine(where: Partial<Record<HitKind, number>>): string {
  return (Object.entries(where) as [HitKind, number][])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${HIT_LABEL[k]} ${n}`)
    .join(" · ");
}
