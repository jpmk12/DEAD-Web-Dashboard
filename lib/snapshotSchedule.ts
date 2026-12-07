// When the daily snapshot is due (PURE, client-safe, tested in
// tests/snapshotSchedule.test.ts).
//
// A send time is a wall clock in a named zone ("05:30" in UTC by default —
// 0530Z). The DAY is the calendar day in that zone, so a schedule in
// America/New_York follows its own daylight-saving changes. Nothing here
// fetches or stores: the scheduler passes the stored state in and gets back
// whether to send now, and why not.
//
// Rules:
//  - Not due before the day's scheduled instant.
//  - Once a day: a day that already sent is done.
//  - A failed attempt is retried after AUTO_RETRY_GAP_MS, up to
//    AUTO_MAX_TRIES attempts that day; then the day is given up (the log
//    says why) and tomorrow starts fresh.
//  - A send that happens more than LATE_AFTER_MS after its time is LATE and
//    says so in the subject — the dashboard was not woken in time.
//  - A day whose send never happened is not chased into the next day: the
//    next day's snapshot supersedes it.

import { resolveWall } from "./plannerTools";
import { isValidTz } from "./worldClocks";

export const DEFAULT_SEND_TIME = "05:30";
export const DEFAULT_SEND_ZONE = "UTC";
export const AUTO_MAX_TRIES = 3;
export const AUTO_RETRY_GAP_MS = 10 * 60_000;
export const LATE_AFTER_MS = 30 * 60_000;

export interface AutoState {
  enabled: boolean;
  time: string;
  zone: string;
  /** The day (in the schedule's zone) of the last attempt, yyyy-mm-dd. */
  day: string | null;
  ok: boolean;
  tries: number;
  attemptAt: number | null;
}

export interface ScheduleCheck {
  due: boolean;
  day: string;
  scheduledMs: number | null;
  late: boolean;
  lateMin: number;
  reason: "off" | "bad-time" | "not-yet" | "sent" | "gave-up" | "retry-wait" | "due" | "retry";
}

/** "5:30", "0530", "05:30" → "05:30"; anything else → null. */
export function sanitizeSendTime(raw: unknown): string | null {
  const m = /^(\d{1,2}):?(\d{2})$/.exec(String(raw ?? "").trim());
  if (!m) return null;
  const hh = Number(m[1]), mm = Number(m[2]);
  if (hh > 23 || mm > 59) return null;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

/** A zone the server can resolve; Z / Zulu / UTC / GMT all mean UTC. */
export function sanitizeSendZone(raw: unknown): string | null {
  const z = String(raw ?? "").trim();
  if (!z) return null;
  if (/^(z|zulu|utc|gmt|etc\/utc)$/i.test(z)) return "UTC";
  return isValidTz(z) ? z : null;
}

/** The calendar day (yyyy-mm-dd) of an instant in a zone. */
export function dayInZone(ms: number, zone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function scheduledFor(day: string, time: string, zone: string): number | null {
  return resolveWall(day, time, zone)?.ms ?? null;
}

export function scheduleCheck(nowMs: number, s: AutoState): ScheduleCheck {
  const day = dayInZone(nowMs, s.zone);
  const base = { day, late: false, lateMin: 0 };
  if (!s.enabled) return { ...base, due: false, scheduledMs: null, reason: "off" };
  const scheduledMs = scheduledFor(day, s.time, s.zone);
  if (scheduledMs == null) return { ...base, due: false, scheduledMs: null, reason: "bad-time" };
  if (nowMs < scheduledMs) return { ...base, due: false, scheduledMs, reason: "not-yet" };
  const lateMs = nowMs - scheduledMs;
  const late = lateMs > LATE_AFTER_MS;
  const lateMin = Math.round(lateMs / 60_000);
  if (s.day === day) {
    if (s.ok) return { day, due: false, scheduledMs, late, lateMin, reason: "sent" };
    if (s.tries >= AUTO_MAX_TRIES) return { day, due: false, scheduledMs, late, lateMin, reason: "gave-up" };
    if (s.attemptAt != null && nowMs - s.attemptAt < AUTO_RETRY_GAP_MS) return { day, due: false, scheduledMs, late, lateMin, reason: "retry-wait" };
    return { day, due: true, scheduledMs, late, lateMin, reason: "retry" };
  }
  return { day, due: true, scheduledMs, late, lateMin, reason: "due" };
}

/** The next instant the schedule fires (today's if still ahead, else tomorrow's). */
export function nextSendMs(nowMs: number, time: string, zone: string): number | null {
  const day = dayInZone(nowMs, zone);
  const today = scheduledFor(day, time, zone);
  if (today == null) return null;
  return today > nowMs ? today : scheduledFor(addDays(day, 1), time, zone);
}

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Tue 08 Dec 0530Z". */
export function zuluLabel(ms: number): string {
  const d = new Date(ms);
  return `${DAY[d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, "0")} ${MON[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, "0")}${String(d.getUTCMinutes()).padStart(2, "0")}Z`;
}

/** "Every day 05:30 UTC (0530Z) · next Tue 08 Dec 0530Z". */
export function scheduleLine(nowMs: number, time: string, zone: string): string {
  const next = nextSendMs(nowMs, time, zone);
  const where = zone === "UTC" ? "UTC" : zone;
  if (next == null) return `Every day ${time} ${where} — that time cannot be placed`;
  return `Every day ${time} ${where}${zone === "UTC" ? "" : ` (${zuluLabel(next).slice(-5)} on the next send)`} · next ${zuluLabel(next)}`;
}

/** The subject suffix for a late send. */
export function lateSuffix(check: Pick<ScheduleCheck, "late" | "scheduledMs">): string {
  if (!check.late || check.scheduledMs == null) return "";
  return ` · LATE (due ${zuluLabel(check.scheduledMs).slice(-5)})`;
}
