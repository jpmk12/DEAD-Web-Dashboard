// The brief card on Glance (2026-12-21, Glance redesign phase 3) — PURE,
// client-safe, unit-tested.
//
// Four small judgements the card makes around the model's prose, none of
// them a model call:
//  • the WHERE-TO-LOOK tag on each key development (the model returns it as
//    one more field in the same call; this normalises it and names its door);
//  • the "Since this brief" line — what the alert feed first saw AFTER the
//    brief was written, by comparing two times;
//  • whether a suggested focus is already one of your tasks;
//  • the card's state: today's brief, writing, failed, or an older brief
//    shown in its place and labelled as such.

export const BRIEF_AREAS = ["iw", "posture", "airfield", "weather", "cyber", "space", "economy", "news"] as const;
export type BriefArea = typeof BRIEF_AREAS[number];

export const AREA_LABEL: Record<BriefArea, string> = {
  iw: "I&W", posture: "Posture", airfield: "Airfield", weather: "Weather",
  cyber: "Cyber", space: "Space", economy: "Economy", news: "News",
};

/** The tab each tag opens. */
export const AREA_TAB: Record<BriefArea, "osint" | "weather" | "markets" | "news"> = {
  iw: "osint", posture: "osint", airfield: "osint", weather: "weather",
  cyber: "osint", space: "osint", economy: "markets", news: "news",
};

const ALIASES: Record<string, BriefArea> = {
  "i&w": "iw", "i & w": "iw", warning: "iw", indications: "iw", board: "iw",
  force: "posture", "force posture": "posture", neo: "posture",
  airfields: "airfield", field: "airfield", sitrep: "airfield", base: "airfield", bases: "airfield",
  wx: "weather", "space weather": "space", counterspace: "space",
  economics: "economy", markets: "economy", sanctions: "economy", gps: "space", spectrum: "space",
};

/** One tag per key development, in order; a value the model invented is
 *  null (no tag), never guessed. Older cached briefs carry no field → []. */
export function normalizeAreas(raw: unknown, count: number): (BriefArea | null)[] {
  const arr = Array.isArray(raw) ? raw : [];
  const out: (BriefArea | null)[] = [];
  for (let i = 0; i < count; i++) {
    const v = String(arr[i] ?? "").trim().toLowerCase();
    const a = (BRIEF_AREAS as readonly string[]).includes(v) ? (v as BriefArea) : ALIASES[v] ?? null;
    out.push(a);
  }
  return out;
}

export interface SinceAlert { id: string; severity: "red" | "amber"; title: string; firstSeenMs?: number | null }

/** The alerts the feed first saw AFTER the brief was written — the "Since
 *  this brief" line. An alert with no first-seen time is left out (it might
 *  have been there all along); red before amber, newest first; ≤ `max`. */
export function sinceBrief(alerts: SinceAlert[], briefAtMs: number | null | undefined, max = 3): SinceAlert[] {
  if (!briefAtMs) return [];
  return alerts
    .filter((a) => typeof a.firstSeenMs === "number" && a.firstSeenMs > briefAtMs)
    .sort((a, b) => (a.severity === b.severity ? (b.firstSeenMs! - a.firstSeenMs!) : a.severity === "red" ? -1 : 1))
    .slice(0, max);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Is this focus already a task? Same words (case, punctuation and a
 *  trailing period ignored), or the task's title is the focus's first 60
 *  characters — the length ＋ task writes. */
export function focusIsTask(focus: string, taskTitles: string[]): boolean {
  const f = norm(focus);
  if (!f) return false;
  const short = norm(focusTaskTitle(focus));
  return taskTitles.some((t) => { const n = norm(t); return n === f || n === short; });
}

/** The task title ＋ task writes for a focus: the sentence, cut on a word at 120. */
export function focusTaskTitle(focus: string): string {
  const s = focus.trim().replace(/\s+/g, " ");
  if (s.length <= 120) return s;
  const cut = s.slice(0, 120);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 80)).trim()}…`;
}

export type BriefState =
  | { kind: "today" }
  | { kind: "writing"; startedAtMs: number }
  | { kind: "failed"; reason: string }
  | { kind: "none" };

/** How the card labels an OLDER brief it shows in today's place: "YESTERDAY"
 *  when it was written on an earlier calendar day in the zone, else
 *  "EARLIER" (another zone's brief from today). */
export function olderLabel(generatedAtMs: number, nowMs: number, zone: string): "YESTERDAY" | "EARLIER" | "OLDER" {
  const ymd = (ms: number) => { try { return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms)); } catch { return new Date(ms).toISOString().slice(0, 10); } };
  const a = ymd(generatedAtMs), b = ymd(nowMs);
  if (a === b) return "EARLIER";
  const days = Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
  return days === 1 ? "YESTERDAY" : "OLDER";
}

/** After this long a brief still writing stops hiding the older one. */
export const WRITING_FALLBACK_MS = 3 * 60_000;
