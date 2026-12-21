"use client";

import { useEffect, useMemo, useState } from "react";
import { BriefIcon } from "@/lib/icons";
import type { Tab } from "@/components/layout/TabBar";
import { sharedGet } from "@/lib/sharedGet";
import { toast } from "@/lib/feedback";
import { getBriefState, subscribeBrief, checkBriefStatus, retryBriefing } from "@/lib/briefingPrefetch";
import { AREA_LABEL, AREA_TAB, normalizeAreas, sinceBrief, focusIsTask, focusTaskTitle, olderLabel, WRITING_FALLBACK_MS, type BriefArea, type SinceAlert } from "@/lib/briefExtras";

// The morning brief on Glance (2026-12-21, Glance redesign phase 3). The
// card is never stuck: while today's brief writes it says so with how long,
// and after three minutes (or on a failure, with the reason and ↻ retry)
// the newest OLDER brief stays on screen marked YESTERDAY / EARLIER. Once
// written it says when and what it read, and "Since this brief" lists the
// alerts first seen AFTER it was written (a comparison of two times, no
// model call). Each key development carries a where-to-look tag that opens
// that surface; each suggested focus has ＋ task (✓ when it already is
// one); the rising threads sit in the footer. Pure rules: lib/briefExtras.ts.

export interface GlanceBriefing {
  headline: string;
  generatedAtMs?: number;
  weather?: string[];
  keyDevelopments: string[];
  keyAreas?: (string | null)[];
  suggestedFocus: string[];
  inputs?: { articles: number; newsletters: number; osint: number; events: number };
}

const AREA_CLS: Record<BriefArea, string> = {
  iw: "text-amber-200 border-amber-400/40 bg-amber-500/10",
  posture: "text-red-200 border-red-400/35 bg-red-500/10",
  airfield: "text-sky-200 border-sky-400/40 bg-sky-500/10",
  weather: "text-cyan-200 border-cyan-400/35 bg-cyan-500/10",
  cyber: "text-fuchsia-200 border-fuchsia-400/35 bg-fuchsia-500/10",
  space: "text-indigo-200 border-indigo-400/40 bg-indigo-500/10",
  economy: "text-lime-200 border-lime-400/35 bg-lime-500/10",
  news: "text-slate-300 border-slate-600 bg-slate-800/60",
};

// Times in the EFFECTIVE zone (the TDY's while away), the schedule's own rule.
const hhmm = (ms: number, zone: string) => { try { return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone }); } catch { return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); } };
const ago = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 60 ? `${m} m` : `${Math.round(m / 60)} h`; };

export default function BriefCard({ briefing, warming, zone, inputs, taskTitles, risingThreads, onTaskCreated, onNavigate, onOpenBrief, onOpenDigest }: {
  briefing: GlanceBriefing | null;
  warming: boolean;
  zone: string;
  inputs: { articles: unknown[]; newsletters: unknown[]; events: unknown[]; osint: unknown[] };
  taskTitles: string[];
  risingThreads: { date: string; labels: string[] } | null;
  onTaskCreated: (task: unknown) => void;
  onNavigate: (tab: Tab) => void;
  onOpenBrief: () => void;
  onOpenDigest: () => void;
}) {
  const [, setTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(true);
  const [alerts, setAlerts] = useState<SinceAlert[]>([]);
  const [adding, setAdding] = useState<Record<string, "busy" | "done">>({});

  useEffect(() => {
    try { setOpen(localStorage.getItem("glance.briefOpen.v2") !== "0"); } catch { /* ignore */ }
    const off = subscribeBrief(() => setTick((t) => t + 1));
    checkBriefStatus();
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => { off(); clearInterval(t); };
  }, []);
  useEffect(() => { try { localStorage.setItem("glance.briefOpen.v2", open ? "1" : "0"); } catch { /* ignore */ } }, [open]);

  // The alert list RightNow already reads (sharedGet dedupes the request).
  useEffect(() => {
    let alive = true;
    const load = () => sharedGet<{ alerts?: SinceAlert[] }>("/api/alerts/check").then((r) => { if (alive && r.ok && Array.isArray(r.body?.alerts)) setAlerts(r.body!.alerts!); });
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 5 * 60_000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const { state, older } = getBriefState();
  const olderB = older?.briefing as GlanceBriefing | undefined;
  const writingLong = state.status === "writing" && now - state.startedAt > WRITING_FALLBACK_MS;
  const showOlder = !briefing && !!olderB && (writingLong || state.status === "failed");
  const b: GlanceBriefing | null = briefing ?? (showOlder ? olderB! : null);
  const olderTag = showOlder && older ? olderLabel(older.generatedAt || olderB?.generatedAtMs || 0, now, zone) : null;

  const since = useMemo(() => (briefing ? sinceBrief(alerts, briefing.generatedAtMs) : []), [alerts, briefing]);
  const areas = b ? (b.keyAreas?.length ? normalizeAreas(b.keyAreas, b.keyDevelopments?.length ?? 0) : []) : [];
  const failed = !briefing && state.status === "failed";

  const meta = briefing?.generatedAtMs
    ? `written ${hhmm(briefing.generatedAtMs, zone)} (${ago(now - briefing.generatedAtMs)} ago)${briefing.inputs ? ` · ${briefing.inputs.articles} articles · ${briefing.inputs.newsletters} newsletters · ${briefing.inputs.osint} OSINT signals` : ""}`
    : state.status === "writing" ? `today's still writing · ${ago(now - state.startedAt)}` : "";

  const addTask = async (focus: string) => {
    if (adding[focus]) return;
    setAdding((a) => ({ ...a, [focus]: "busy" }));
    try {
      const r = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: focusTaskTitle(focus), notes: "From the morning brief's suggested focus" }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setAdding((a) => ({ ...a, [focus]: "done" }));
      if (j.task) onTaskCreated(j.task);
      toast.ok("Added to your tasks.");
    } catch (e) {
      setAdding((a) => { const n = { ...a }; delete n[focus]; return n; });
      toast.error(`Could not add the task: ${(e as Error).message}`);
    }
  };

  const jumpRightNow = () => document.querySelector("[data-rightnow]")?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <section data-brief-card data-brief-state={briefing ? "today" : showOlder ? "older" : state.status}
      className={`min-w-0 rounded-lg border overflow-hidden ${failed ? "border-red-500/40 bg-red-500/[0.03]" : "border-emerald-500/30 bg-emerald-500/5"}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-2.5">
        <span className="flex items-center gap-1.5 text-emerald-400 text-[11px] font-bold uppercase tracking-widest flex-shrink-0">
          <BriefIcon size={14} strokeWidth={2.5} className="leading-none" /> Morning brief
        </span>
        {meta && <span data-brief-meta className={`text-[10px] font-mono ${state.status === "writing" && !briefing ? "text-amber-300" : "text-slate-500"}`}>{meta}</span>}
        {failed && <span data-brief-failed className="text-[10.5px] text-red-300 min-w-0">today&apos;s brief failed: {state.reason}</span>}
        <span className="flex gap-2 flex-shrink-0 ml-auto">
          {failed && (
            <button onClick={() => retryBriefing(inputs.articles, inputs.newsletters, inputs.events, inputs.osint)} className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-md">↻ Retry</button>
          )}
          {b && ((b.suggestedFocus?.length ?? 0) > 0 || (b.keyDevelopments?.length ?? 0) > 0) && (
            <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="text-[10px] font-semibold text-slate-500 hover:text-emerald-300 whitespace-nowrap">
              {open ? "▴ fold" : `▾ ${(b.keyDevelopments?.length ?? 0) + (b.suggestedFocus?.length ?? 0)} points`}
            </button>
          )}
          <button onClick={onOpenBrief} className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-md whitespace-nowrap">Full brief</button>
          <button onClick={onOpenDigest} className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-md whitespace-nowrap">Digest</button>
        </span>
      </div>

      <div className={`px-4 pt-1.5 pb-2.5 ${showOlder ? "opacity-75" : ""}`}>
        <p className={`font-semibold text-slate-100 leading-snug ${open ? "text-[15px] sm:text-base" : "text-[13.5px] line-clamp-2"}`}>
          {olderTag && <span data-brief-older className="mr-2 align-middle text-[9px] font-extrabold tracking-wider rounded px-1.5 py-0.5 bg-slate-700 text-slate-200">{olderTag}</span>}
          {b ? b.headline
            : warming ? "Pulling your news, mail and calendar together…"
            : state.status === "writing" ? "Today's brief is being written from the news, newsletters and OSINT signals."
            : failed ? "No earlier brief to show in its place."
            : "Your brief is being generated from today's news and newsletters."}
        </p>
        {since.length > 0 && (
          <p data-brief-since className="mt-1.5 text-[11.5px] text-amber-200/90 border border-dashed border-amber-500/40 rounded px-2 py-1">
            <b className="text-amber-300">Since this brief:</b>{" "}
            {since.map((a, i) => <span key={a.id}>{i > 0 && " · "}<span className={a.severity === "red" ? "text-red-300" : ""}>{a.title.replace(/^⬆\s*/, "")}</span>{a.firstSeenMs ? ` ${hhmm(a.firstSeenMs, zone)}` : ""}</span>)}
            {" · "}<button onClick={jumpRightNow} className="underline decoration-dotted text-amber-300 hover:text-amber-100">see Right Now ↓</button>
          </p>
        )}
      </div>

      {open && b && ((b.keyDevelopments?.length ?? 0) > 0 || (b.suggestedFocus?.length ?? 0) > 0 || (b.weather?.length ?? 0) > 0) && (
        <div className={`px-4 pb-3 pt-2.5 border-t border-emerald-500/15 grid gap-x-6 gap-y-3 md:grid-cols-2 ${showOlder ? "opacity-70" : ""}`}>
          {(b.weather?.length ?? 0) > 0 && (
            <div className="min-w-0 md:col-span-2">
              <p className="text-[9px] font-bold uppercase tracking-widest text-sky-400/80 mb-1.5">Weather &amp; travel</p>
              <ul className="space-y-1 sm:columns-2 sm:gap-6">
                {b.weather!.slice(0, 4).map((w, i) => (
                  <li key={i} className="flex gap-2 text-[13px] text-slate-300 leading-snug break-inside-avoid"><span className="text-sky-500 mt-0.5 flex-shrink-0">☼</span><span className="min-w-0">{w}</span></li>
                ))}
              </ul>
            </div>
          )}
          {(b.keyDevelopments?.length ?? 0) > 0 && (
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-widest text-emerald-500/80 mb-1.5">Key developments{olderTag ? ` (${olderTag.toLowerCase()})` : ""}</p>
              <ul className="space-y-1.5">
                {b.keyDevelopments.slice(0, 5).map((d, i) => {
                  const a = areas[i] ?? null;
                  return (
                    <li key={i} className="flex gap-2 text-sm text-slate-300 leading-snug">
                      {a ? (
                        <button data-brief-area={a} onClick={() => onNavigate(AREA_TAB[a])} title={`Open ${AREA_LABEL[a]}`}
                          className={`mt-0.5 flex-shrink-0 self-start text-[8.5px] font-bold uppercase tracking-wider rounded border px-1 py-px ${AREA_CLS[a]}`}>{AREA_LABEL[a]}</button>
                      ) : <span className="text-slate-500 mt-0.5 flex-shrink-0">•</span>}
                      <span className="min-w-0">{d}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {(b.suggestedFocus?.length ?? 0) > 0 && (
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-widest text-emerald-500/80 mb-1.5">Suggested focus{olderTag ? ` (${olderTag.toLowerCase()})` : ""}</p>
              <ul className="space-y-1.5">
                {b.suggestedFocus.slice(0, 4).map((f, i) => {
                  const inTasks = adding[f] === "done" || focusIsTask(f, taskTitles);
                  return (
                    <li key={i} className="flex gap-2 text-sm text-slate-300 leading-snug">
                      <span className="text-emerald-500 mt-0.5 flex-shrink-0">▸</span>
                      <span className="min-w-0 flex-1">{f}</span>
                      {!showOlder && (inTasks
                        ? <span data-focus-task="done" className="flex-shrink-0 self-start text-[9.5px] text-violet-300/80 whitespace-nowrap mt-0.5">✓ in tasks</span>
                        : <button data-focus-task="add" disabled={adding[f] === "busy"} onClick={() => addTask(f)} title="Add this to your Google Tasks"
                            className="flex-shrink-0 self-start text-[9.5px] font-semibold text-violet-300 hover:text-violet-100 border border-violet-400/30 hover:border-violet-300/60 rounded px-1.5 py-px whitespace-nowrap mt-0.5 disabled:opacity-50">{adding[f] === "busy" ? "adding…" : "＋ task"}</button>)}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {risingThreads && risingThreads.labels.length > 0 && (
        <button data-brief-threads onClick={() => onNavigate("news")} title={`Threads rising on the News tab's ${risingThreads.date} board`}
          className="w-full text-left flex flex-wrap items-center gap-1.5 px-4 py-1.5 border-t border-emerald-500/15 bg-amber-500/[0.03] hover:bg-amber-500/[0.07]">
          <span className="text-[9px] font-bold uppercase tracking-widest text-amber-300 mr-1">Rising threads</span>
          {risingThreads.labels.slice(0, 6).map((l) => <span key={l} className="text-[10.5px] text-slate-300 border border-slate-700 rounded px-1.5 py-px">{l}</span>)}
          <span className="ml-auto text-[9px] font-bold uppercase tracking-wider text-slate-500">News →</span>
        </button>
      )}
    </section>
  );
}
