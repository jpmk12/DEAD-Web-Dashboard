"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/feedback";
import { CUE_TEMPLATE_LABEL, type AuthorTier, type CueTemplate } from "@/lib/cueGrammar";
import type { SourceRow, BlindSpot, HandleSuggestion, CueScore } from "@/lib/cueSources";

// OSINT › Sources › Who feeds your cues — the authors behind the early-cue
// detectors (tier suggested from each handle's own history; your override is
// the one that stays), the commands no source covers (blind, never quiet),
// handles your sources quote, and how each detector has done (tallies until
// enough cases exist; nothing re-weights on its own).

interface SourcesBody {
  generatedAt: string; observed: boolean;
  rows: SourceRow[]; totals: { authors: number; spotters: number; aggregators: number };
  blind: BlindSpot[]; suggestions: HandleSuggestion[] | null; scores: CueScore[] | null; names: Record<string, string>;
  pending?: boolean; note?: string;
}

const TIER_CLS: Record<AuthorTier, string> = { spotter: "text-emerald-300", general: "text-slate-300", aggregator: "text-slate-500" };

export default function CueSourcesCard({ active = true }: { active?: boolean }) {
  const [body, setBody] = useState<SourcesBody | null>(null);
  const [state, setState] = useState<"loading" | "pending" | "ok" | "error">("loading");
  const [all, setAll] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/osint/cues/sources", { cache: "no-store" });
      const j = (await r.json().catch(() => null)) as SourcesBody | null;
      if (!j) { setState("error"); return; }
      if (r.status === 202 || j.pending) { setState("pending"); setTimeout(() => { if (document.visibilityState === "visible") void load(); }, 8_000); return; }
      setBody(j); setState("ok");
    } catch { setState("error"); }
  }, []);
  useEffect(() => { if (active) void load(); }, [active, load]);

  const setTier = async (author: string, tier: AuthorTier | null) => {
    try {
      const r = await fetch("/api/osint/cues/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "tier", author, tier }) });
      const j = await r.json().catch(() => null);
      if (!r.ok) { toast.warn(String(j?.error ?? "Could not save the tier.")); return; }
      toast.ok(tier ? `${author} set to ${tier}` : `${author} back to the suggested tier`);
      void load();
    } catch { toast.warn("Could not save the tier — the store did not answer."); }
  };
  const copy = async (h: string) => {
    try { await navigator.clipboard.writeText(h); toast.ok(`${h} copied — add it to an X list the capture extension sweeps`); }
    catch { toast.info(`Copy ${h} and add it to an X list the capture extension sweeps`); }
  };

  return (
    <section className="bg-slate-900/50 border border-slate-800 rounded-xl p-3 space-y-3" aria-label="Who feeds your cues" data-cue-sources>
      <header className="flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">Who feeds your cues</h3>
        {body && <span className="text-[11px] text-slate-500">{body.totals.spotters} spotters · {body.totals.aggregators} aggregators · {body.totals.authors} authors in 14 d</span>}
        <button onClick={() => void load()} className="ml-auto text-[11px] text-slate-400 hover:text-slate-200" aria-label="Re-read">↻</button>
      </header>
      {state === "loading" && <p className="text-[12px] text-slate-500">reading…</p>}
      {state === "pending" && <p className="text-[12px] text-sky-300">The cue read is assembling — asking again shortly.</p>}
      {state === "error" && <p className="text-[12px] text-amber-300">The sources read did not answer — UNKNOWN, not empty.</p>}
      {body && !body.observed && <p className="text-[12px] text-amber-300">Your sources did not answer this pass — tiers and blind spots are UNKNOWN.</p>}
      {body && (
        <>
          <div className="overflow-x-auto">
            <table className="text-[11px] w-full min-w-[560px]">
              <thead><tr className="text-slate-500 text-left"><th className="font-normal py-1">Handle</th><th className="font-normal">Tier</th><th className="font-normal">Posts / 14 d</th><th className="font-normal">Specific</th><th className="font-normal">First on a cue</th><th className="font-normal">Feeds</th><th className="font-normal">Covers</th></tr></thead>
              <tbody>
                {(all ? body.rows : body.rows.slice(0, 12)).map((r) => (
                  <tr key={r.author} className="border-t border-slate-800/70 align-top">
                    <td className="py-1 pr-2 text-slate-200">{r.author}</td>
                    <td className="pr-2">
                      <select value={r.tier} onChange={(e) => setTier(r.author, e.target.value as AuthorTier)} aria-label={`Tier for ${r.author}`}
                        className={`bg-slate-950 border border-slate-700 rounded px-1 text-[11px] ${TIER_CLS[r.tier]}`}>
                        <option value="spotter">spotter</option><option value="general">general</option><option value="aggregator">aggregator</option>
                      </select>
                      {r.overridden ? <button onClick={() => setTier(r.author, null)} className="ml-1 text-[10px] text-slate-500 hover:text-slate-300" title="Back to the suggested tier">yours ↺</button> : <span className="ml-1 text-[10px] text-slate-600">suggested</span>}
                    </td>
                    <td className="pr-2 tabular-nums text-slate-300">{r.posts}</td>
                    <td className="pr-2 tabular-nums text-slate-300">{Math.round(r.specificShare * 100)}%</td>
                    <td className="pr-2 tabular-nums text-slate-300">{r.firstOn ? `${r.firstOn}×` : "—"}</td>
                    <td className="pr-2 text-slate-400">{r.feeds.map((t) => CUE_TEMPLATE_LABEL[t as CueTemplate] ?? t).join(", ") || "—"}</td>
                    <td className="text-slate-400">{r.covers.join(", ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {body.rows.length > 12 && <button onClick={() => setAll((v) => !v)} className="text-[11px] text-slate-500 hover:text-slate-300">{all ? "fewer ▴" : `all ${body.rows.length} ▾`}</button>}
          <p className="text-[10px] text-slate-500">Tier is suggested from each handle's own posts here (share naming a designator, callsign or field). A spotter counts as an independent author; an aggregator is folded and never corroborates. Your override is the one that stays. “First on a cue” counts cues on the board now.</p>

          <div className="space-y-1" data-blind-spots>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Blind spots</div>
            {body.blind.length ? body.blind.map((b) => <p key={b.aor} className="text-[12px] text-slate-300">{b.sentence}</p>) : <p className="text-[12px] text-slate-500">{body.observed ? "Every command had a source for every detector in 14 days." : "UNKNOWN — your sources did not answer."}</p>}
          </div>

          <div className="space-y-1" data-suggested-handles>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Suggested handles <span className="normal-case tracking-normal text-slate-500">· quoted or credited by your sources, not yet in them</span></div>
            {body.suggestions === null ? <p className="text-[12px] text-amber-300">Your X captures did not answer — no suggestions this pass.</p>
              : body.suggestions.length ? body.suggestions.map((s) => (
                <div key={s.handle} className="flex flex-wrap items-baseline gap-2 text-[12px]">
                  <span className="text-slate-200">{s.handle}</span>
                  <span className="text-slate-500">quoted {s.quoted}× · credited {s.credited}× · by {s.byAuthors} author{s.byAuthors === 1 ? "" : "s"}{s.quoted ? ` · ${Math.round(s.specificShare * 100)}% specific` : ""}</span>
                  <button onClick={() => copy(s.handle)} className="text-[11px] text-sky-300 hover:text-sky-200">copy</button>
                  {s.sample && <span className="basis-full text-[11px] text-slate-500 truncate" title={s.sample}>“{s.sample}”</span>}
                </div>
              )) : <p className="text-[12px] text-slate-500">No handle is quoted twice by your sources yet.</p>}
            <p className="text-[10px] text-slate-500">The app cannot follow anyone for you: copy the handle into an X list the capture extension sweeps.</p>
          </div>

          <div className="space-y-1" data-cue-scores>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">How the detectors have done</div>
            {body.scores === null ? <p className="text-[12px] text-amber-300">The cue series did not answer — UNKNOWN.</p>
              : body.scores.map((s) => <p key={s.detectorId} className="text-[12px] text-slate-300"><b className="text-slate-200">{body.names[s.detectorId] ?? s.detectorId}</b> — {s.sentence}</p>)}
            <p className="text-[10px] text-slate-500">A tally until enough cases exist. The app scores its own cues against the boards and posture; nothing re-weights on its own.</p>
          </div>
        </>
      )}
    </section>
  );
}
