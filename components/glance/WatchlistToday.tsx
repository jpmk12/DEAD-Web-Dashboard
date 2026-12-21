"use client";

// "Your watchlist today" — On your radar reframed (Glance redesign phase 4).
// Rules in lib/watchlistToday (pure, tested); data from /api/watchlist/today
// (the trend store's watch series + your own sources' last 24 h) plus the
// news articles this page already holds.

import { useEffect, useMemo, useState } from "react";
import type { NewsItem } from "@/lib/types";
import { sharedGet } from "@/lib/sharedGet";
import { toast } from "@/lib/feedback";
import { relTime } from "@/lib/relTime";
import { watchRow, splitWatch, whereLine, spellingHint, termKey, type HitItem, type WatchRow } from "@/lib/watchlistToday";

interface TodayBody {
  terms: string[];
  series: Record<string, Record<string, number>>;
  hits: (HitItem & { term: string })[];
  hints: Record<string, { word: string; count: number }>;
  seriesLive: boolean;
  poolLive: boolean;
}

const TAG_CLS: Record<WatchRow["tag"], string> = {
  rising: "text-amber-200 border-amber-500/50 bg-amber-500/10",
  new: "text-sky-200 border-sky-500/50 bg-sky-500/10",
  spelling: "text-rose-200 border-rose-500/50 bg-rose-500/10",
  learning: "text-slate-300 border-slate-600",
  steady: "text-slate-400 border-slate-700",
  quiet: "text-slate-500 border-slate-700",
};

function Spark({ v }: { v: number[] }) {
  const max = Math.max(1, ...v);
  return (
    <span className="inline-flex items-end gap-px h-3 mr-1.5 align-middle" aria-hidden>
      {v.map((n, i) => (
        <i key={i} className={`block w-[3px] rounded-sm ${i === v.length - 1 ? "bg-amber-300" : "bg-slate-600"}`} style={{ height: `${Math.max(2, Math.round((n / max) * 12))}px` }} />
      ))}
    </span>
  );
}

export default function WatchlistToday({ active, articles, onOpenNews, onOpenPrefs }: {
  active: boolean;
  articles: NewsItem[];
  onOpenNews: () => void;
  onOpenPrefs: () => void;
}) {
  const [body, setBody] = useState<TodayBody | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [fixed, setFixed] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const load = (fresh = false) => sharedGet<TodayBody>("/api/watchlist/today", { fresh }).then((r) => {
      if (cancelled) return;
      if (r.ok && r.body && Array.isArray(r.body.terms)) { setBody(r.body); setFailed(false); } else setFailed(true);
    });
    void load();
    const id = setInterval(() => { if (document.visibilityState === "visible") void load(true); }, 5 * 60_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [active]);

  const now = Math.floor(Date.now() / 60_000) * 60_000;
  const rows = useMemo(() => {
    if (!body) return null;
    const news: HitItem[] = articles.map((a) => ({ kind: "news", title: a.title, link: a.link, source: a.source, pubDate: a.pubDate, text: a.summary ?? "" }));
    const seen = new Set<string>();
    const pool: HitItem[] = [];
    for (const h of body.hits) { const k = `${h.link}|${h.title}`; if (seen.has(k)) continue; seen.add(k); pool.push(h); }
    const items = [...news, ...pool];
    const newsTitles = articles.map((a) => a.title);
    return body.terms.filter((t) => !fixed.has(t)).map((t) => {
      const r = watchRow(t, body.series[termKey(t)] ?? {}, items, now, newsTitles);
      if (r.tag === "quiet" || r.tag === "spelling") {
        const h = r.hint ?? body.hints[t] ?? spellingHint(t, newsTitles);
        if (h) return { ...r, hint: h, tag: "spelling" as const, tagText: "0 · SPELLING?" };
      }
      return r;
    });
  }, [body, articles, now, fixed]);

  const fix = async (term: string, word: string) => {
    try {
      const post = (action: string, t: string) => fetch("/api/osint/watchlist-suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, term: t }) });
      const a = await post("add", word);
      if (a.status === 403) { toast.warn("Only the owner can change the shared watchlist here — edit it in Preferences."); return; }
      if (!a.ok) throw new Error(`HTTP ${a.status}`);
      const b = await post("remove", term);
      if (!b.ok) throw new Error(`HTTP ${b.status}`);
      setFixed((s) => new Set(s).add(term));
      toast.ok(`Watching “${word}” instead of “${term}”.`);
      window.dispatchEvent(new CustomEvent("watchlist:changed"));
    } catch (e) {
      toast.error("Could not change the watchlist", e);
    }
  };

  if (body && body.terms.length === 0) {
    return (
      <Shell onOpenNews={onOpenNews}>
        <p className="px-3 py-4 text-xs text-slate-500">
          No watch terms yet. A watch term is a word you want the app to count across news, OSINT, X and newsletters —{" "}
          <button type="button" onClick={onOpenPrefs} className="text-sky-300 hover:text-sky-200">add one in Preferences</button>.
        </p>
      </Shell>
    );
  }

  const split = rows ? splitWatch(rows) : null;
  return (
    <Shell onOpenNews={onOpenNews}>
      {!rows ? (
        failed
          ? <p className="px-3 py-4 text-xs text-amber-300/80">Could not read the watchlist counts this pass — UNKNOWN, not quiet.</p>
          : <div className="px-3 py-4 text-xs text-slate-500 animate-pulse">Counting your watch terms…</div>
      ) : (
        <>
          {(!body!.seriesLive || !body!.poolLive) && (
            <p className="px-3 pt-2 text-[10.5px] text-amber-300/80">
              {!body!.seriesLive ? "Trend history not read this pass — counts against normal are UNKNOWN. " : ""}
              {!body!.poolLive ? "Your own sources (X, newsletters, OSINT feeds) did not answer — only news is counted." : ""}
            </p>
          )}
          <ul className="divide-y divide-slate-800/60">
            {split!.shown.map((r) => (
              <li key={r.term} className="px-3 py-2" data-watch-row={r.tag}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <button type="button" onClick={onOpenNews} className="text-sm font-semibold text-slate-100 hover:text-emerald-300">{r.term}</button>
                  <span className={`text-[9px] font-bold tracking-wider border rounded px-1.5 py-px ${TAG_CLS[r.tag]}`}>{r.tagText}</span>
                  <span className="ml-auto text-[11px] text-slate-400 tabular-nums" title={`Today (UTC, so far) against the mean of the prior 14 days${r.daysSeen < 3 ? " — forming" : ""}`}>
                    {r.tag !== "spelling" && <Spark v={r.spark} />}
                    {r.tag === "spelling" ? <><b className="text-slate-200">0</b> in 30 d</> : <><b className="text-slate-200">{r.today}</b> today vs {r.normal < 1 ? r.normal.toFixed(1) : Math.round(r.normal)}</>}
                  </span>
                </div>
                {r.tag === "spelling" && r.hint ? (
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    “{r.hint.word}” caught {r.hint.count} in the same reading —{" "}
                    <button type="button" onClick={() => fix(r.term, r.hint!.word)} className="text-sky-300 hover:text-sky-200" data-fix-term>watch “{r.hint.word}” instead</button>
                  </div>
                ) : (
                  <>
                    {r.top && (
                      <div className="text-[11px] text-slate-300 truncate mt-0.5">
                        {r.top.link ? <a href={r.top.link} target="_blank" rel="noopener noreferrer" className="hover:text-emerald-300">“{r.top.title}”</a> : `“${r.top.title}”`}
                        <span className="text-slate-600"> · {r.top.source.replace(/^[𝕏✉📄]\s*/u, "")} · {relTime(r.top.pubDate)}</span>
                      </div>
                    )}
                    <div className="text-[10.5px] text-slate-500">{r.hits24 ? `24 h: ${whereLine(r.where)}` : "no hit in the last 24 h"}</div>
                  </>
                )}
              </li>
            ))}
            {split!.folded.length > 0 && (
              <li className="px-3 py-1.5">
                <button type="button" onClick={() => setOpen((o) => !o)} className="w-full text-left text-[11px] text-slate-500 hover:text-slate-300" data-watch-fold>
                  {split!.folded.length} steady or quiet {open ? "▴" : "▾"}
                  {!open && <span className="ml-2 text-slate-600">{split!.folded.map((r) => `${r.term} ${r.today}`).join(" · ")}</span>}
                </button>
                {open && (
                  <ul className="mt-1 space-y-0.5">
                    {split!.folded.map((r) => (
                      <li key={r.term} className="flex items-center gap-2 text-[11px] text-slate-400">
                        <span className="text-slate-300">{r.term}</span>
                        <span className={`text-[8.5px] font-bold tracking-wider border rounded px-1 ${TAG_CLS[r.tag]}`}>{r.tagText}</span>
                        <span className="ml-auto tabular-nums"><Spark v={r.spark} />{r.today} today vs {r.normal < 1 ? r.normal.toFixed(1) : Math.round(r.normal)}{r.hits24 ? ` · 24 h ${whereLine(r.where)}` : ""}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )}
          </ul>
        </>
      )}
    </Shell>
  );
}

function Shell({ children, onOpenNews }: { children: React.ReactNode; onOpenNews: () => void }) {
  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/40 overflow-hidden" data-watchlist-today>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 border-b border-slate-800 bg-slate-800/30">
        <h3 className="text-[11px] font-bold uppercase tracking-widest text-slate-300">Your watchlist today</h3>
        <span className="text-[11px] text-slate-500">terms you told the app to watch, and what they caught</span>
        <button type="button" onClick={onOpenNews} className="ml-auto text-[10px] font-semibold uppercase tracking-wider text-slate-500 hover:text-emerald-400">News →</button>
      </div>
      {children}
    </section>
  );
}
