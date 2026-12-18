// Newsletter review by TOPIC and by DAY — PURE, client-safe, unit-tested.
//
// "I get a lot of individual newsletters — can we make my review more
// efficient?" (2026-12-18; mockup docs/mockups/newsletter-review.html, option
// A as default). The unit of review becomes the BULLET, not the issue:
//   - each bullet is filed under the first watchlist term it names, else the
//     first thread it matches, else — when the ISSUE'S SUBJECT names one —
//     under that, else "Everything else";
//   - a bullet naming two watchlist terms is filed ONCE, under the first in
//     watchlist order, with the others as `also` (decision 2);
//   - bullets from different issues that say the same thing within one topic
//     merge into one point ("×2 issues");
//   - an issue leaves the queue only when EVERY one of its bullets has been
//     seen (decision 3) — `issueFullySeen`.
// No model call: the summaries are the ones the newsletter route already
// writes. The day view buckets issues by the calendar day in the effective
// zone (TDY aware), newest first.

import type { NewsletterSummary } from "./types";
import { ymdInZone, addDays } from "./effectiveZone";

export type TopicKind = "watch" | "thread" | "none";
export const EVERYTHING_ELSE = "Everything else";

/** One bullet's id: the issue id and the bullet's index. A bullet-less issue
 *  has one synthetic point keyed `#s` (its subject), so Done can clear it. */
export const bulletKey = (issueId: string, index: number | "s") => `${issueId}#${index}`;
export const issueOfKey = (key: string) => key.slice(0, key.lastIndexOf("#"));

const STOP = new Set(["war", "wave", "watch", "hedge", "rebuild", "shaping", "force", "news", "alert", "update", "daily", "weekly"]);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A watchlist term names the text when it starts a word and ends one —
 *  or runs into a demonym / plural ending ("Iranian", "China's", "Chinese",
 *  "Ukrainians"). "Iran" never matches inside "Tirana". */
export function namesTerm(text: string, term: string): boolean {
  const t = term.trim();
  if (t.length < 3) return false;
  return new RegExp(`(?<![A-Za-z0-9])${esc(t)}(?:ian|ians|an|ans|ese|i|is|s|'s|’s)?(?![A-Za-z0-9])`, "i").test(text);
}

/** A thread matches when every one of its label's meaningful words (≥ 3
 *  letters, not a stopword) appears — `queueReason`'s own rule, so an issue's
 *  chip and its bullets' group agree. */
export function matchesThread(text: string, label: string): boolean {
  const lower = text.toLowerCase();
  const ws = label.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));
  return ws.length > 0 && ws.every((w) => lower.includes(w));
}

export interface BulletTopic {
  key: string;
  kind: TopicKind;
  /** Other watchlist terms the bullet also names (filed once, decision 2). */
  also: string[];
  /** "bullet" = the bullet itself names it; "subject" = inherited from the
   *  issue's subject because the bullet names nothing. */
  via: "bullet" | "subject" | null;
}

function ownTopic(text: string, watchlist: string[], threads: string[]): Omit<BulletTopic, "via"> | null {
  const hits = watchlist.filter((w) => namesTerm(text, w));
  if (hits.length) return { key: hits[0].trim(), kind: "watch", also: hits.slice(1).map((h) => h.trim()) };
  const th = threads.find((l) => matchesThread(text, l));
  return th ? { key: th, kind: "thread", also: [] } : null;
}

export function topicForBullet(text: string, subject: string, watchlist: string[], threads: string[]): BulletTopic {
  const own = ownTopic(text, watchlist, threads);
  if (own) return { ...own, via: "bullet" };
  const fromSubject = ownTopic(subject, watchlist, threads);
  if (fromSubject) return { ...fromSubject, also: [], via: "subject" };
  return { key: EVERYTHING_ELSE, kind: "none", also: [], via: null };
}

// ── near-duplicate bullets ────────────────────────────────────────────────
export const DUP_THRESHOLD = 0.6;
const DUP_STOP = new Set(["that", "this", "with", "from", "have", "will", "would", "their", "they", "said", "says", "into", "after", "over", "about", "were", "been", "also", "more", "than", "which", "while"]);
export function tokens(s: string): Set<string> {
  return new Set(s.toLowerCase().replace(/[’']s\b/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !DUP_STOP.has(w)));
}
/** Two bullets say the same thing when ≥ 60 % of the shorter one's
 *  meaningful words are in the other, and the shorter has at least 4. */
export function sameStory(a: string, b: string): boolean {
  const A = tokens(a), B = tokens(b);
  const small = A.size <= B.size ? A : B, big = small === A ? B : A;
  if (small.size < 4) return false;
  let hit = 0;
  small.forEach((w) => { if (big.has(w)) hit++; });
  return hit / small.size >= DUP_THRESHOLD;
}

// ── the topic view ───────────────────────────────────────────────────────
export interface PointSource { id: string; subject: string; source: string; date: string; accountEmail: string; index: number | "s" }
export interface TopicPoint {
  text: string;
  /** Every bullet key this point stands for (one per issue it merged). */
  keys: string[];
  from: PointSource[];
  also: string[];
  via: BulletTopic["via"];
  /** Newest issue date among its sources (ms; NaN when none parse). */
  newestMs: number;
}
export interface TopicGroup {
  key: string;
  kind: TopicKind;
  points: TopicPoint[];
  issueIds: string[];
  newestMs: number;
}

const dateMs = (d: string) => { const t = Date.parse(d); return Number.isFinite(t) ? t : NaN; };
const newer = (a: number, b: number) => (Number.isNaN(a) ? b : Number.isNaN(b) ? a : Math.max(a, b));

export interface GroupOptions {
  watchlist: string[];
  threads: string[];
  /** Bullet keys already seen — their points are left out. */
  seen?: Set<string>;
}

/**
 * Group the issues' bullets by topic. Order: watchlist terms in the user's
 * order, then threads in theirs, then Everything else; inside a group the
 * newest point first. Seen points are left out and a group with none left is
 * dropped. Within a group, issues are read newest first so a merged point
 * leads with its newest source.
 */
export function groupByTopic(issues: NewsletterSummary[], opts: GroupOptions): TopicGroup[] {
  const seen = opts.seen ?? new Set<string>();
  const watch = opts.watchlist.map((w) => w.trim()).filter((w) => w.length >= 3);
  const threads = opts.threads.filter(Boolean);
  const byKey = new Map<string, { kind: TopicKind; points: TopicPoint[] }>();
  const ordered = [...issues].sort((a, b) => (dateMs(b.date) || 0) - (dateMs(a.date) || 0));
  for (const n of ordered) {
    const items: { text: string; index: number | "s" }[] = n.bullets.length
      ? n.bullets.map((text, index) => ({ text, index }))
      : [{ text: n.subject, index: "s" as const }];
    for (const { text, index } of items) {
      const key = bulletKey(n.id, index);
      if (seen.has(key)) continue;
      const t = topicForBullet(text, n.subject, watch, threads);
      const g = byKey.get(t.key) ?? { kind: t.kind, points: [] };
      byKey.set(t.key, g);
      const src: PointSource = { id: n.id, subject: n.subject, source: n.source, date: n.date, accountEmail: n.accountEmail, index };
      const dup = g.points.find((p) => !p.from.some((f) => f.id === n.id) && sameStory(p.text, text));
      if (dup) {
        dup.keys.push(key);
        dup.from.push(src);
        dup.newestMs = newer(dup.newestMs, dateMs(n.date));
        for (const a of t.also) if (!dup.also.includes(a)) dup.also.push(a);
        continue;
      }
      g.points.push({ text, keys: [key], from: [src], also: [...t.also], via: t.via, newestMs: dateMs(n.date) });
    }
  }
  const rank = (k: string, kind: TopicKind) =>
    kind === "watch" ? watch.findIndex((w) => w.toLowerCase() === k.toLowerCase())
      : kind === "thread" ? 1000 + threads.indexOf(k) : 1e6;
  return [...byKey.entries()]
    .filter(([, g]) => g.points.length > 0)
    .map(([key, g]) => ({
      key,
      kind: g.kind,
      points: g.points,
      issueIds: [...new Set(g.points.flatMap((p) => p.from.map((f) => f.id)))],
      newestMs: g.points.reduce((m, p) => newer(m, p.newestMs), NaN),
    }))
    .sort((a, b) => rank(a.key, a.kind) - rank(b.key, b.kind));
}

/** Every key of one issue (the synthetic `#s` for a bullet-less issue). */
export function issueKeys(n: Pick<NewsletterSummary, "id" | "bullets">): string[] {
  return n.bullets.length ? n.bullets.map((_, i) => bulletKey(n.id, i)) : [bulletKey(n.id, "s")];
}

/** An issue leaves the queue once every one of its bullets has been seen. */
export function issueFullySeen(n: Pick<NewsletterSummary, "id" | "bullets">, seen: Set<string>): boolean {
  return issueKeys(n).every((k) => seen.has(k));
}

/** Seen keys for issues no longer in the list are dropped, so the stored set
 *  cannot grow without bound. */
export function pruneSeen(seen: Iterable<string>, issues: Pick<NewsletterSummary, "id">[]): string[] {
  const live = new Set(issues.map((n) => n.id));
  return [...new Set(seen)].filter((k) => live.has(issueOfKey(k)));
}

/** How many of a set of issues are left with unseen bullets. */
export function unseenPointCount(issues: NewsletterSummary[], seen: Set<string>): number {
  return issues.reduce((n, i) => n + issueKeys(i).filter((k) => !seen.has(k)).length, 0);
}

// ── the day view ─────────────────────────────────────────────────────────
export interface DayBucket { ymd: string; label: string; issues: NewsletterSummary[] }

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function dayName(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${DOW[dt.getUTCDay()]} ${d} ${MON[m - 1]}`;
}

/** Issues by the calendar day they arrived in `zone`, newest day first;
 *  undated issues last under "Undated". */
export function groupByDay(issues: NewsletterSummary[], zone: string, nowMs: number): DayBucket[] {
  const today = ymdInZone(nowMs, zone);
  const yesterday = addDays(today, -1);
  const m = new Map<string, NewsletterSummary[]>();
  for (const n of issues) {
    const t = dateMs(n.date);
    const ymd = Number.isNaN(t) ? "" : ymdInZone(t, zone);
    const list = m.get(ymd) ?? [];
    list.push(n);
    m.set(ymd, list);
  }
  return [...m.entries()]
    .sort((a, b) => (a[0] === "" ? 1 : b[0] === "" ? -1 : b[0].localeCompare(a[0])))
    .map(([ymd, list]) => ({
      ymd,
      label: ymd === "" ? "Undated" : ymd === today ? `Today · ${dayName(ymd)}` : ymd === yesterday ? `Yesterday · ${dayName(ymd)}` : dayName(ymd),
      issues: list.sort((a, b) => (dateMs(b.date) || 0) - (dateMs(a.date) || 0)),
    }));
}

/** "5 h" / "2 d" — the age shown beside a point's source. */
export function shortAge(dateIso: string, nowMs: number): string {
  const t = dateMs(dateIso);
  if (Number.isNaN(t)) return "";
  const h = Math.max(0, Math.floor((nowMs - t) / 3_600_000));
  return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d`;
}

export type ReviewView = "topic" | "day" | "issue";
export const REVIEW_VIEWS: ReviewView[] = ["topic", "day", "issue"];
export const asReviewView = (v: unknown): ReviewView => (REVIEW_VIEWS.includes(v as ReviewView) ? (v as ReviewView) : "topic");
