"use client";

// Posture moves on Glance — the theater strip, the move list and what was
// set aside (Glance redesign phase 4). Rules in lib/postureTheater (pure).

import { useMemo, useState } from "react";
import type { PostureMove, SetAsideItem } from "@/lib/postureMoves";
import type { ChatterCluster } from "@/lib/mobilityChatter";
import type { Aor } from "@/lib/aor";
import { chatterLine } from "@/lib/chatterLine";
import { relTime } from "@/lib/relTime";
import { postureRows, theaterCells, filterRows, corLabel, setAsideLine, type PmRow } from "@/lib/postureTheater";

const TAG_CLS: Record<PmRow["dir"], string> = {
  in: "text-amber-200 border-amber-500/40 bg-amber-500/10",
  out: "text-emerald-200 border-emerald-500/40 bg-emerald-500/10",
  precursor: "text-sky-200 border-sky-500/40 bg-sky-500/10",
};
const SHOWN = 6;

export default function PostureMovesPanel({
  moves, setAside, chatter, foreignChatter, chatterLead, watched, loading, onOpenOsint,
}: {
  moves: PostureMove[];
  setAside: SetAsideItem[];
  chatter: ChatterCluster[];
  foreignChatter: ChatterCluster[];
  chatterLead: Record<string, { label: string }>;
  watched: Aor[];
  loading: boolean;
  onOpenOsint: () => void;
}) {
  const [sel, setSel] = useState<Aor | "all">("all");
  const [more, setMore] = useState(false);
  const now = Math.floor(Date.now() / 60_000) * 60_000;
  const rows = useMemo(() => postureRows(moves, chatter, now), [moves, chatter, now]);
  const cells = useMemo(() => theaterCells(rows, watched), [rows, watched]);
  const key = cells.some((c) => c.key === sel) ? sel : "all";
  const shown = filterRows(rows, key);
  const visible = more ? shown : shown.slice(0, SHOWN);
  const footer = setAsideLine(setAside);
  const leads = Array.from(new Set(chatter.map((c) => c.aor))).filter((a) => chatterLead[a]);

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/40 overflow-hidden" data-posture-moves>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 border-b border-slate-800 bg-slate-800/30">
        <h3 className="text-[11px] font-bold uppercase tracking-widest text-slate-300">Posture moves</h3>
        <span className="text-[11px] text-slate-500">forces reported moving in the last 7–14 days · an early cue, not a sensor</span>
        <button type="button" onClick={onOpenOsint} className="ml-auto text-[10px] font-semibold uppercase tracking-wider text-slate-500 hover:text-emerald-400">OSINT →</button>
      </div>

      {rows.length === 0 ? (
        loading
          ? <div className="px-3 py-4 text-xs text-slate-500 animate-pulse">Sweeping the defense feeds…</div>
          : <p className="px-3 py-5 text-center text-xs text-slate-500">No force-posture move read in your feeds in the last 14 days — absence of a report, not evidence of none.</p>
      ) : (
        <>
          <div className="flex gap-1.5 overflow-x-auto px-3 py-2 border-b border-slate-800/70" role="tablist" aria-label="Filter by command" data-theater>
            {cells.map((c) => {
              const on = c.key === key;
              return (
                <button key={c.key} type="button" role="tab" aria-selected={on} data-cell={c.label}
                  onClick={() => { setSel(c.key); setMore(false); }}
                  className={`flex-shrink-0 min-w-[84px] rounded border px-2 py-1 text-left transition-colors ${on ? "border-sky-400/60 bg-sky-500/10" : "border-slate-700 hover:border-slate-500"}`}>
                  <span className={`block text-[10px] font-bold tracking-wider ${on ? "text-sky-200" : "text-slate-300"}`}>{c.label}</span>
                  <span className={`block text-[10.5px] tabular-nums ${c.total === 0 && c.key !== "all" ? "text-slate-600" : "text-slate-400"}`}>{c.line}</span>
                </button>
              );
            })}
          </div>
          {shown.length === 0 ? (
            <p className="px-3 py-4 text-xs text-slate-500">Nothing reported moving into or out of {key} in the window — quiet, not clear.</p>
          ) : (
            <ul className="divide-y divide-slate-800/60">
              {visible.map((r) => {
                const inner = (
                  <>
                    <span className={`mt-0.5 flex-shrink-0 w-[92px] text-[9px] font-bold tracking-wider border rounded px-1.5 py-px text-center ${TAG_CLS[r.dir]}`}>{r.tag}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm text-slate-200 leading-snug group-hover:text-emerald-300">{r.title}</span>
                      <span className="block text-[11px] text-slate-500 truncate">{r.sub}</span>
                    </span>
                    {r.mine && <span className="mt-0.5 flex-shrink-0 text-[8px] font-mono uppercase text-violet-300 border border-violet-500/40 rounded px-1 py-px" title="Names a field you track">mine</span>}
                    <span className={`mt-0.5 flex-shrink-0 text-[9px] font-bold tracking-wider rounded px-1.5 py-px border ${r.corroborated ? "text-amber-200 border-amber-500/50" : "text-slate-400 border-slate-700"}`} data-cor>{corLabel(r)}</span>
                  </>
                );
                const cls = "group w-full text-left flex items-start gap-2.5 px-3 py-2 hover:bg-slate-800/40";
                return (
                  <li key={r.id} data-move={r.kind} title={`Falsifier: ${r.falsifier}`}>
                    {r.link ? <a href={r.link} target="_blank" rel="noopener noreferrer" className={cls}>{inner}</a> : <div className={cls}>{inner}</div>}
                  </li>
                );
              })}
              {shown.length > SHOWN && (
                <li>
                  <button type="button" onClick={() => setMore((m) => !m)} className="w-full px-3 py-1.5 text-left text-[11px] text-slate-500 hover:text-slate-300">
                    {more ? "fewer ▴" : `${shown.length - SHOWN} more ▾`}
                  </button>
                </li>
              )}
            </ul>
          )}
        </>
      )}

      {(footer || leads.length > 0 || foreignChatter.length > 0) && (
        <div className="border-t border-slate-800/70 px-3 py-1.5 space-y-1 text-[10.5px] text-slate-500">
          {leads.map((a) => (
            <div key={a} className="font-mono truncate" title="The days your sources reported lift toward this command, against the days its observed ADS-B lift surged above its own normal. A tally until three surges are on record.">
              ✈ {a}: {chatterLead[a].label}
            </div>
          ))}
          {foreignChatter.length > 0 && (
            <details>
              <summary className="cursor-pointer select-none hover:text-slate-300">Watched-country mobility — their moves, not U.S. lift ({foreignChatter.length}) ▾</summary>
              <div className="mt-1 space-y-0.5">
                {foreignChatter.slice(0, 4).map((c) => (
                  <div key={c.id} className="truncate text-slate-400" title={`${c.lead.source}: ${c.lead.text}`}>
                    <span className={`mr-1 text-[8px] font-mono uppercase ${c.side === "adversary" ? "text-red-300" : "text-slate-400"}`}>{c.actor}</span>
                    {c.lead.link ? <a href={c.lead.link} target="_blank" rel="noopener noreferrer" className="hover:text-emerald-400">{chatterLine(c, relTime)}</a> : chatterLine(c, relTime)}
                  </div>
                ))}
                <div className="text-slate-600">Reported, not observed — never counted in demand or the I&amp;W lift read.</div>
              </div>
            </details>
          )}
          {footer && (
            <details data-set-aside>
              <summary className="cursor-pointer select-none hover:text-slate-300">{footer} ▾</summary>
              <ul className="mt-1 space-y-0.5">
                {setAside.map((s) => (
                  <li key={s.title} className="truncate">
                    <span className="mr-1 text-[8px] font-mono uppercase text-slate-600">{s.reason}</span>
                    {s.link ? <a href={s.link} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-emerald-400">{s.title}</a> : <span className="text-slate-400">{s.title}</span>}
                    {s.source && <span className="text-slate-600"> · {s.source}</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
