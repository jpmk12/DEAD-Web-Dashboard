// The schedule column beside the brief on Glance (2026-12-21, Glance redesign
// phase 3) — PURE, client-safe, unit-tested. An empty day used to be a
// 170-px panel saying "Nothing on the calendar"; now it is one line ("Open
// day") plus what is next and how far off, this week's host-nation holidays
// and your TDY end, and a 7-day strip so the week's shape shows even when
// today is empty. Every date is a calendar date IN THE EFFECTIVE ZONE.

import { addDays, zoneDayStartMs, zoneDayEndMs } from "./effectiveZone";

export interface SchedEvent { id?: string; title: string; start: string; end: string; isAllDay?: boolean }

const ms = (iso?: string) => { const t = iso ? Date.parse(iso) : NaN; return Number.isNaN(t) ? 0 : t; };

/** Does an event cover the calendar date `day` in the zone? All-day events
 *  are floating dates (end EXCLUSIVE) compared as dates — parsed as instants
 *  they land on the previous evening behind UTC and leak into two days. */
export function eventCoversLocalDate(e: SchedEvent, day: string, dayStart: number, dayEnd: number): boolean {
  if (e.isAllDay) {
    const s = (e.start || "").slice(0, 10);
    if (!s) return false;
    const rawEnd = (e.end || "").slice(0, 10);
    const endExclusive = rawEnd && rawEnd > s ? rawEnd : addDays(s, 1);
    return s <= day && day < endExclusive;
  }
  const t0 = ms(e.start), t1 = ms(e.end);
  return (t0 >= dayStart && t0 <= dayEnd) || (t0 < dayStart && t1 > dayStart);
}

export function eventsOn<T extends SchedEvent>(events: T[], day: string, zone: string): T[] {
  const a = zoneDayStartMs(day, zone), b = zoneDayEndMs(day, zone);
  return events.filter((e) => eventCoversLocalDate(e, day, a, b)).sort((x, y) => ms(x.start) - ms(y.start));
}

/** Whole calendar days from one date to another (yyyy-mm-dd). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** The first event that starts on or after `fromDay` (an all-day event by
 *  its date, a timed one by its instant). */
export function nextEventFrom<T extends SchedEvent>(events: T[], fromDay: string, zone: string): { event: T; day: string } | null {
  const fromMs = zoneDayStartMs(fromDay, zone);
  let best: { event: T; day: string; key: number } | null = null;
  for (const e of events) {
    const day = e.isAllDay ? (e.start || "").slice(0, 10) : null;
    const key = e.isAllDay ? (day ? zoneDayStartMs(day, zone) : 0) : ms(e.start);
    if (!key) continue;
    if (e.isAllDay ? (day! < fromDay) : key < fromMs) continue;
    if (!best || key < best.key) best = { event: e, day: day ?? ymdOf(key, zone), key };
  }
  return best ? { event: best.event, day: best.day } : null;
}

function ymdOf(t: number, zone: string): string {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t)); }
  catch { return new Date(t).toISOString().slice(0, 10); }
}

/** "in 3 days" / "tomorrow" / "today". */
export function inDaysLabel(n: number): string {
  return n <= 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`;
}

export interface WeekHoliday { label: string; date: string }

export interface WeekItem { day: string; kind: "holiday" | "tdyEnd"; label: string }

/** This week's notes: host-nation holidays and the TDY's last day, inside
 *  the 7 days from today. The TDY end only when it falls inside the week. */
export function weekItems(today: string, holidays: WeekHoliday[], country: string | null, tdyEnd: string | null): WeekItem[] {
  const last = addDays(today, 6);
  const out: WeekItem[] = [];
  for (const h of holidays) if (h.date >= today && h.date <= last) out.push({ day: h.date, kind: "holiday", label: `${h.label}${country ? ` (${country})` : ""} — public holiday` });
  if (tdyEnd && tdyEnd >= today && tdyEnd <= last) out.push({ day: tdyEnd, kind: "tdyEnd", label: "TDY ends — last day of the trip" });
  return out.sort((a, b) => a.day.localeCompare(b.day) || (a.kind === "tdyEnd" ? 1 : -1));
}

export interface WeekCell { day: string; weekday: string; date: number; events: number; holiday: string | null; tdyEnd: boolean; today: boolean }

/** Seven cells from today: weekday, date, how many events, a holiday, the TDY end. */
export function weekStrip(events: SchedEvent[], today: string, zone: string, holidays: WeekHoliday[], tdyEnd: string | null): WeekCell[] {
  const cells: WeekCell[] = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(today, i);
    const d = new Date(`${day}T12:00:00Z`);
    cells.push({
      day,
      weekday: d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
      date: d.getUTCDate(),
      events: eventsOn(events, day, zone).length,
      holiday: holidays.find((h) => h.date === day)?.label ?? null,
      tdyEnd: tdyEnd === day,
      today: i === 0,
    });
  }
  return cells;
}

/** "Sat 19 Dec" for a calendar date. */
export function dayLabel(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
}
