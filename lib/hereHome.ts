// The Here / Home cards on Glance (2026-12-21, Glance redesign phase 3) —
// PURE, client-safe, unit-tested. The cards answer two different questions:
// HERE "what is it like where I am" (sky, the field's category WITH what
// sets it, when that changes, sunset, the moon only when it matters, the
// next host-nation holiday) and HOME "is anything happening at home". Every
// helper says nothing rather than guess: no ceiling and no visibility → no
// driver, no prevailing TAF change → no "until", a dead alert feed → UNKNOWN.

import type { FlightCategory, TafPeriod } from "./types";

/** What sets a sub-VFR category: the ceiling or the visibility, whichever is
 *  the lower class (both when they tie). VFR / UNKNOWN → null. */
export function categoryDriver(cat: FlightCategory, ceilingFt: number | null | undefined, visMi: number | null | undefined): string | null {
  if (cat === "VFR" || cat === "UNKNOWN") return null;
  const ceilClass = ceilingFt == null ? 0 : ceilingFt < 500 ? 3 : ceilingFt < 1000 ? 2 : ceilingFt <= 3000 ? 1 : 0;
  const visClass = visMi == null ? 0 : visMi < 1 ? 3 : visMi < 3 ? 2 : visMi <= 5 ? 1 : 0;
  if (!ceilClass && !visClass) return null;
  const ceil = ceilingFt != null ? `ceiling ${ceilingFt.toLocaleString("en-US")} ft` : null;
  const vis = visMi != null ? `visibility ${visMi < 1 ? visMi.toFixed(2).replace(/0$/, "") : Number.isInteger(visMi) ? visMi : visMi.toFixed(1)} mi` : null;
  if (ceilClass === visClass) return [ceil, vis].filter(Boolean).join(" · ");
  return ceilClass > visClass ? ceil : vis;
}

const isOverlay = (p: TafPeriod) => /^(TEMPO|PROB)/i.test(p.changeType || "");

/** When the field's category next changes, by the TAF's PREVAILING periods
 *  (FM / BECMG / the base — a TEMPO is a risk, not a change). Starts from
 *  the category now (the METAR's); null when the TAF has nothing ahead that
 *  differs, or the category now is UNKNOWN. Looks `horizonH` ahead. */
export function tafNextChange(periods: TafPeriod[], nowMs: number, current: FlightCategory, horizonH = 24): { cat: FlightCategory; atISO: string } | null {
  if (current === "UNKNOWN") return null;
  const end = nowMs + horizonH * 3600_000;
  const prevailing = periods
    .filter((p) => !isOverlay(p) && p.flightCategory !== "UNKNOWN")
    .map((p) => ({ p, from: Date.parse(p.from) }))
    .filter((x) => Number.isFinite(x.from))
    .sort((a, b) => a.from - b.from);
  for (const { p, from } of prevailing) {
    if (from <= nowMs) continue;
    if (from > end) break;
    if (p.flightCategory !== current) return { cat: p.flightCategory, atISO: p.from };
  }
  return null;
}

/** "15Z" from an ISO instant. */
export function zHour(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${String(d.getUTCHours()).padStart(2, "0")}Z`;
}

/** "IFR until ~15Z, then MVFR" — the sentence the card prints. */
export function changeLine(current: FlightCategory, change: { cat: FlightCategory; atISO: string } | null): string | null {
  if (!change) return null;
  const at = zHour(change.atISO);
  return at ? `${current} until ~${at}, then ${change.cat}` : null;
}

/** "16:31" from Open-Meteo's local ISO ("2026-12-19T16:31"). */
export function localHhmm(localIso: string | null | undefined): string | null {
  if (!localIso) return null;
  const m = /T(\d{2}):(\d{2})/.exec(localIso);
  return m ? `${m[1]}:${m[2]}` : null;
}

export interface HolidayNote { label: string; date: string; daysUntil: number; active: boolean }

/** "Christmas Day Fri 25 is a public holiday in Germany" / "… today". The
 *  sentence never claims what is closed — that is the base's call. */
export function holidayLine(h: HolidayNote | null, country: string | null): string | null {
  if (!h) return null;
  const d = new Date(`${h.date}T12:00:00Z`);
  const day = Number.isNaN(d.getTime()) ? h.date : `${d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })} ${d.getUTCDate()}`;
  const where = country ? ` in ${country}` : "";
  if (h.active || h.daysUntil <= 0) return `${h.label} is a public holiday${where} today`;
  if (h.daysUntil === 1) return `${h.label} tomorrow (${day}) is a public holiday${where}`;
  return `${h.label} ${day} is a public holiday${where}`;
}

/** The home card's note: alerts by name, "no weather alerts" only when the
 *  feed answered, UNKNOWN when it did not, nothing for a place NWS does not
 *  cover (it is not asked). */
export function homeNote(alerts: { live: boolean; events: string[] } | null): string {
  if (!alerts) return "Nothing notable at home";
  if (!alerts.live) return "Weather alerts at home UNKNOWN — the NWS feed did not answer";
  if (!alerts.events.length) return "Nothing notable at home · no weather alerts";
  const uniq = Array.from(new Set(alerts.events));
  return `${uniq.slice(0, 2).join(" · ")}${uniq.length > 2 ? ` +${uniq.length - 2}` : ""} at home`;
}

/** Is a point inside the NWS's coverage (the 50 states, PR / USVI, Guam)?
 *  A coarse box test — the only question is whether to ask NWS at all. */
export function inNwsCoverage(lat: number, lon: number): boolean {
  const box = (a: number, b: number, c: number, d: number) => lat >= a && lat <= b && lon >= c && lon <= d;
  return box(24, 50, -125, -66) || box(51, 72, -170, -129) || box(18, 23, -161, -154) || box(17.5, 18.6, -67.5, -64.5) || box(13.2, 13.7, 144.6, 145);
}
