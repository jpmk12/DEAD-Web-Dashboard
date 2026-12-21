// World clocks for the Glance header — PURE, client-safe, unit-tested.
//
// A mobility commander lives in several clocks at once: the home station,
// the adversaries' capitals, and Zulu. The row answers "what time is it
// THERE, and is it their day or night" without arithmetic. Everything is
// derived with Intl from one instant, so the five clocks can never disagree
// with each other or with the device.

export interface ClockDef { label: string; tz: string }

/** Who a tile belongs to: YOU = the clock you are living on (the TDY zone
 *  while a trip is active, else the effective zone); HOME = the home
 *  location's zone; TDY = a tile the app added for the trip. */
export type ClockTag = "you" | "home" | "tdy";
export interface TaggedClockDef extends ClockDef {
  tags: ClockTag[];
  /** Added by the app for an active trip — not in the user's own list. */
  auto?: boolean;
}

export const DEFAULT_CLOCKS: ClockDef[] = [
  { label: "New Jersey", tz: "America/New_York" },
  { label: "Zulu", tz: "UTC" },
  { label: "Moscow", tz: "Europe/Moscow" },
  { label: "Amman", tz: "Asia/Amman" },
  { label: "Tehran", tz: "Asia/Tehran" },
  { label: "Beijing", tz: "Asia/Shanghai" },
];

/** Coarse part of the local day, by clock hour — not by sunrise tables. The
 *  point is "is it their day or their night", and a planning-grade band is
 *  what a glance can read; dawn and dusk exist so a 06:30 in Tehran is not
 *  drawn as deep night. Bands: night 20–04, dawn 05–06, day 07–17, dusk 18–19. */
export type DayPhase = "night" | "dawn" | "day" | "dusk";

export function phaseForHour(hour: number): DayPhase {
  if (hour >= 5 && hour < 7) return "dawn";
  if (hour >= 7 && hour < 18) return "day";
  if (hour >= 18 && hour < 20) return "dusk";
  return "night";
}

export interface ClockView extends ClockDef {
  time: string;        // "14:05"
  weekday: string;     // "Mon"
  /** Day of the month in that zone (shown when the date differs from yours). */
  date: number;
  hour: number;        // 0-23 in that zone
  /** That zone's calendar day relative to the device's: -1, 0, +1. */
  dayOffset: number;
  /** Which part of the local day it is there. */
  phase: DayPhase;
  isNight: boolean;    // phase === "night"
  /** "UTC+3", "UTC−4:30", "UTC" */
  utcOffset: string;
  valid: boolean;
}

export function isValidTz(tz: string): boolean {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

const dayNumber = (d: Date, tz: string): number => {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const [y, m, dd] = p.split("-").map(Number);
  return Date.UTC(y, m - 1, dd) / 86_400_000;
};

/** Offset of `tz` from UTC at instant `d`, in minutes. */
export function utcOffsetMinutes(d: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(d).reduce<Record<string, number>>((acc, p) => { if (p.type !== "literal") acc[p.type] = Number(p.value); return acc; }, {});
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return Math.round((asUtc - Math.floor(d.getTime() / 60_000) * 60_000) / 60_000);
}

export function formatUtcOffset(minutes: number): string {
  if (minutes === 0) return "UTC";
  const sign = minutes > 0 ? "+" : "−";
  const h = Math.floor(Math.abs(minutes) / 60), m = Math.abs(minutes) % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, "0")}` : ""}`;
}

export function renderClock(nowMs: number, def: ClockDef, deviceTz: string): ClockView {
  if (!isValidTz(def.tz)) {
    return { ...def, time: "--:--", weekday: "", date: 0, hour: 0, dayOffset: 0, phase: "day", isNight: false, utcOffset: "", valid: false };
  }
  const d = new Date(nowMs);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: def.tz, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).format(d);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: def.tz, weekday: "short" }).format(d);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: def.tz, hourCycle: "h23", hour: "2-digit" }).format(d));
  const date = Number(new Intl.DateTimeFormat("en-US", { timeZone: def.tz, day: "numeric" }).format(d));
  const dayOffset = isValidTz(deviceTz) ? dayNumber(d, def.tz) - dayNumber(d, deviceTz) : 0;
  const phase = phaseForHour(hour);
  return {
    ...def, time, weekday, date, hour, dayOffset, phase,
    isNight: phase === "night",
    utcOffset: formatUtcOffset(utcOffsetMinutes(d, def.tz)),
    valid: true,
  };
}

/** Is this definition the Zulu clock? UTC under any of its spellings. */
export function isZulu(tz: string): boolean {
  return /^(UTC|Etc\/UTC|Etc\/GMT|GMT|Zulu|Etc\/Zulu|Etc\/Universal|Universal)$/i.test(tz);
}

/** Zulu is ALWAYS the far-left tile (the operator's reference clock, 2026-10-05
 *  walkthrough); the rest render west→east by the CURRENT UTC offset (so DST
 *  moves are honoured and an added zone slots in by itself); ties keep
 *  declared order; an invalid zone goes last. */
export function renderClocks(nowMs: number, defs: ClockDef[], deviceTz: string): ClockView[] {
  const d = new Date(nowMs);
  return defs
    .map((c, i) => ({
      view: renderClock(nowMs, c, deviceTz), i,
      off: isZulu(c.tz) ? Number.NEGATIVE_INFINITY : isValidTz(c.tz) ? utcOffsetMinutes(d, c.tz) : Number.POSITIVE_INFINITY,
    }))
    .sort((a, b) => a.off - b.off || a.i - b.i)
    .map((x) => x.view);
}

/** Do two zones keep the same clock — today AND half a year from now? Two
 *  ids for one set of rules (Europe/Berlin and Europe/Paris) count as the
 *  same clock; a zone that only matches today (one observes DST, the other
 *  does not) does not. */
export function sameClock(a: string, b: string, nowMs: number): boolean {
  if (a === b) return true;
  if (!isValidTz(a) || !isValidTz(b)) return false;
  if (isZulu(a) && isZulu(b)) return true;
  const d1 = new Date(nowMs), d2 = new Date(nowMs + 182 * 86_400_000);
  return utcOffsetMinutes(d1, a) === utcOffsetMinutes(d1, b) && utcOffsetMinutes(d2, a) === utcOffsetMinutes(d2, b);
}

/** "Spangdahlem (TDY)" / "Spangdahlem AB, Germany" → "Spangdahlem". */
export function shortClockLabel(label: string): string {
  const s = label.replace(/\(.*?\)/g, " ").split(",")[0].replace(/\b(AB|AFB|Air Base|Air Force Base)\b\.?/gi, " ").replace(/\s+/g, " ").trim();
  return (s || label).slice(0, 18);
}

export interface ClockContext {
  /** The zone you are living on now (lib/effectiveZone: pin › trip › device). */
  youTz: string | null;
  /** The home location's zone. */
  homeTz: string | null;
  /** The active trip, when its zone is known. */
  trip: { label: string; tz: string } | null;
  /** The "add a clock for my TDY" switch (default on). */
  autoTdy: boolean;
}

/** The user's clocks, tagged — and, while a trip is active and none of the
 *  clocks keeps its time, one tile added for it (auto, removed with the trip).
 *  Zulu never carries YOU or HOME. PURE. */
export function clocksWithContext(defs: ClockDef[], ctx: ClockContext, nowMs: number): TaggedClockDef[] {
  const tripTz = ctx.trip && isValidTz(ctx.trip.tz) ? ctx.trip.tz : null;
  const youTz = tripTz ?? (ctx.youTz && isValidTz(ctx.youTz) ? ctx.youTz : null);
  const homeTz = ctx.homeTz && isValidTz(ctx.homeTz) ? ctx.homeTz : null;
  const out: TaggedClockDef[] = defs.map((d) => ({ ...d, tags: [] }));
  // The same zone id first (Amman, not Moscow, for a Jordan TDY — both are
  // UTC+3 all year), then any clock keeping the same time.
  const firstMatch = (tz: string) => out.find((c) => c.tz === tz) ?? out.find((c) => !isZulu(c.tz) && sameClock(c.tz, tz, nowMs));
  if (youTz && !isZulu(youTz)) {
    let you = firstMatch(youTz);
    if (!you && tripTz && ctx.autoTdy) {
      you = { label: shortClockLabel(ctx.trip!.label), tz: tripTz, tags: [], auto: true };
      out.push(you);
    }
    if (you) { you.tags.push("you"); if (tripTz) you.tags.push("tdy"); }
  }
  if (homeTz && !isZulu(homeTz)) {
    const home = firstMatch(homeTz);
    if (home) home.tags.push("home");
  }
  return out;
}

/** The words on a tile's tag. */
export function clockTagText(tags: ClockTag[]): string | null {
  const you = tags.includes("you"), home = tags.includes("home"), tdy = tags.includes("tdy");
  if (you && home) return "YOU · HOME";
  if (you) return tdy ? "YOU · TDY" : "YOU";
  if (home) return "HOME";
  return null;
}
