"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { sharedGet } from "@/lib/sharedGet";
import type { ForceAssessment } from "@/lib/forceProtection";
import {
  buildRightNow, rollSeen, parseSeenState, spectrumSig, BADGE_WORD, BADGE_MEANS,
  type Badge, type RnBlock, type RnDelta, type RnBoard, type RnSpectrum, type RnAccess, type RnDoor, type SeenBaseline,
} from "@/lib/rightNow";

// Right Now — five plain questions, each answered in words with a WORD badge
// (lib/rightNow; Glance redesign phase 2, docs/mockups/glance-v2.html). It
// replaced the eight colour-coded StatusRow tiles: "I see lots of colors, but
// the wording doesn't cue me what I am looking at" (review 2026-12-21).
//
// What it reads, all deterministic and server-cached, no model call:
//   /api/oe-delta       the levels seen at the last look (posture, SITREP
//                       LEDs, I&W) — and reading it MOVES the look, so it is
//                       asked once per visit and again after 30 min away
//   /api/warning        the boards with their drivers
//   /api/spectrum       PNT · cyber · space weather · KEV
//   /api/alerts/check   the "would page you" list in the header
//   /api/family/week    the family count on the Yours line
// Posture, the SITREP summaries and the access items come from Glance.

type Nav = (tab: "glance" | "news" | "calendar" | "email" | "docs" | "osint" | "markets" | "weather" | "family") => void;

export interface RightNowField { icao: string; label: string; status: Record<string, string>; driver: string; worse: string[] }
interface AlertLite { id: string; severity: string; title: string }
interface FamilyWeek { empty?: boolean; lapsed?: { title: string }[]; dueSoon?: { title: string }[] }
interface SpectrumLite {
  pending?: boolean; led: string; line: string;
  pnt: { state: string; live: boolean; problemId: string } | null;
  cyber: { state: string; live: boolean; problemId: string } | null;
  spaceWx: { live: boolean; led: string; severe: { scale: string; level: number }[] };
  edge: { declared: boolean; live: boolean; led: string; hits: unknown[] };
}

const SEEN_KEY = "glance.rightnow.seen";
const LOOK_AGAIN_MS = 30 * 60_000;
const emit = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));
const visible = () => typeof document === "undefined" || document.visibilityState === "visible";

/** One feed on its own clock (the StatusRow pattern): a slow route holds
 *  only its own block; `pending` is re-asked; refreshed every 5 min while the
 *  page is visible. */
function useFeed<T>(url: string, accept: (x: unknown) => T | null, active: boolean, opts?: { pendingRetryMs?: number; everyMs?: number }): T | null {
  const [v, setV] = useState<T | null>(null);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let last = 0;
    const load = async (attempt = 0) => {
      if (!visible()) return;
      last = Date.now();
      const r = await sharedGet(url);
      if (cancelled) return;
      const x = r.ok ? r.body : null;
      const val = x == null ? null : accept(x);
      if (val != null) setV(val);
      const pending = !!(x && typeof x === "object" && (x as { pending?: boolean }).pending);
      if ((pending || x == null) && attempt < 3 && opts?.pendingRetryMs) retry = setTimeout(() => load(attempt + 1), opts.pendingRetryMs);
    };
    void load();
    const every = opts?.everyMs ?? 5 * 60_000;
    const id = setInterval(() => { void load(); }, every);
    const onVis = () => { if (visible() && Date.now() - last > Math.min(every, LOOK_AGAIN_MS)) void load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { cancelled = true; clearInterval(id); if (retry) clearTimeout(retry); document.removeEventListener("visibilitychange", onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, active]);
  return v;
}

function spectrumInput(s: SpectrumLite | null, boards: RnBoard[] | null): RnSpectrum | null {
  if (!s) return null;
  const rank: Record<string, number> = { confirmed: 3, active: 2, watching: 1, dormant: 0 };
  const cyberLead = s.cyber && s.cyber.live && s.cyber.state !== "dormant" && rank[s.cyber.state] >= rank[s.pnt?.state ?? "dormant"];
  const lead = cyberLead ? { k: "cyber" as const, v: s.cyber! } : s.pnt && s.pnt.live && s.pnt.state !== "dormant" ? { k: "pnt" as const, v: s.pnt } : null;
  const board = lead ? boards?.find((b) => b.problemId === lead.v.problemId)?.label : undefined;
  const severe = s.spaceWx.severe;
  const headline = severe.length ? `Space weather ${severe.map((x) => `${x.scale}${x.level}`).join("/")}`
    : lead ? (lead.k === "pnt" ? `GPS interference ${lead.v.state}${board ? ` · ${board.split(" · ").pop()}` : ""}` : `Cyber pressure ${lead.v.state}${board ? ` · ${board.split(" · ").pop()}` : ""}`)
    : s.edge.hits.length ? `${s.edge.hits.length} exploited flaw${s.edge.hits.length === 1 ? "" : "s"} on your vendors`
    : s.led === "u" ? "Sources not answering" : "Nothing degraded";
  const why = severe.length ? "A storm at scale 3+ degrades HF, GPS approaches and SATCOM — see the impact rows."
    : lead ? `${lead.k === "pnt" ? "PNT" : "Cyber"} indicator ${lead.v.state} on the ${board ?? "board"}${lead.k === "pnt" ? ": expect GPS approaches nearby to be unreliable." : "."}`
    : s.edge.hits.length ? "Known-exploited vulnerabilities (CISA KEV) on the edge vendors you declared."
    : s.line;
  const others: string[] = [];
  if (lead?.k !== "cyber" && s.cyber) others.push(`cyber ${s.cyber.live ? s.cyber.state : "UNKNOWN"}`);
  if (lead?.k !== "pnt" && s.pnt) others.push(`GPS ${s.pnt.live ? s.pnt.state : "UNKNOWN"}`);
  if (!severe.length) others.push(`space weather ${s.spaceWx.live ? (s.spaceWx.led === "g" ? "quiet" : s.spaceWx.led === "a" ? "elevated" : "UNKNOWN") : "UNKNOWN"}`);
  if (!s.edge.hits.length) others.push(s.edge.declared ? "no KEV on your vendors" : "no vendors declared");
  return { led: s.led, headline, why, problemId: lead?.v.problemId, boardLabel: board, others, pending: s.pending, spaceWeather: severe.length > 0 || s.spaceWx.led === "a" };
}

const BADGE_CLS: Record<Badge, string> = {
  look: "bg-red-600 text-white",
  watch: "bg-amber-500 text-amber-950",
  known: "border-[1.5px] border-red-500 text-red-300",
  clear: "border border-emerald-500/50 text-emerald-300",
  nodata: "border border-dashed border-slate-500 text-slate-300",
  loading: "border border-slate-700 text-slate-500",
};
const BLOCK_CLS: Record<Badge, string> = {
  look: "border-red-500/65 bg-gradient-to-b from-red-500/[0.12] to-slate-900/50",
  watch: "border-amber-500/55 bg-gradient-to-b from-amber-500/[0.08] to-slate-900/50",
  known: "border-red-500/45 bg-transparent",
  clear: "border-emerald-500/30 bg-slate-900/40",
  nodata: "border-dashed border-slate-600 bg-slate-900/40",
  loading: "border-slate-800 bg-slate-900/40",
};
const HEAD_CLS: Record<Badge, string> = { look: "text-white", watch: "text-white", known: "text-red-300", clear: "text-slate-200", nodata: "text-slate-200", loading: "text-slate-500" };

export function BadgePill({ badge, className = "" }: { badge: Badge; className?: string }) {
  return <span title={badge === "loading" ? "a source is still being read" : BADGE_MEANS[badge]} className={`inline-block text-[9.5px] font-extrabold tracking-[0.1em] px-1.5 py-0.5 rounded whitespace-nowrap ${BADGE_CLS[badge]} ${className}`}>{BADGE_WORD[badge]}</span>;
}

export default function RightNow({
  forceWatch, forceLoaded, sitreps, sitrepsLoaded, access, tasks, onNavigate, onOpenAccess, active = true,
}: {
  forceWatch: ForceAssessment[];
  forceLoaded: boolean;
  sitreps: RightNowField[];
  sitrepsLoaded: boolean;
  access: RnAccess[] | null;
  tasks?: { due: number; overdue: number; asks: number; items?: string[]; askItems?: string[] };
  onNavigate: Nav;
  onOpenAccess: () => void;
  active?: boolean;
}) {
  const delta = useFeed<RnDelta>("/api/oe-delta", (x) => (x && typeof (x as { sinceDay?: unknown }).sinceDay === "string" ? (x as RnDelta) : null), active, { everyMs: LOOK_AGAIN_MS });
  const boards = useFeed<RnBoard[]>("/api/warning", (x) => (Array.isArray((x as { problems?: unknown }).problems) ? (x as { problems: RnBoard[] }).problems : null), active, { pendingRetryMs: 10_000 });
  const spectrumRaw = useFeed<SpectrumLite>("/api/spectrum", (x) => (x && typeof (x as { led?: unknown }).led === "string" ? (x as SpectrumLite) : null), active, { pendingRetryMs: 10_000 });
  const alerts = useFeed<AlertLite[]>("/api/alerts/check", (x) => {
    const b = x as { alerts?: unknown; pending?: boolean };
    return Array.isArray(b.alerts) && !(b.pending && b.alerts.length === 0) ? (b.alerts as AlertLite[]) : null;
  }, active, { pendingRetryMs: 10_000 });
  const cues = useFeed<{ lines: string[]; pending?: boolean }>("/api/osint/cues?summary=1", (x) => (x && Array.isArray((x as { lines?: unknown }).lines) ? (x as { lines: string[] }) : null), active, { pendingRetryMs: 15_000 });
  const family = useFeed<FamilyWeek>("/api/family/week", (x) => (x && typeof x === "object" ? (x as FamilyWeek) : null), active);

  const spectrum = useMemo(() => spectrumInput(spectrumRaw, boards), [spectrumRaw, boards]);

  // What access + spectrum showed at the last look, in this browser
  // (lib/rightNow rollSeen — the OE look's one-hour session rule).
  const [seen, setSeen] = useState<SeenBaseline | null>(null);
  const seenReady = useRef(false);
  const accessKey = access ? access.map((a) => a.id).sort().join("|") : null;
  const specKey = spectrumSig(spectrum);
  useEffect(() => {
    if (!active || accessKey === null || specKey === null) return;
    let state = null;
    try { state = parseSeenState(JSON.parse(localStorage.getItem(SEEN_KEY) || "null")); } catch { state = null; }
    const { baseline, next } = rollSeen(state, { access: accessKey ? accessKey.split("|") : [], spectrum: specKey }, Date.now());
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(next)); } catch { /* per-browser convenience only */ }
    if (!seenReady.current || baseline?.at !== seen?.at) { setSeen(baseline); seenReady.current = true; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, accessKey, specKey]);

  const result = useMemo(() => buildRightNow({
    nowMs: Date.now(),
    delta,
    boards,
    fields: sitrepsLoaded ? sitreps : null,
    places: forceLoaded ? forceWatch.map((a) => ({ id: a.id, kind: a.kind, label: a.label, country: a.country, composite: a.composite, previousComposite: a.previousComposite, chronicity: a.chronicity ? { streak: a.chronicity.streak, label: a.chronicity.label } : null, topDriver: a.topDriver })) : null,
    access,
    spectrum,
    seen,
    cues: cues?.lines ?? null,
  }), [delta, boards, sitreps, sitrepsLoaded, forceWatch, forceLoaded, access, spectrum, seen, cues]);

  const [pagerOpen, setPagerOpen] = useState(false);
  const pagerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!pagerOpen) return;
    const close = (e: MouseEvent) => { if (pagerRef.current && !pagerRef.current.contains(e.target as Node)) setPagerOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setPagerOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [pagerOpen]);

  const go = (d: RnDoor | null) => {
    if (!d) return;
    if (d.kind === "board") { onNavigate("osint"); emit("osint:set-pane", "watch"); setTimeout(() => emit("watch:focus", { kind: "iw", id: d.id }), 160); }
    else if (d.kind === "field") { onNavigate("osint"); emit("osint:set-pane", "watch"); setTimeout(() => emit("watch:focus", { kind: "sitrep", id: d.icao }), 160); }
    else if (d.kind === "country") { onNavigate("osint"); emit("osint:set-pane", "regional"); setTimeout(() => emit("regional:select", d.country), 160); }
    else if (d.kind === "access") { onOpenAccess(); setTimeout(() => document.getElementById("glance-access")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80); }
    else if (d.kind === "weather") onNavigate("weather");
    else onNavigate("osint");
  };

  const reds = (alerts ?? []).filter((a) => a.severity === "red").length;
  const lapsed = family?.lapsed?.length ?? 0;
  const dueSoon = family?.dueSoon?.length ?? 0;
  const showFamily = !!family && !(family.empty && !lapsed && !dueSoon);

  return (
    <section aria-label="Right now — five questions" className="rounded-2xl border border-slate-700/80 bg-gradient-to-b from-[#0b1324] to-[#080e1c] overflow-hidden" data-rightnow>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5 border-b border-slate-800">
        <span className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-slate-100">Right now</span>
        <span className="text-[13px] font-bold text-white" data-rn-summary title="The world you watch, in five questions">{result.summary}</span>
        {result.sinceLabel && <span className="text-[11px] text-slate-500">{result.sinceLabel}</span>}
        <div ref={pagerRef} className="relative ml-auto">
          <button
            type="button"
            onClick={() => setPagerOpen((v) => !v)}
            aria-expanded={pagerOpen}
            data-pager
            className={`text-[11px] rounded-full px-2.5 py-0.5 border whitespace-nowrap ${!alerts ? "border-slate-700 text-slate-500" : reds ? "border-red-500/40 bg-red-500/[0.07] text-red-200" : alerts.length ? "border-amber-500/40 text-amber-200" : "border-slate-700 text-slate-400"}`}
            title="Conditions that would send a push alert right now"
          >
            {!alerts ? "alerts …" : alerts.length === 0 ? "nothing would page you" : `● ${alerts.length} would page you ${pagerOpen ? "▴" : "▾"}`}
          </button>
          {pagerOpen && alerts && alerts.length > 0 && (
            <div className="absolute right-0 top-full mt-1 z-30 w-[min(92vw,26rem)] rounded-lg border border-slate-700 bg-slate-950 shadow-xl p-2 space-y-1" role="menu">
              {alerts.slice(0, 12).map((a) => (
                <div key={a.id} className="flex items-start gap-2 text-[12px] text-slate-200">
                  <span className={`mt-1.5 w-1.5 h-1.5 rounded-full flex-shrink-0 ${a.severity === "red" ? "bg-red-500" : "bg-amber-400"}`} aria-hidden />
                  <span className="min-w-0">{a.title}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5 p-3.5">
        {result.blocks.map((b) => <Block key={b.key} b={b} onGo={() => go(b.door)} />)}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 px-3.5 pb-2.5 -mt-1 max-sm:hidden" data-rn-legend>
        {(["look", "watch", "known", "nodata"] as const).map((b) => (
          <span key={b} className="inline-flex items-center gap-1.5 text-[10.5px] text-slate-500 whitespace-nowrap"><BadgePill badge={b} />{BADGE_MEANS[b]}</span>
        ))}
      </div>

      {(result.better.length > 0 || result.dark.length > 0) && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3.5 py-2 border-t border-slate-800 text-[11px] text-slate-400" data-rn-better>
          {result.better.length > 0 && <><span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-emerald-400">Better since your look</span><span>{result.better.join(" · ")}</span></>}
          {result.dark.length > 0 && <span className="text-slate-500">· went dark: {result.dark.join(", ")} (UNKNOWN, not clear)</span>}
        </div>
      )}

      {(tasks || showFamily) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2 border-t border-slate-800 bg-violet-950/[0.12] text-[11.5px]" data-rn-yours>
          <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-violet-300">Yours</span>
          {tasks && (
            <button type="button" onClick={() => onNavigate("calendar")} className="hover:text-white text-slate-300" title={(tasks.items ?? []).join("\n") || "Tasks"}>
              {tasks.overdue ? <span className="text-red-300 font-semibold">{tasks.overdue} overdue</span> : tasks.due ? `${tasks.due} due` : "no tasks due"}
              {tasks.due > tasks.overdue && tasks.overdue ? ` · ${tasks.due - tasks.overdue} due` : ""}
            </button>
          )}
          {tasks && tasks.asks > 0 && <button type="button" onClick={() => onNavigate("email")} className="text-slate-300 hover:text-white" title={(tasks.askItems ?? []).join("\n")}>· {tasks.asks} mail ask{tasks.asks === 1 ? "" : "s"}</button>}
          {showFamily && (
            <button type="button" onClick={() => onNavigate("family")} className="text-slate-300 hover:text-white">
              · family {lapsed ? <span className="text-red-300 font-semibold">{lapsed} past due</span> : dueSoon ? `${dueSoon} due soon` : "clear"}
            </button>
          )}
          <span className="ml-auto text-slate-500 text-[10.5px]">listed in Needs you ↓</span>
        </div>
      )}
    </section>
  );
}

function Block({ b, onGo }: { b: RnBlock; onGo: () => void }) {
  const quiet = b.badge !== "look";
  // A block with nowhere to go (still reading) is a box, not a disabled button.
  const Tag = b.door ? "button" : "div";
  return (
    <Tag
      {...(b.door ? { type: "button" as const, onClick: onGo } : {})}
      data-rn-block={b.key}
      data-badge={b.badge}
      className={`text-left rounded-xl border p-3 grid gap-1.5 content-start min-w-0 transition-colors ${b.door ? "hover:bg-slate-800/40" : ""} ${BLOCK_CLS[b.badge]}`}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-slate-400">{b.label}</span>
          <span className="block text-[11px] text-slate-500">{b.question}</span>
        </span>
        <BadgePill badge={b.badge} className="flex-shrink-0" />
      </span>
      <span className={`text-[15px] font-extrabold leading-snug ${HEAD_CLS[b.badge]}`}>{b.headline}</span>
      {b.why && <span className={`text-[11.5px] leading-relaxed text-slate-300 ${quiet ? "max-sm:hidden" : ""}`}>{b.why}</span>}
      {b.also.length > 0 && <span className={`text-[10.5px] leading-relaxed text-slate-500 border-t border-slate-800 pt-1.5 ${quiet ? "max-sm:hidden" : ""}`}>Also: {b.also.join(" · ")}</span>}
      {b.door && <span className="text-[11px] font-bold text-sky-300">{b.doorLabel}</span>}
    </Tag>
  );
}
