"use client";

import { useEffect, useState } from "react";
import { WeatherIcon, wmoIconId, WEATHER_ICON_LABEL } from "@/lib/weatherIcon";
import type { HereWeather } from "@/app/api/weather/here/route";
import { changeLine, localHhmm, holidayLine, homeNote } from "@/lib/hereHome";
import { sharedGet } from "@/lib/sharedGet";

/** The one URL both readers of /api/weather/here ask (so sharedGet dedupes). */
export function hereUrl(): string {
  const device = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ""; } })();
  return `/api/weather/here?device=${encodeURIComponent(device)}`;
}

// Here / Home (2026-12-21, Glance redesign phase 3): two cards, because
// "where I am" and "home" are different questions. HERE (sky blue, wide)
// says what it is like where you are — sky, the field's category WITH what
// sets it, when that changes, sunset, the moon only when illumination is
// HIGH or LOW, the next host-nation holiday. HOME (violet, narrow, only while
// away) says whether anything is happening at home. Pure wording in
// lib/hereHome.ts.
//
// Weather where you are — under the clocks on Glance (REVIEW-2026-10 W1).
// The clocks already know where you are (TDY › home); this strip says what
// the sky is doing there, what your nearest tracked airfield is reading
// (flight category, the TAF turn, the 30-h model hazard) and home in one
// muted phrase when you are away. One cached route, no model call, a door
// to the Weather tab. UNKNOWN is a word here, never a blank.

const CAT_CLS: Record<string, string> = {
  VFR: "text-emerald-300 bg-emerald-500/10 border-emerald-500/30",
  MVFR: "text-sky-300 bg-sky-500/10 border-sky-500/30",
  IFR: "text-red-300 bg-red-500/10 border-red-500/30",
  LIFR: "text-fuchsia-300 bg-fuchsia-500/10 border-fuchsia-500/30",
  UNKNOWN: "text-slate-400 bg-slate-700/30 border-slate-600/40",
};

const Cat = ({ cat }: { cat: string }) => (
  <span className={`text-[9px] font-bold tracking-wider px-1 py-px rounded border ${CAT_CLS[cat] ?? CAT_CLS.UNKNOWN}`}>{cat}</span>
);

const zHour = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : `${String(d.getUTCHours()).padStart(2, "0")}Z`; };
const localTime = (ms: number, tz: string) => { try { return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms)); } catch { return ""; } };
const compass = (deg: number | null) => deg == null ? "" : ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];

export default function WhereYouAre({ onOpen }: { onOpen: () => void }) {
  const [d, setD] = useState<HereWeather | null | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);

  useEffect(() => {
    let alive = true;
    // Shared with the schedule column beside the brief (its week's holidays
    // come from the same read) — sharedGet makes it one request.
    const load = (fresh = false) => sharedGet<HereWeather>(hereUrl(), { fresh })
      .then((r) => { if (alive) setD(r.ok ? r.body : null); if (fresh) window.dispatchEvent(new Event("here:changed")); });
    void load();
    // Every 10 min while the window is visible (code review 2026-10-28).
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(true); }, 10 * 60_000);
    const on = () => { void load(true); };
    // A TDY edited anywhere (Preferences, Calendar, Weather) moves "here".
    const evs = ["tracking:changed", "dashboard-cache-cleared", "trips:changed", "zone:changed"];
    for (const e of evs) window.addEventListener(e, on);
    return () => { alive = false; clearInterval(t); for (const e of evs) window.removeEventListener(e, on); };
  }, []);

  if (d === undefined) return <div className="h-[76px] rounded-lg border border-slate-800 bg-slate-900/40 animate-pulse" />;
  if (!d || !d.here) {
    return (
      <button onClick={onOpen} className="w-full text-left rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2 text-[11px] text-slate-500 hover:border-slate-700">
        <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-sky-400/80 mr-2">Here</span>
        no home location set — Preferences → You → Home Location
      </button>
    );
  }
  const h = d.here;
  const c = h.current;
  const icon = c?.weatherCode != null ? wmoIconId(c.weatherCode, c.isDay) : null;
  const cond = icon ? WEATHER_ICON_LABEL[icon] : "";
  const af = d.airfield;
  const tafTurn = af?.taf && af.taf.worst !== af.cat && af.taf.worst !== "UNKNOWN" && af.taf.worst !== "VFR" ? af.taf : null;
  const change = af ? changeLine(af.cat, af.change ?? null) : null;
  const hm = d.home;
  const hmIcon = hm?.current?.weatherCode != null ? wmoIconId(hm.current.weatherCode, hm.current.isDay) : null;
  const sunset = localHhmm(c?.sunset);
  const moon = d.lunar && d.lunar.band !== "mid" ? d.lunar : null;
  const holiday = holidayLine(h.holiday ?? null, h.country ?? null);
  const away = !!h.tdy;
  const notes = [
    sunset ? <span key="ss">Sunset <b className="text-slate-200 font-semibold">{sunset}</b></span> : null,
    moon ? <span key="moon" title={`${moon.line} · times ${moon.zone}`} className={moon.band === "hi" ? "text-amber-200/90" : "text-indigo-200"}>☾ {moon.illumPct}%, {moon.band === "hi" ? "high" : "low"} illumination tonight{moon.moonFreeDarkH != null ? ` · ${moon.moonFreeDarkH} h moon-free` : ""}</span> : null,
    holiday ? <span key="hol" data-here-holiday className="text-amber-300 font-semibold">{holiday}</span> : (!h.holidayLive ? <span key="hol" className="text-slate-500">host-nation holidays UNKNOWN</span> : null),
  ].filter(Boolean);

  return (
    <div data-here-home className={`grid gap-2 ${hm ? "md:grid-cols-[minmax(0,2.3fr)_minmax(0,1fr)]" : ""}`}>
      <button data-here onClick={onOpen} title="Open the Weather tab" className="min-w-0 text-left rounded-lg border border-sky-500/35 bg-sky-500/[0.05] hover:bg-sky-500/[0.08] px-3 py-2 transition-colors">
        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-[8.5px] font-extrabold uppercase tracking-[0.16em] rounded px-1.5 py-px bg-sky-300 text-sky-950">{away ? "Here · TDY" : "Here · home"}</span>
          <span className="text-[13px] font-semibold text-slate-100 truncate max-w-full">{h.label}</span>
          {(h.tdy || c?.timezone) && (
            <span className="text-[10px] font-mono text-slate-400">
              {h.tdy ? `day ${h.tdy.day} of ${h.tdy.days}` : ""}{h.tdy && c?.timezone ? " · " : ""}{c?.timezone ? `${localTime(now, c.timezone)} local` : ""}
            </span>
          )}
          <span className="ml-auto text-[9px] font-bold uppercase tracking-wider text-slate-500">Weather →</span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <span className="flex items-center gap-1.5">
            {icon && <WeatherIcon id={icon} isDay={c?.isDay ?? true} size={18} />}
            <span className="text-xl font-extrabold font-mono text-slate-100 leading-none">{c?.tempF != null ? `${c.tempF}°` : "—"}</span>
          </span>
          <span className="text-[11.5px] text-slate-300 min-w-0">
            {c ? [cond ? cond.toLowerCase() : null, c.highF != null && c.lowF != null ? `↑${c.highF}° ↓${c.lowF}°` : null, c.precipChancePct != null ? `💧 ${c.precipChancePct}%` : null, c.windMph != null ? `wind ${compass(c.windDir)} ${c.windMph} mph` : null].filter(Boolean).join(" · ") : <span className="text-slate-500">conditions UNKNOWN — Open-Meteo unreachable</span>}
          </span>
          {af && (
            <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300 min-w-0">
              <span className="font-mono font-bold text-slate-100" title={`${af.label} · ${af.km} km from ${h.label} · ${af.whyLabel ?? "nearest tracked field"}`}>{af.icao}</span>
              <Cat cat={af.cat} />
              {af.driver && <span data-here-driver className="text-slate-400">{af.driver}</span>}
              {change ? <span className="text-slate-400">· {change}</span> : tafTurn ? <><span className="text-slate-500">→</span><Cat cat={tafTurn.worst} /><span className="text-slate-400">by {zHour(tafTurn.fromISO)}</span></> : null}
              {af.hazard && <span className={`text-[10px] ${af.hazard.severity === "severe" ? "text-red-300" : "text-amber-300"} truncate`} title={af.hazard.flags.join(" · ")}>{af.hazard.flags[0]}</span>}
              {af.whyLabel && <span className={`text-[9.5px] ${af.why === "hub" || af.why === "spoke" ? "text-violet-300" : "text-slate-500"}`}>{af.whyLabel}</span>}
              {!d.live.awc && <span className="text-[9px] text-slate-500">AWC down</span>}
            </span>
          )}
        </span>
        {notes.length > 0 && (
          <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[10.5px] text-slate-400">
            {notes.map((n, i) => <span key={i} className="flex items-center gap-2">{i > 0 && <span className="text-slate-600">·</span>}{n}</span>)}
          </span>
        )}
      </button>
      {hm && (
        <button data-home onClick={onOpen} title="Open the Weather tab" className="min-w-0 text-left rounded-lg border border-violet-400/30 bg-violet-500/[0.04] hover:bg-violet-500/[0.07] px-3 py-2 transition-colors">
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-[8.5px] font-extrabold uppercase tracking-[0.16em] rounded px-1.5 py-px bg-violet-300 text-violet-950">Home</span>
            <span className="text-[12px] font-semibold text-slate-200 truncate max-w-full">{hm.label}</span>
            {hm.current?.timezone && <span className="text-[10px] font-mono text-slate-400">{localTime(now, hm.current.timezone)} local</span>}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-300">
            {hmIcon && <WeatherIcon id={hmIcon} isDay={hm.current?.isDay ?? true} size={15} />}
            <span className="text-base font-extrabold font-mono text-slate-100 leading-none">{hm.current?.tempF != null ? `${hm.current.tempF}°` : "—"}</span>
            {hmIcon && <span>{WEATHER_ICON_LABEL[hmIcon].toLowerCase()}</span>}
            {hm.icao && <><span className="font-mono text-slate-400">{hm.icao}</span>{hm.cat && <Cat cat={hm.cat} />}</>}
          </span>
          <span data-home-note className={`mt-1 block text-[10.5px] ${hm.alerts?.live && hm.alerts.events.length ? "text-amber-300" : "text-slate-500"}`}>{homeNote(hm.alerts ?? null)}</span>
        </button>
      )}
    </div>
  );
}
