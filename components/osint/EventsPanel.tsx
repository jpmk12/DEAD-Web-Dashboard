"use client";

// Events for the place the board is looking at (OSINT phase 4). The map's
// "⚠ Significant events" list used to sit under the map, flat or grouped by
// command; it now sits in the level panel, GROUPED BY PLACE (lib/eventGroups)
// and narrowed to the level — a command's events, a country's, the ones near
// an airfield or a strait, the ones inside a board's box. The lenses are the
// same (near my airfields, new since your look); the full disaster feed folds
// open under it.
//
// Linked with the map both ways: hovering a row rings the event on the map,
// a row's title flies the map there, and a marker clicked on the map marks
// its row here.

import { useEffect, useMemo, useState } from "react";
import {
  eventsInScope, applyLens, lensCounts, groupByPlace, isNewSince, NEAR_MY_KM,
  type EventRow, type EventScope, type EventLens,
} from "@/lib/eventGroups";
import type { DisasterEvent } from "@/lib/types";
import { ExternalLinkIcon } from "@/lib/icons";
import { haversineKm } from "@/lib/geoMath";

const GLYPH: Record<EventRow["kind"], string> = { tropical: "🌀", neo: "🛫", hazard: "◯", strike: "◆", kinetic: "✸", disaster: "●", maritime: "⚓" };
const TONE: Record<EventRow["tone"], string> = { red: "text-red-400", amber: "text-amber-400", sky: "text-sky-400", slate: "text-slate-600" };
// Type glyph + severity colour for the full disaster feed (the Weather tab's
// Global Disaster Watch vocabulary — moved here from the map in phase 4).
const DISASTER_GLYPH: Record<DisasterEvent["type"], string> = {
  earthquake: "⊕", cyclone: "🌀", flood: "≈", volcano: "⛰", drought: "☼",
  tsunami: "≋", epidemic: "✚", wildfire: "🔥", other: "•",
};
const DISASTER_SEV: Record<DisasterEvent["severity"], string> = {
  red: "text-red-400", orange: "text-orange-400", green: "text-emerald-500", unknown: "text-slate-400",
};
const GROUP_CAP = 8;
const LINE_CAP = 5;

export interface EventsPanelProps {
  rows: EventRow[] | null;
  allDisasters: DisasterEvent[];
  scope: EventScope;
  /** What the scope is called in the header ("USCENTCOM", "Jordan", "near OJAQ"). */
  scopeLabel: string;
  myFields: { lat: number; lon: number; icao: string }[];
  sinceMs: number;
  fetchedAt: number | null;
  loading: boolean;
  windowNote: string | null;
  windowLabel?: string;
  showAll?: () => void;
  selectedId: string | null;
  onFocus: (r: EventRow) => void;
  onHover: (r: EventRow | null) => void;
  /** Open a country the board holds (a group header). False → not a door. */
  onOpenCountry?: (country: string) => boolean;
  canOpenCountry?: (country: string) => boolean;
}

function scopeHasDisaster(d: DisasterEvent, s: EventScope): boolean {
  if (d.lat == null || d.lon == null) return false;
  switch (s.kind) {
    case "world": return true;
    case "command": return d.aor === s.aor;
    case "country": return !!d.country && d.country.toLowerCase() === s.country.toLowerCase()
      || (!!s.centroid && !d.country && haversineKm(s.centroid.lat, s.centroid.lon, d.lat, d.lon) <= (s.radiusKm ?? 500));
    case "point": return haversineKm(s.lat, s.lon, d.lat, d.lon) <= s.radiusKm;
    case "box": return d.lat >= s.latMin && d.lat <= s.latMax && (s.lonMin <= s.lonMax ? d.lon >= s.lonMin && d.lon <= s.lonMax : d.lon >= s.lonMin || d.lon <= s.lonMax);
  }
}

export default function EventsPanel(p: EventsPanelProps) {
  const [lens, setLens] = useState<EventLens>("all");
  const [allGroups, setAllGroups] = useState(false);
  const [openLines, setOpenLines] = useState<Set<string>>(new Set());
  const [disOpen, setDisOpen] = useState(false);
  const [disType, setDisType] = useState<Set<string>>(new Set());

  // The board rebuilds the scope object on every render; key the memos on its
  // VALUE (review 2026-12-21), or every hover / poll regroups every event.
  const scopeKey = JSON.stringify(p.scope);
  const scope = useMemo(() => p.scope, [scopeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const inScope = useMemo(() => (p.rows ? eventsInScope(p.rows, scope) : []), [p.rows, scope]);
  const ctx = useMemo(() => ({ myFields: p.myFields, sinceMs: p.sinceMs }), [p.myFields, p.sinceMs]);
  const counts = useMemo(() => lensCounts(inScope, ctx), [inScope, ctx]);
  const shown = useMemo(() => applyLens(inScope, lens, ctx), [inScope, lens, ctx]);
  const groups = useMemo(() => groupByPlace(shown), [shown]);
  const red = inScope.filter((r) => r.tone === "red").length;

  // A marker picked on the map: open its group and bring its row into view.
  useEffect(() => {
    if (!p.selectedId) return;
    const el = document.getElementById(`ev-row-${p.selectedId}`);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [p.selectedId]);

  const disasters = useMemo(() => p.allDisasters.filter((d) => scopeHasDisaster(d, scope)), [p.allDisasters, scope]);
  const disShown = disType.size ? disasters.filter((d) => disType.has(d.type)) : disasters;
  const typesHere = Array.from(new Set(disasters.map((d) => d.type)));

  const row = (r: EventRow, more: EventRow[], key: string) => {
    const isOpen = openLines.has(key);
    return (
      <li key={r.id} id={`ev-row-${r.id}`} data-ev={r.id}
        onMouseEnter={() => p.onHover(r)} onMouseLeave={() => p.onHover(null)}
        className={`text-[11px] rounded px-1 -mx-1 ${p.selectedId === r.id ? "bg-sky-500/10 ring-1 ring-sky-500/40" : "hover:bg-slate-800/40"}`}>
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className={TONE[r.tone]}>{GLYPH[r.kind]}</span>
          <button onClick={() => p.onFocus(r)} title="Show it on the map" className={`${r.tone === "slate" ? "text-slate-400" : "text-slate-200"} hover:text-sky-300 font-medium text-left min-w-0`}>{r.title}</button>
          {isNewSince(r, p.sinceMs) && <span className="text-[8px] font-bold uppercase tracking-wider text-emerald-300 border border-emerald-500/40 rounded px-1 py-0.5" title="Dated after your last look">new</span>}
          {r.sub && <span className="text-slate-500 min-w-0">{r.sub}</span>}
          {more.length > 0 && (
            <button onClick={() => setOpenLines((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; })}
              className="text-[9px] font-mono text-slate-400 border border-slate-700 rounded px-1 hover:text-slate-200"
              title={`The same actors${r.dyad ? ` (${r.dyad})` : ""} at ${more.length} more point${more.length === 1 ? "" : "s"} — one story, counted once`}>
              ×{more.length + 1} same actors {isOpen ? "▴" : "▾"}
            </button>
          )}
          {r.href && <a href={r.href} target="_blank" rel="noopener noreferrer" aria-label="Open source" className="text-[10px] text-slate-600 hover:text-emerald-400"><ExternalLinkIcon size={11} className="inline -mt-px" /></a>}
        </div>
        {isOpen && more.length > 0 && (
          <ul className="pl-4 mt-0.5 space-y-0.5">
            {more.map((m) => (
              <li key={m.id} id={`ev-row-${m.id}`} onMouseEnter={() => p.onHover(m)} onMouseLeave={() => p.onHover(null)} className={`text-[10.5px] ${p.selectedId === m.id ? "text-sky-200" : "text-slate-400"}`}>
                <button onClick={() => p.onFocus(m)} className="hover:text-sky-300 text-left">{m.title}</button>
                {m.sub && <span className="text-slate-600"> · {m.sub}</span>}
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  const groupsShown = allGroups ? groups : groups.slice(0, GROUP_CAP);
  return (
    <section aria-label="Events" className="border border-slate-800 rounded-xl bg-slate-900/40" data-events>
      <div className="px-3 py-2 border-b border-slate-800 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-[11px] font-bold uppercase tracking-widest text-amber-400">⚠ Events</span>
        <span className="text-[10px] text-slate-400">{p.scopeLabel}</span>
        <span className="text-[10px] font-mono text-slate-500">
          {p.rows == null ? (p.loading ? "loading the map's feeds…" : "the map has not reported yet") : <>{red > 0 && <span className="text-red-400">{red} red · </span>}{inScope.length} event{inScope.length === 1 ? "" : "s"} in {groups.length} place{groups.length === 1 ? "" : "s"}</>}
        </span>
        <span className="flex items-center gap-1">
          {(["all", "near", "new"] as EventLens[]).map((l) => {
            const disabled = (l === "near" && p.myFields.length === 0) || (l === "new" && !p.sinceMs);
            return (
              <button key={l} disabled={disabled} onClick={() => setLens(l)} aria-pressed={lens === l}
                title={l === "near" ? (p.myFields.length ? `Within ${NEAR_MY_KM} km of ${p.myFields.map((f) => f.icao).join("/")}` : "Declare a hub or ★ an airfield to use this lens") : l === "new" ? (p.sinceMs ? "Events dated after your last look" : "No recorded last look yet") : "Every event here"}
                className={`text-[9px] font-mono rounded px-1.5 py-0.5 border transition-colors disabled:opacity-40 ${lens === l ? "border-amber-500/50 bg-amber-500/10 text-amber-200" : "border-slate-700 text-slate-500 hover:text-slate-300"}`}>
                {l === "all" ? "All" : l === "near" ? "near my airfields" : "new since look"} <span className="opacity-60">{counts[l]}</span>
              </button>
            );
          })}
        </span>
        <span className="flex-1" />
        <span className="text-[9px] text-slate-600 font-mono" data-ev-window>
          {p.windowLabel ? `window ${p.windowLabel} · ` : ""}{p.windowNote ? `${p.windowNote} · ` : ""}
          {p.showAll && <button onClick={p.showAll} className="text-sky-400 hover:text-sky-200 underline decoration-dotted mr-1" title="Set the map's Events window to all — older events stay grey">show all</button>}
          {p.fetchedAt ? `as of ${new Date(p.fetchedAt).toISOString().slice(11, 16)}Z` : ""}
        </span>
      </div>
      <div className="px-3 py-2 space-y-2 max-h-[52vh] overflow-y-auto">
        {p.rows != null && groups.length === 0 && (
          <p className="text-[11px] text-slate-500">
            {lens === "near" ? `Nothing within ${NEAR_MY_KM} km of your airfields here.` : lens === "new" ? "Nothing here dated after your last look." : `No significant events here${p.loading ? " (loading…)" : ""} — absence of signal, not evidence of calm.`}
          </p>
        )}
        {groupsShown.map((g) => {
          const door = g.country && p.onOpenCountry && (p.canOpenCountry?.(g.country) ?? true);
          return (
            <div key={g.key} data-ev-group={g.label}>
              <div className="flex items-center gap-2 mb-0.5">
                <span className={TONE[g.worst]}>●</span>
                {door
                  ? <button onClick={() => p.onOpenCountry!(g.country!)} className="text-[10px] font-bold uppercase tracking-widest text-sky-300/90 hover:text-sky-200" title={`Open ${g.country}`}>{g.label} →</button>
                  : <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400" title={g.country ? undefined : "The source names no country — placed by its position only"}>{g.label}</span>}
                <span className="text-[9px] font-mono text-slate-600">{g.count}</span>
              </div>
              <ul className="space-y-1 pl-3">
                {g.lines.slice(0, LINE_CAP).map((l) => row(l.lead, l.more, `${g.key}|${l.lead.id}`))}
                {g.lines.length > LINE_CAP && <li className="text-[9.5px] text-slate-600 font-mono">+{g.lines.length - LINE_CAP} more here{door ? " — open the country for all of them" : ""}</li>}
              </ul>
            </div>
          );
        })}
        {groups.length > GROUP_CAP && (
          <button onClick={() => setAllGroups((v) => !v)} className="text-[10px] font-mono text-slate-400 hover:text-slate-200">
            {allGroups ? "fewer places ▴" : `${groups.length - GROUP_CAP} more place${groups.length - GROUP_CAP === 1 ? "" : "s"} ▾`}
          </button>
        )}
      </div>
      {disasters.length > 0 && (
        <div className="border-t border-slate-800">
          <button onClick={() => setDisOpen((v) => !v)} aria-expanded={disOpen} className="w-full text-left px-3 py-2 flex items-center gap-2 text-[10px] font-mono text-slate-400 hover:text-slate-200 hover:bg-slate-800/40">
            All disasters in the feed here ({disasters.length}) {disOpen ? "▴" : "▾"}
            {!disOpen && <span className="text-slate-600">— incl. orange / green not listed above</span>}
          </button>
          {disOpen && (
            <div className="px-3 pb-2">
              {typesHere.length > 1 && (
                <div className="flex flex-wrap items-center gap-1 mb-1.5">
                  {typesHere.map((t) => (
                    <button key={t} onClick={() => setDisType((prev) => { const n = new Set(prev); n.has(t) ? n.delete(t) : n.add(t); return n; })}
                      className={`text-[9px] font-mono rounded px-1.5 py-0.5 border ${disType.has(t) ? "border-sky-500/50 bg-sky-500/15 text-sky-200" : "border-slate-700 text-slate-500 hover:text-slate-300"}`}>
                      {DISASTER_GLYPH[t]} {t} <span className="text-slate-600">{disasters.filter((d) => d.type === t).length}</span>
                    </button>
                  ))}
                  {disType.size > 0 && <button onClick={() => setDisType(new Set())} className="text-[9px] underline text-slate-500">reset</button>}
                </div>
              )}
              <ul className="space-y-1 max-h-[28vh] overflow-y-auto">
                {disShown.map((d) => (
                  <li key={d.id} className="text-[11px] flex flex-wrap items-baseline gap-x-2"
                    onMouseEnter={() => p.onHover({ id: `d-${d.id}`, kind: "disaster", title: d.title, sub: "", tone: "amber", aor: null, lat: d.lat as number, lon: d.lon as number, score: 0 })}
                    onMouseLeave={() => p.onHover(null)}>
                    <span className={DISASTER_SEV[d.severity]} title={`${d.type} · ${d.severity}`}>{DISASTER_GLYPH[d.type]}</span>
                    <button onClick={() => p.onFocus({ id: `d-${d.id}`, kind: "disaster", title: d.title, sub: "", tone: "amber", aor: null, lat: d.lat as number, lon: d.lon as number, score: 0 })} className="text-slate-200 hover:text-sky-300 font-medium text-left">{d.title}</button>
                    {d.country && <span className="text-slate-500">{d.country}</span>}
                    {(d.hadrScore ?? 0) >= 55 && <span className="text-[8px] font-mono uppercase tracking-wider text-orange-300 border border-orange-500/40 rounded px-1">HADR</span>}
                    {d.nearLocations.length > 0 && <span className="text-[9px] font-bold uppercase tracking-wider text-red-400 border border-red-500/40 rounded px-1">near {d.nearLocations.join(", ")}</span>}
                    {d.link && <a href={d.link} target="_blank" rel="noopener noreferrer" aria-label="Open source" className="text-[10px] text-slate-600 hover:text-emerald-400"><ExternalLinkIcon size={11} className="inline -mt-px" /></a>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
