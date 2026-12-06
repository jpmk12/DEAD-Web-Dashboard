// Command weather summary (Weather tab, "My airfields by combatant command").
//
// PURE, client-safe, tested in tests/commandWx.test.ts. One summary per
// combatant command, rolled up from what the section already reads for each
// tracked airfield — the METAR now, the 24-h TAF (`tafTimeline`, the cards'
// own bar), the model's 30-h hazard flags and the favoured runway's
// crosswind. No model call, no new feed.
//
// Disciplines:
//  - A field reads UNKNOWN wherever nothing covers the hour (no METAR now,
//    past or without a TAF) — never VFR. The band says so in its own colour.
//  - The trend compares the command's weight below VFR now, at its worst
//    inside 24 h and at the end; counts in the sentence are fields below
//    VFR (MVFR or worse).
//  - Issues are RED only when observed now (METAR) or when the model hazard
//    is severe for that kind; a forecast is amber at most.
//  - Countries followed in the command with no tracked airfield are NAMED,
//    never forecast — a country-centre forecast would be a guess.

import type { FlightCategory, LocationHazard, StationWx, TafPeriod } from "./types";
import { tafTimeline } from "./sitrepSignals";
import { CAT_RANK } from "./aviationWx";
import { sameCountry } from "./countryNames";

export const BAND_HOURS = 24;
/** Gust (kt) in the METAR that is a major issue. Planning-grade. */
export const GUST_ISSUE_KT = 30;

export interface CommandWxField {
  icao: string;
  country: string;
  wx: StationWx | undefined;
  hazard: LocationHazard | null;
}

export type IssueKind = "ts" | "freezing" | "snow" | "dust" | "lowvis" | "gusts" | "xwind" | "temp";
export type IssueSource = "METAR" | "TAF" | "model";

export interface CommandWxIssue {
  kind: IssueKind;
  tone: "r" | "a";
  label: string;
  fields: string[];
  sources: IssueSource[];
  /** True when any contribution is observed now. */
  now: boolean;
  fromMs: number | null;
  toMs: number | null;
  /** "now" / "08–14Z" / "now–14Z" / "18Z →" — ready to print. */
  when: string;
}

export type TrendKind = "worsening" | "deteriorating" | "improving" | "steady" | "quiet" | "unknown";

export interface CommandWxSummary {
  /** One column per hour, each the fields' categories worst first. */
  band: FlightCategory[][];
  bandStartMs: number;
  trend: TrendKind;
  tone: "r" | "a" | "g" | "u";
  /** Bold lead of the sentence ("Worsening from 08Z"). */
  lead: string;
  /** The rest ("1 field below VFR now, 3 at worst 10–14Z, none by 06Z"). */
  detail: string;
  issues: CommandWxIssue[];
  fields: number;
  tafs: number;
  unknownNow: string[];
  newestObsMs: number | null;
  /** Countries followed in this command with no tracked airfield. */
  unread: string[];
}

const HOUR = 3600_000;
const zh = (ms: number) => `${String(new Date(ms).getUTCHours()).padStart(2, "0")}Z`;

// ─── per-field hourly category ────────────────────────────────────────────

/** The field's category for each of the next BAND_HOURS hours. Hour 0 is the
 *  METAR when there is one; every other hour is the TAF (TEMPO / PROB folded
 *  worst, as on the card); nothing covers → UNKNOWN. */
export function fieldHours(wx: StationWx | undefined, startMs: number, nowMs: number): FlightCategory[] {
  const segs = wx?.taf?.periods?.length ? tafTimeline(wx.taf.periods, nowMs, BAND_HOURS + 1) : [];
  const out: FlightCategory[] = [];
  for (let h = 0; h < BAND_HOURS; h++) {
    if (h === 0 && wx?.metar && wx.metar.flightCategory !== "UNKNOWN") { out.push(wx.metar.flightCategory); continue; }
    const t = Math.max(nowMs, startMs + h * HOUR + HOUR / 2);
    const s = segs.find((x) => x.fromMs <= t && t < x.toMs);
    out.push(s ? s.cat : "UNKNOWN");
  }
  return out;
}

const ORDER: FlightCategory[] = ["LIFR", "IFR", "MVFR", "UNKNOWN", "VFR"];
const weight = (c: FlightCategory) => Math.max(0, CAT_RANK[c]);

// ─── issues ───────────────────────────────────────────────────────────────

interface Hit { kind: IssueKind; tone: "r" | "a"; source: IssueSource; now: boolean; fromMs: number | null; toMs: number | null; gust?: number; xwind?: number; label?: string }

const RX: Record<"ts" | "freezing" | "snow" | "dust", RegExp> = {
  ts: /(^|\s|[-+]|VC)TS|thunder/i,
  freezing: /FZ(RA|DZ|FG)|(^|\s|[-+])PL\b|freezing|ice pellets/i,
  snow: /(^|\s|[-+]|SH|BL)SN|(^|\s|[-+])SG\b|snow/i,
  dust: /(^|\s|[-+]|BL|DR|VC)(DU|SA|SS|DS)\b|\bPO\b|dust|sand/i,
};
const LABEL: Record<IssueKind, string> = {
  ts: "Thunderstorms", freezing: "Freezing precipitation / fog", snow: "Snow",
  dust: "Blowing dust / sand", lowvis: "IFR or worse", gusts: "Gusts", xwind: "Crosswind", temp: "Temperature extreme",
};
const KIND_ORDER: IssueKind[] = ["ts", "freezing", "snow", "dust", "lowvis", "gusts", "xwind", "temp"];

function wxKinds(text: string): ("ts" | "freezing" | "snow" | "dust")[] {
  const t = text ?? "";
  if (!t.trim()) return [];
  return (["ts", "freezing", "snow", "dust"] as const).filter((k) => RX[k].test(t));
}

/** A heavy (+) code for the kind — +SN, +SS, +DS — earns red when observed. */
const heavy = (text: string, k: string) => k === "snow" ? /\+(SH)?SN/.test(text) : k === "dust" ? /\+(SS|DS)/.test(text) : false;

/** "Gusts 41 kt 14–18Z" → a window placed after now (the first occurrence
 *  of each hour at or after one hour ago). */
function flagWindow(flag: string, nowMs: number): { fromMs: number; toMs: number } | null {
  const m = flag.match(/\b(\d{2})(?:\s*[–-]\s*(\d{2}))?Z\b/);
  if (!m) return null;
  const at = (hh: number, after: number) => {
    const d = new Date(after); d.setUTCMinutes(0, 0, 0); d.setUTCHours(hh);
    let t = d.getTime();
    while (t < after) t += 24 * HOUR;
    return t;
  };
  const from = at(Number(m[1]), nowMs - HOUR);
  const to = m[2] ? at(Number(m[2]), from) + HOUR : from + HOUR;
  return { fromMs: from, toMs: to };
}

function fieldHits(f: CommandWxField, nowMs: number): Hit[] {
  const hits: Hit[] = [];
  const m = f.wx?.metar ?? null;
  if (m) {
    const text = `${m.wxRaw ?? ""} ${m.weather ?? ""}`;
    for (const k of wxKinds(text)) {
      const red = k === "ts" || k === "freezing" || heavy(m.wxRaw ?? "", k);
      hits.push({ kind: k, tone: red ? "r" : "a", source: "METAR", now: true, fromMs: null, toMs: null });
    }
    if (CAT_RANK[m.flightCategory] >= 2) hits.push({ kind: "lowvis", tone: "r", source: "METAR", now: true, fromMs: null, toMs: null, label: m.flightCategory });
    if (m.windGustKt != null && m.windGustKt >= GUST_ISSUE_KT) hits.push({ kind: "gusts", tone: "a", source: "METAR", now: true, fromMs: null, toMs: null, gust: m.windGustKt });
  }
  const x = f.wx?.xwind;
  if (x && (x.flag === "a" || x.flag === "r")) hits.push({ kind: "xwind", tone: x.flag, source: "METAR", now: true, fromMs: null, toMs: null, xwind: Math.max(x.crossKt, x.gustCrossKt ?? 0), label: x.ident });

  const end = nowMs + BAND_HOURS * HOUR;
  for (const p of (f.wx?.taf?.periods ?? []) as TafPeriod[]) {
    const from = Date.parse(p.from), to = Date.parse(p.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= nowMs || from >= end) continue;
    const w = { fromMs: Math.max(from, nowMs), toMs: Math.min(to, end) };
    for (const k of wxKinds(p.wxRaw ?? p.summary ?? "")) hits.push({ kind: k, tone: "a", source: "TAF", now: false, ...w });
    if (CAT_RANK[p.flightCategory] >= 2) hits.push({ kind: "lowvis", tone: "a", source: "TAF", now: false, ...w });
    if (p.windGustKt != null && p.windGustKt >= GUST_ISSUE_KT) hits.push({ kind: "gusts", tone: "a", source: "TAF", now: false, ...w, gust: p.windGustKt });
  }

  const hz = f.hazard;
  if (hz) {
    const severe = hz.severity === "severe";
    for (const flag of hz.flags) {
      const w = flagWindow(flag, nowMs);
      const base = { source: "model" as const, now: false, fromMs: w?.fromMs ?? null, toMs: w?.toMs ?? null };
      const g = flag.match(/^Gusts\s+(\d+)/i);
      if (g) { const kt = Number(g[1]); hits.push({ kind: "gusts", tone: kt >= 50 ? "r" : "a", gust: kt, ...base }); continue; }
      if (/^LIFR vis/i.test(flag)) { hits.push({ kind: "lowvis", tone: "r", ...base }); continue; }
      if (/^IFR vis/i.test(flag)) { hits.push({ kind: "lowvis", tone: "a", ...base }); continue; }
      if (/^Thunder/i.test(flag)) {
        const explained = hz.flags.some((o) => /^LIFR vis/i.test(o) || Number(o.match(/^Gusts\s+(\d+)/i)?.[1] ?? 0) >= 50);
        hits.push({ kind: "ts", tone: severe && !explained ? "r" : "a", ...base }); continue;
      }
      if (/^Snow\/ice/i.test(flag)) { hits.push({ kind: "snow", tone: "a", ...base }); continue; }
      if (/^Extreme (heat|cold)/i.test(flag)) { hits.push({ kind: "temp", tone: "a", ...base, label: flag }); continue; }
    }
  }
  return hits;
}

function whenText(now: boolean, fromMs: number | null, toMs: number | null, horizonEnd: number): string {
  if (fromMs == null || toMs == null) return now ? "now" : "";
  const to = toMs >= horizonEnd ? "→" : zh(toMs);
  if (now) return to === "→" ? "now →" : `now–${to}`;
  return to === "→" ? `${zh(fromMs)} →` : `${zh(fromMs)}–${to}`;
}

export function mergeIssues(fields: CommandWxField[], nowMs: number): CommandWxIssue[] {
  const horizonEnd = nowMs + BAND_HOURS * HOUR;
  const by = new Map<IssueKind, { hits: Hit[]; fields: Set<string> }>();
  for (const f of fields) {
    for (const h of fieldHits(f, nowMs)) {
      if (!by.has(h.kind)) by.set(h.kind, { hits: [], fields: new Set() });
      const e = by.get(h.kind)!;
      e.hits.push(h); e.fields.add(f.icao);
    }
  }
  const out: CommandWxIssue[] = [];
  for (const kind of KIND_ORDER) {
    const e = by.get(kind);
    if (!e) continue;
    const tone: "r" | "a" = e.hits.some((h) => h.tone === "r") ? "r" : "a";
    const now = e.hits.some((h) => h.now);
    const timed = e.hits.filter((h) => h.fromMs != null && h.toMs != null);
    const fromMs = now ? (timed.length ? nowMs : null) : timed.length ? Math.min(...timed.map((h) => h.fromMs!)) : null;
    const toMs = timed.length ? Math.max(...timed.map((h) => h.toMs!)) : null;
    const sources = (["METAR", "TAF", "model"] as IssueSource[]).filter((s) => e.hits.some((h) => h.source === s));
    let label = LABEL[kind];
    const gusts = e.hits.map((h) => h.gust).filter((g): g is number => g != null);
    if (kind === "gusts" && gusts.length) {
      const lo = Math.min(...gusts), hi = Math.max(...gusts);
      label = lo === hi ? `Gusts ${hi} kt` : `Gusts ${lo}–${hi} kt`;
    }
    const xw = e.hits.map((h) => h.xwind).filter((g): g is number => g != null);
    if (kind === "xwind" && xw.length) label = `Crosswind to ${Math.max(...xw)} kt on the favoured runway`;
    if (kind === "lowvis") {
      const lifr = e.hits.some((h) => h.label === "LIFR");
      label = now ? `${lifr ? "LIFR" : "IFR"} now${timed.length ? " and in the forecast" : ""}` : "IFR or worse in the forecast";
    }
    if (kind === "temp") label = e.hits.map((h) => h.label).filter(Boolean)[0] ?? LABEL.temp;
    out.push({ kind, tone, label, fields: [...e.fields].sort(), sources, now, fromMs, toMs, when: whenText(now, fromMs, toMs, horizonEnd) });
  }
  // Red first, then the declared kind order (already in it).
  return out.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "r" ? -1 : 1));
}

// ─── the summary ──────────────────────────────────────────────────────────

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function commandWxSummary(fields: CommandWxField[], countries: string[], nowMs: number): CommandWxSummary {
  const startMs = Math.floor(nowMs / HOUR) * HOUR;
  const hours = fields.map((f) => fieldHours(f.wx, startMs, nowMs));
  const band: FlightCategory[][] = [];
  const below: number[] = [], score: number[] = [], known: number[] = [];
  for (let h = 0; h < BAND_HOURS; h++) {
    const col = hours.map((r) => r[h]).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
    band.push(col);
    below.push(col.filter((c) => CAT_RANK[c] >= 1).length);
    score.push(col.reduce((s, c) => s + weight(c), 0));
    known.push(col.filter((c) => c !== "UNKNOWN").length);
  }
  const unknownNow = fields.filter((_, i) => hours[i][0] === "UNKNOWN").map((f) => f.icao);
  const tafs = fields.filter((f) => (f.wx?.taf?.periods?.length ?? 0) > 0).length;
  const obs = fields.map((f) => Date.parse(f.wx?.metar?.observedAt ?? "")).filter(Number.isFinite);
  const newestObsMs = obs.length ? Math.max(...obs) : null;

  const followed = new Set<string>();
  for (const c of countries) if (c && !fields.some((f) => sameCountry(f.country, c))) followed.add(c);
  const unread = [...followed];

  const issues = mergeIssues(fields, nowMs);
  const hourAt = (h: number) => zh(startMs + h * HOUR);

  // The last hour some field is still known — trend reads stop there.
  let last = BAND_HOURS - 1;
  while (last > 0 && known[last] === 0) last--;

  let trend: TrendKind, tone: CommandWxSummary["tone"], lead: string, detail: string;
  const unkNote = unknownNow.length
    ? ` ${unknownNow.join(", ")} ${unknownNow.length === 1 ? "has" : "have"} no observation — UNKNOWN, not VFR.`
    : "";
  if (fields.length === 0 || known.every((k) => k === 0)) {
    trend = "unknown"; tone = "u"; lead = "UNKNOWN";
    detail = fields.length === 0 ? "no airfield tracked here." : "no field is reporting and no TAF covers the next 24 h.";
    return { band, bandStartMs: startMs, trend, tone, lead, detail, issues, fields: fields.length, tafs, unknownNow, newestObsMs, unread };
  }
  const s0 = score[0];
  let peakH = 0;
  for (let h = 0; h <= last; h++) if (score[h] > score[peakH]) peakH = h;
  let peakEnd = peakH;
  while (peakEnd + 1 <= last && score[peakEnd + 1] === score[peakH]) peakEnd++;
  let minH = 0;
  for (let h = 0; h <= last; h++) if (score[h] < score[minH]) minH = h;
  const bNow = below[0], bPeak = below[peakH], bEnd = below[last];
  const worstEnd = band[last].some((c) => CAT_RANK[c] >= 2);
  const peakWindow = peakH === peakEnd ? hourAt(peakH) : `${hourAt(peakH).slice(0, 2)}–${zh(startMs + (peakEnd + 1) * HOUR)}`;
  const endAt = last + 1 >= BAND_HOURS ? `${hourAt(last + 1)} (+24 h)` : hourAt(last + 1);

  if (score[peakH] > s0) {
    // Worse ahead. Does it come back down inside the window?
    let easeH = -1;
    for (let h = peakEnd + 1; h <= last; h++) if (score[h] < score[peakH]) { easeH = h; break; }
    if (easeH >= 0) {
      trend = "worsening"; tone = "a";
      lead = `Worsening from ${hourAt(firstRise(score, s0))}`;
      detail = `${plural(bNow, "field")} below VFR now, ${bPeak} at worst ${peakWindow}, ${bEnd === 0 ? "none" : bEnd} by ${endAt}.`;
    } else {
      trend = "deteriorating"; tone = worstEnd ? "r" : "a";
      lead = `Deteriorating from ${hourAt(firstRise(score, s0))}`;
      detail = `${plural(bNow, "field")} below VFR now, ${bPeak} from ${hourAt(peakH)} through the end of the TAF.`;
    }
  } else if (score[minH] < s0) {
    trend = "improving"; tone = "g";
    let byH = minH;
    while (byH > 0 && score[byH - 1] === score[minH]) byH--;
    lead = `Improving by ${hourAt(byH)}`;
    // Worse again later in the window? Name the rise and its hours.
    let reH = -1;
    for (let h = byH + 1; h <= last; h++) if (score[h] > score[minH] && (reH < 0 || score[h] > score[reH])) reH = h;
    let again = ".";
    if (reH >= 0) {
      let a = reH, b = reH;
      while (a - 1 > byH && score[a - 1] > score[minH]) a--;
      while (b + 1 <= last && score[b + 1] > score[minH]) b++;
      again = b >= last
        ? `; worse again from ${hourAt(a)}, ${below[reH]} below VFR.`
        : `; ${below[reH]} below VFR again ${hourAt(a).slice(0, 2)}–${zh(startMs + (b + 1) * HOUR)}.`;
    }
    detail = `${plural(bNow, "field")} below VFR now, ${below[byH] === 0 ? "none" : below[byH]} by ${hourAt(byH)}${again}`;
  } else if (s0 === 0) {
    trend = "quiet"; tone = "g";
    lead = "Steady and quiet";
    const vfr = fields.length - unknownNow.length;
    detail = `${vfr === fields.length ? `all ${plural(vfr, "field")}` : plural(vfr, "field")} VFR through the TAF.`;
  } else {
    trend = "steady"; tone = band[0].some((c) => CAT_RANK[c] >= 2) ? "r" : "a";
    lead = "Steady";
    detail = `${plural(bNow, "field")} below VFR now and through ${endAt}.`;
  }
  detail += unkNote;
  return { band, bandStartMs: startMs, trend, tone, lead, detail, issues, fields: fields.length, tafs, unknownNow, newestObsMs, unread };
}

function firstRise(score: number[], s0: number): number {
  for (let h = 1; h < score.length; h++) if (score[h] > s0) return h;
  return 0;
}
