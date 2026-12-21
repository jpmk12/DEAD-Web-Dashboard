// Gathers the daily snapshot (server-only) from what the dashboard already
// computes — every read is a cached getter the app's own tabs use, each
// bounded so one slow surface becomes "UNAVAILABLE this pass", never a hang.
// No new upstream, and no model call: the morning brief, the threads, the
// Commander's Reads and the Economic Warfare Read are the ones already
// written (a base with no recent AI read gets the deterministic read, and
// the snapshot says which).
//
// Personal surfaces are not gathered at all: no family, household, email
// triage, tasks or documents. The calendar (work events) and the newsletter
// summaries are included by the operator's decision (2026-12-07).

import { readFile } from "fs/promises";
import path from "path";
import { getUserPrefs } from "./userPrefs";
import { getOeSnapshotFor } from "./oeContext";
import { getCommandBoardBounded } from "./commandsAssemble";
import { assembleSitrep } from "./sitrep";
import { sitrepBodyHtml } from "./sitrepExport";
import { fallbackCommanderRead } from "./limfac";
import { peekSitrepRead, peekMarketsRead } from "./readMemo";
import { getTrackingRegistry } from "./trackingOps";
import { getStationWx } from "./stationWx";
import { getWeatherThreats } from "./severeWeather";
import { getNoaaScales } from "./spaceSources";
import { spaceWeatherImpacts, spaceWxSentence } from "./spaceWeatherOps";
import { getTodaySessionAny, getLatestSession } from "./threadHistory";
import { getAllCachedSummaries } from "./newsletterCache";
import { getUpcomingEvents } from "./calendar";
import { getActiveTrip } from "./trips";
import { ensureTripTz } from "./timezoneLookup";
import { resolveZone, DEFAULT_ZONE } from "./effectiveZone";
import { todayInTz } from "./date";
import { eventsOn } from "./scheduleWeek";
import { getEconomicWarfare } from "./economicWarfareAssess";
import { getPostureMoves } from "./postureMovesAssemble";
import { chatterLine } from "./chatterLine";
import { getThemeReads } from "./themesAssemble";
import { themeLines } from "./themes";
import { getChokepointReads } from "./chokepointReads";
import { getLatestBriefingFor } from "./briefingCache";
import { splitMissionSummary } from "./oeBriefExport";
import { commandWxSummary } from "./commandWx";
import { snapshotMapSvg, type MapFeature, type MapPoint } from "./snapshotMap";
import { lunarNights, zoneForLongitude, hhmmZ } from "./moon";
import { ymdToJulian } from "./plannerTools";
import { AOR_LABELS, type Aor } from "./aor";
import { withTimeout } from "./withTimeout";
import type { CbPosture, FieldRow } from "./commandBoard";
import type { SnapshotInput, SnapshotSectionKey, SnapLed, SnapshotField } from "./snapshotExport";

const AOR_ORDER: Aor[] = ["CENTCOM", "EUCOM", "INDOPACOM", "AFRICOM", "SOUTHCOM", "NORTHCOM", "UNKNOWN"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const label = (a: string) => (AOR_LABELS as Record<string, string>)[a] ?? a;

let features: MapFeature[] | null = null;
async function borders(): Promise<MapFeature[] | null> {
  if (features) return features;
  try {
    const raw = await readFile(path.join(process.cwd(), "public", "geo", "countries-110m.json"), "utf8");
    features = (JSON.parse(raw) as { features: MapFeature[] }).features;
    return features;
  } catch { return null; }
}

const sevLed = (s: string | null | undefined): SnapLed => (s === "red" ? "r" : s === "amber" ? "a" : s === "green" ? "g" : "u");
const ledRank: Record<SnapLed, number> = { g: 0, u: 1, a: 2, r: 3 };
const worse = (a: SnapLed, b: SnapLed): SnapLed => (ledRank[b] > ledRank[a] ? b : a);

function zoneParts(ms: number, zone: string): { ymd: string; day: string; hm: string; abbr: string } {
  try {
    const f = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short" });
    const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return { ymd: `${p.year}-${p.month}-${p.day}`, day: `${p.weekday} ${p.day}`, hm: `${p.hour}${p.minute}`, abbr: p.timeZoneName ?? zone };
  } catch {
    const d = new Date(ms);
    return { ymd: d.toISOString().slice(0, 10), day: `${DAY[d.getUTCDay()]} ${d.toISOString().slice(8, 10)}`, hm: d.toISOString().slice(11, 16).replace(":", ""), abbr: "UTC" };
  }
}

export interface AssembleOptions {
  email: string;
  sections: SnapshotSectionKey[];
  /** The signed-in user's Google token — the calendar is read with it; absent → calendar UNAVAILABLE. */
  accessToken?: string | null;
}

export async function assembleSnapshot(o: AssembleOptions): Promise<SnapshotInput> {
  const now = Date.now();
  const want = new Set(o.sections);
  const prefs = await withTimeout(getUserPrefs(o.email), 8_000);
  const bases = prefs?.sitrepBases ?? [];

  const [oe, cb, registry, brief, threadsToday, newsletters, events, ew, moves, themes, straits, scales, geo] = await Promise.all([
    withTimeout(getOeSnapshotFor(o.email, 15_000), 18_000),
    withTimeout(getCommandBoardBounded(o.email, { maxWaitMs: 20_000, writeLook: false }), 24_000),
    withTimeout(getTrackingRegistry(), 12_000),
    withTimeout(getLatestBriefingFor(o.email), 6_000),
    want.has("news") ? withTimeout(getTodaySessionAny(), 6_000) : Promise.resolve(null),
    want.has("newsletters") ? withTimeout(getAllCachedSummaries(o.email), 6_000) : Promise.resolve(null),
    want.has("calendar") && o.accessToken ? withTimeout(getUpcomingEvents(o.accessToken, o.email), 12_000) : Promise.resolve(null),
    want.has("economy") ? withTimeout(getEconomicWarfare({ maxWaitMs: 12_000 }), 15_000) : Promise.resolve(null),
    want.has("osint") ? withTimeout(getPostureMoves(8_000), 10_000) : Promise.resolve(null),
    want.has("osint") ? withTimeout(getThemeReads({ maxWaitMs: 6_000 }), 8_000) : Promise.resolve(null),
    want.has("osint") ? withTimeout(getChokepointReads(), 15_000) : Promise.resolve(null),
    want.has("weather") ? withTimeout(getNoaaScales(), 10_000) : Promise.resolve(null),
    want.has("map") ? borders() : Promise.resolve(null),
  ]);
  // A board that errored, or a pending STUB (no previous picture to show — no
  // rows, no functional rows, not the quick tier), is UNAVAILABLE: rendering
  // its empty rows would read as "nothing needs you".
  const cbStub = !!cb && !!cb.pending && !cb.partial && !cb.functional && cb.board.rows.length === 0;
  const cbOk = cb && !cb.error && !cbStub ? cb : null;
  const board = cbOk?.board ?? null;

  // ── SITREPs: one assembly per base (deduped and cached in lib/sitrep) ──
  const sitreps: SnapshotInput["sitreps"] = [];
  const sitrepsUnavailable: string[] = [];
  if (want.has("airfields") && bases.length) {
    const payloads = await Promise.all(bases.map((b) => withTimeout(assembleSitrep(b), 30_000)));
    payloads.forEach((p, k) => {
      const b = bases[k];
      if (!p) { sitrepsUnavailable.push(b.icao); return; }
      const memo = peekSitrepRead(b.icao);
      const read = memo ?? fallbackCommanderRead(p.mission, b.icao);
      sitreps.push({ icao: b.icao, label: b.label, html: sitrepBodyHtml(p, read), read: memo ? "ai" : "deterministic" });
    });
  }

  // ── Airfields: your fields first, then every field the board holds ──
  const fieldRows: FieldRow[] = [];
  if (board) {
    const seen = new Set<string>();
    const push = (f: FieldRow) => { if (f.icao && !seen.has(f.icao)) { seen.add(f.icao); fieldRows.push(f); } };
    board.myFields.forEach(push);
    for (const d of Object.values(board.details)) for (const c of d.countries) for (const f of c.fields) if (f.hasSitrep || f.role || f.star) push(f);
  }
  const fields: SnapshotField[] | null = board ? fieldRows.map((f) => ({
    icao: f.icao, label: f.label, role: f.role, star: f.star, country: f.country, aor: f.aor,
    leds: f.sitrep ? { ...f.sitrep.status } : null,
    driver: f.sitrep?.driver || f.posture?.topDriver || "",
  })) : null;

  // ── Posture counts ──
  const posture = oe?.force ? oe.force.reduce((acc, r) => {
    const k = r.composite === "red" ? "red" : r.composite === "amber" ? "amber" : r.composite === "green" ? "green" : "unknown";
    acc[k]++; return acc;
  }, { red: 0, amber: 0, green: 0, unknown: 0 }) : null;

  // ── Commands, boards, events, functional ──
  const commands: SnapshotInput["commands"] = board ? board.rows.filter((r) => !r.quiet || r.star).map((r) => {
    let tone: SnapLed = "g";
    if (r.iw) tone = worse(tone, r.iw.level === "alert" ? "r" : r.iw.level === "warning" ? "a" : "g");
    tone = worse(tone, r.posture.red ? "r" : r.posture.amber ? "a" : r.posture.unknown && !r.posture.green ? "u" : "g");
    tone = worse(tone, r.bases.red ? "r" : r.bases.amber ? "a" : "g");
    return {
      label: r.label, tone, why: r.why, events: r.events.total,
      iw: r.iw ? `${r.iw.level.toUpperCase()}${r.iw.learning ? " (learning)" : ""} · ${r.iw.trajectory}` : null,
      posture: r.posture.watched ? `${r.posture.red} red · ${r.posture.amber} amber · ${r.posture.unknown} UNK of ${r.posture.watched}` : "nothing watched",
      demand: r.demand ? `${r.demand.direction.toUpperCase()} (${r.demand.confidence})` : null,
    };
  }) : null;
  const boardList: SnapshotInput["boards"] = board ? (() => {
    const seen = new Set<string>();
    const out: NonNullable<SnapshotInput["boards"]> = [];
    for (const d of Object.values(board.details)) for (const b of d.boards) if (!seen.has(b.problemId)) {
      seen.add(b.problemId);
      out.push({ label: b.label, level: b.level, trajectory: b.trajectory, anomaly: b.anomaly, learning: b.learning, drivers: b.drivers });
    }
    const rank: Record<string, number> = { alert: 3, warning: 2, watch: 1, calm: 0 };
    return out.sort((a, b) => (rank[b.level] ?? 0) - (rank[a.level] ?? 0));
  })() : null;
  const allEvents = board ? Object.values(board.details).flatMap((d) => d.events) : [];
  const eventRows: SnapshotInput["events"] = board ? allEvents
    .slice().sort((a, b) => ({ red: 0, amber: 1, sky: 2 }[a.severity] - { red: 0, amber: 1, sky: 2 }[b.severity]) || (Date.parse(b.timeISO ?? "") || 0) - (Date.parse(a.timeISO ?? "") || 0))
    .map((e) => ({ title: e.title, kind: e.kind, severity: e.severity, aor: e.aor, when: e.timeISO ? e.timeISO.slice(0, 10) : null })) : null;
  const functional: SnapshotInput["functional"] = cbOk?.functional ? cbOk.functional.map((f) => ({
    label: f.label, tone: f.worst, why: f.why, cells: f.cells.map((c) => ({ label: c.label, tone: c.led, text: c.text })),
  })) : null;

  // ── Weather by command ──
  let weather: SnapshotInput["weather"] = null;
  let threats: SnapshotInput["threats"] = null;
  let stationsOk = false;
  if (want.has("weather") && registry) {
    const afs = registry.airfields.filter((a) => a.icao);
    const points = afs.filter((a) => a.lat || a.lon).map((a) => ({ label: a.icao, lat: a.lat, lon: a.lon }));
    const [st, wt] = await Promise.all([
      withTimeout(getStationWx(afs.map((a) => a.icao), { xwind: true }), 20_000),
      withTimeout(getWeatherThreats(points), 20_000),
    ]);
    stationsOk = !!st?.ok;
    const hazards = wt?.hazards ?? [];
    weather = AOR_ORDER.filter((aor) => afs.some((a) => a.aor === aor)).map((aor) => {
      const rows = afs.filter((a) => a.aor === aor);
      const summary = commandWxSummary(
        rows.map((a) => ({ icao: a.icao, country: a.country, wx: st?.stations[a.icao], hazard: hazards.find((h) => h.label === a.icao) ?? null })),
        registry.countries.filter((c) => c.aor === aor).map((c) => c.country),
        now,
      );
      return {
        aor, label: label(aor), summary,
        fields: rows.map((a) => ({ icao: a.icao, cat: st?.stations[a.icao]?.metar?.flightCategory ?? "UNKNOWN", metar: st?.stations[a.icao]?.metar?.raw ?? null, taf: st?.stations[a.icao]?.taf?.raw ?? null })),
      };
    });
    if (wt) {
      threats = [
        ...wt.threats.slice(0, 10).map((t) => `${t.event} — ${t.locations.join(", ")}${t.expires ? ` (until ${t.expires.slice(0, 16).replace("T", " ")})` : ""}`),
        ...wt.tropical.slice(0, 5).map((t) => `${t.category} ${t.name}${t.intensityKt ? ` — ${t.intensityKt} kt` : ""}`),
        ...wt.disasters.filter((d) => d.severity === "red").slice(0, 8).map((d) => `${d.title}${d.country ? ` — ${d.country}` : ""}`),
      ];
    }
  }
  const spaceWx = scales ? (() => { const s = spaceWxSentence(scales, spaceWeatherImpacts(scales, { polar: null })); return `${s.lead} ${s.detail}`; })() : null;

  // ── Map ──
  let map: string | null = null;
  if (geo && board) {
    const postures: CbPosture[] = [];
    for (const d of Object.values(board.details)) for (const c of d.countries) {
      if (c.posture) postures.push(c.posture);
      for (const f of c.fields) if (f.posture) postures.push(f.posture);
    }
    const coords = new Map((registry?.airfields ?? []).filter((a) => a.icao).map((a) => [a.icao, a]));
    const points: MapPoint[] = [];
    for (const f of fields ?? []) {
      const a = coords.get(f.icao) ?? bases.find((b) => b.icao === f.icao);
      if (!a) continue;
      const tone = f.leds ? (Object.values(f.leds) as SnapLed[]).reduce(worse, "g" as SnapLed) : "u";
      points.push({ lat: a.lat, lon: a.lon, label: f.icao, kind: "field", tone });
    }
    for (const e of allEvents) if (e.lat != null && e.lon != null) points.push({ lat: e.lat, lon: e.lon, label: e.title, kind: "event", tone: e.severity === "red" ? "r" : e.severity === "amber" ? "a" : "s" });
    map = snapshotMapSvg({ features: geo, postures, points });
  }

  // ── News ──
  let threads: SnapshotInput["threads"] = null;
  if (want.has("news")) {
    if (threadsToday) threads = { date: threadsToday.generatedAt.slice(0, 10), throughLine: threadsToday.result.throughLine ?? null, threads: threadsToday.result.threads.map((t) => ({ label: t.label, trend: t.trend, headline: t.headline, summary: t.summary, amc: t.amc ?? null, sources: t.sources ?? [] })) };
    else {
      const last = await withTimeout(getLatestSession(), 6_000);
      if (last) threads = { date: last.date, throughLine: last.throughLine ?? null, threads: last.threads.map((t) => ({ label: t.label, trend: t.trend, headline: t.headline, summary: t.summary, amc: t.amc ?? null, sources: t.sources ?? [] })) };
    }
  }
  const nlRows: SnapshotInput["newsletters"] = newsletters ? newsletters
    .filter((n) => now - (Date.parse(n.date) || 0) <= 36 * 3_600_000 && n.bullets.length)
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
    .slice(0, 25)
    .map((n) => ({ source: n.source.toUpperCase(), subject: n.subject, bullets: n.bullets, date: n.date ? n.date.slice(0, 10) : null })) : null;

  // ── Calendar: today and tomorrow in the user's zone ──
  // The WORK calendar only (review 2026-12-21): the account's own primary
  // calendar. Shared family calendars, subscriptions and other people's
  // calendars the account can see are left out — family information is
  // never in the snapshot. The day is the EFFECTIVE zone's (an active TDY
  // wins over the saved pref, the brief's own rule), and an event spanning
  // several days is listed on each day it covers.
  let calendar: SnapshotInput["calendar"] = null;
  if (events) {
    const me = o.email.toLowerCase();
    const work = events.filter((e) => !e.calendarId || e.calendarId === "primary" || e.calendarId.toLowerCase() === me);
    const trip = await withTimeout(getActiveTrip(o.email, todayInTz(prefs?.timezone || DEFAULT_ZONE)), 4_000);
    const tripTz = trip ? await withTimeout(ensureTripTz(o.email, trip), 4_000) : null;
    const zone = resolveZone({ mode: prefs?.timezoneMode, pref: prefs?.timezone, device: null, trip: tripTz ?? null }).zone;
    const today = zoneParts(now, zone).ymd;
    const days = [today, zoneParts(now + 86_400_000, zone).ymd === today ? zoneParts(now + 2 * 86_400_000, zone).ymd : zoneParts(now + 86_400_000, zone).ymd];
    calendar = days.flatMap((ymd) => eventsOn(work, ymd, zone).map((e) => {
      const day = zoneParts(Date.parse(`${ymd}T12:00:00Z`), "UTC").day;
      if (e.isAllDay) return { day, time: "all day", title: e.title, location: e.location ?? null };
      const st = Date.parse(e.start);
      const z = zoneParts(st, zone);
      const time = z.ymd === ymd ? `${z.hm} ${z.abbr}` : `continues (from ${z.day} ${z.hm} ${z.abbr})`;
      return { day, time, title: e.title, location: e.location ?? null };
    })).slice(0, 30);
  }

  // ── Economy ──
  let economy: SnapshotInput["economy"] = null;
  if (ew && (ew.actors.length || !ew.pending)) {
    const memo = peekMarketsRead();
    economy = {
      read: memo?.read ?? null, fallback: !!memo?.fallback,
      calls: memo?.actors ?? [],
      actors: ew.actors.map((a) => ({ label: a.actor.label, level: a.assessment.level, why: a.assessment.drivers.slice(0, 2).map((d) => d.description).join(" · ") || "no own move in the window" })),
      energy: ew.energy.filter((e) => e.price != null).map((e) => `${e.label} ${e.price!.toFixed(2)}${e.changePct != null ? ` (${e.changePct >= 0 ? "+" : ""}${e.changePct.toFixed(1)}%)` : ""}`),
    };
  }

  // ── OSINT movement + straits ──
  const movement: SnapshotInput["movement"] = moves || themes ? {
    moves: (moves?.moves ?? []).slice(0, 10).map((m) => `${m.actor} ${m.kind} → ${label(m.aor)} — ${m.headline} (${m.sources} source${m.sources === 1 ? "" : "s"}${m.corroborated ? ", corroborated" : ""})`),
    chatter: (moves?.chatter ?? []).slice(0, 4).map((c) => chatterLine(c)),
    themes: themes ? themeLines(themes.reads, 5) : [],
  } : null;
  const straitRows: SnapshotInput["straits"] = straits ? straits.signals.map((s) => ({
    name: s.name,
    tone: s.acts > 0 ? "r" : s.threats > 0 ? "a" : s.analysis >= 2 || s.events.length >= 3 ? "u" : "g",
    line: s.line ?? "no reporting — absence of signal, not calm",
  })) : null;

  // ── Reference ──
  let reference: SnapshotInput["reference"] = null;
  if (want.has("reference")) {
    const hub = registry?.airfields.find((a) => a.own === "hub" && (a.lat || a.lon)) ?? registry?.airfields.find((a) => a.lat || a.lon) ?? null;
    const lunar = hub ? [{
      place: hub.icao || hub.label,
      rows: lunarNights(hub.lat, hub.lon, zoneForLongitude(hub.lon), new Date(now).toISOString().slice(0, 10), 7).map((n) => ({
        date: n.date, illum: n.illumPct, eent: n.eent ? hhmmZ(n.eent) : "—", bmnt: n.bmnt ? hhmmZ(n.bmnt) : "—",
        dark: n.darkH != null ? `${n.darkH} h` : "polar", moonFree: n.moonFreeDarkH != null ? `${n.moonFreeDarkH} h` : "—",
      })),
    }] : [];
    const days = Array.from({ length: 7 }, (_, k) => {
      const d = new Date(now + k * 86_400_000);
      const ymd = d.toISOString().slice(0, 10);
      const jd = ymdToJulian(ymd);
      return { date: ymd, weekday: DAY[d.getUTCDay()], jd: jd?.label ?? "—", yyddd: jd?.yyddd ?? "—" };
    });
    reference = { lunar, days };
  }

  const sources: SnapshotInput["sources"] = [
    { name: "OE snapshot (posture, alerts, demand, lines)", ok: !!oe },
    { name: "Command board", ok: !!board, note: cb?.partial ? "partial" : undefined },
    ...(want.has("airfields") ? [{ name: "SITREPs", ok: sitrepsUnavailable.length === 0, note: `${sitreps.length} of ${bases.length}` }] : []),
    ...(want.has("weather") ? [{ name: "METAR / TAF (AWC)", ok: stationsOk }, { name: "Weather threats", ok: threats !== null }, { name: "Space weather (SWPC)", ok: !!scales?.live }] : []),
    ...(want.has("news") ? [{ name: "News threads", ok: !!threads }] : []),
    ...(want.has("newsletters") ? [{ name: "Newsletter summaries", ok: nlRows !== null }] : []),
    ...(want.has("calendar") ? [{ name: "Calendar", ok: calendar !== null, note: o.accessToken ? undefined : "needs your Google sign-in" }] : []),
    ...(want.has("economy") ? [{ name: "Economic warfare board", ok: !!economy }] : []),
    ...(want.has("osint") ? [{ name: "Posture moves & themes", ok: !!movement }, { name: "Chokepoint reads", ok: !!straitRows }] : []),
    ...(want.has("map") ? [{ name: "Map borders", ok: !!map }] : []),
  ];

  return {
    atISO: new Date(now).toISOString(),
    preparedBy: o.email,
    ao: splitMissionSummary(prefs?.missionSummary),
    sections: o.sections,
    posture,
    brief: brief ? {
      headline: brief.briefing.headline, keyDevelopments: brief.briefing.keyDevelopments ?? [], focus: brief.briefing.suggestedFocus ?? [],
      topStories: brief.briefing.topStories ?? [], generatedAt: brief.generatedAt ? new Date(brief.generatedAt).toISOString() : null,
    } : null,
    changes: oe?.delta ?? null,
    alerts: oe?.alerts ?? null,
    primer: cbOk?.primer && !cb?.partial ? { items: cbOk.primer.items.map((p) => ({ tone: p.tone, subject: p.subject, text: p.text, note: p.note })), footer: cbOk.primer.footer } : null,
    commands, boards: boardList, events: eventRows, functional, movement, straits: straitRows,
    fields, sitreps, sitrepsUnavailable,
    lines: oe?.lines ? oe.lines.rows : null,
    demand: oe?.demand ?? null,
    demandSkill: oe?.demandSkill ?? null,
    crew: oe?.crew ? { headline: oe.crew.headline, mismatches: oe.crew.mismatches, stale: oe.crew.stale, declared: oe.crew.declared } : null,
    weather, spaceWx, threats, map, threads,
    newsletters: nlRows, calendar, economy, reference, sources,
  };
}
