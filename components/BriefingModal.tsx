"use client";

import { useEffect, useMemo, useState } from "react";
import { NewsItem, NewsletterSummary, CalendarEvent, GoogleTask } from "@/lib/types";
import { clientCache } from "@/lib/clientCache";
import type { TrendMover } from "@/lib/trends";
import { suggestTrip, type TripSuggestion } from "@/lib/tripSuggest";
import { CACHE_KEY as BRIEFING_CACHE_KEY, getInflight, watchBrief, getBriefState } from "@/lib/briefingPrefetch";
import { zoneForRequests } from "@/lib/zoneClient";
import { BriefIcon, DigestIcon, CloseIcon } from "@/lib/icons";
import { LED_CLASS, LED_GLOW } from "@/lib/levelTokens";
import { CACHE_KEY as DIGEST_CACHE_KEY, getInflight as getDigestInflight } from "@/lib/digestPrefetch";
import { buildBriefingHTML, buildDigestHTML, openPrintWindow, downloadHTML } from "@/lib/exports";
import type { SitrepSummary } from "@/lib/sitrep";

/** How long the modal waits for the news feed before briefing without it. */
const NEWS_WAIT_MS = 20_000;

interface Briefing {
  headline: string;
  schedule: string[];
  keyDevelopments: string[];
  topStories: string[];
  trends?: string[];   // week-over-week movers narrated from the trend layer
  weather?: string[];  // travel-aware day forecast: home + today's destinations
  connections: string;
  suggestedFocus: string[];
  generatedAtMs?: number;  // generation stamp (baked in server-side)
  generatedTz?: string;
}

interface Digest {
  topTopics: string[];
  readingInsight: string;
  coverageGaps: string;
  nextWeekRecommendations: string[];
}

interface BriefingModalProps {
  open: boolean;
  mode: "briefing" | "digest";
  onClose: () => void;
  articles?: NewsItem[];
  newsletters?: NewsletterSummary[];
  calendarEvents?: CalendarEvent[];
  // The OSINT signals the shell holds — the same input the background
  // prefetch sends. The modal's own POSTs used to omit it, so a brief
  // generated from the modal never had the OSINT section.
  osintTop?: { title: string; priority: string; reason: string; sources: number }[];
  // Pending Google Tasks (from the shell) — renders the deterministic
  // "Your day" block, never baked into the day-cached AI brief.
  tasks?: GoogleTask[];
  // surface_state baseline for the news surface (ms epoch) — drives the
  // "since you last looked" delta line. 0 = unknown, line hidden.
  previousSeenNews?: number;
}

export default function BriefingModal({
  open,
  mode,
  onClose,
  articles = [],
  newsletters = [],
  calendarEvents = [],
  osintTop = [],
  tasks = [],
  previousSeenNews = 0,
}: BriefingModalProps) {
  const [loading, setLoading] = useState(false);
  // The modal opened before the news feed had loaded. Posting then built a
  // brief from ZERO articles — a single force-posture headline that the day
  // cache then locked in (2026-10-04). Wait for articles (the effect re-runs
  // when they land) up to NEWS_WAIT_MS, then post anyway so a dead feed
  // still yields the stopgap brief the upgrade rule can later replace.
  const [newsWaitExpired, setNewsWaitExpired] = useState(false);
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [digest, setDigest] = useState<Digest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tripSuggestion, setTripSuggestion] = useState<TripSuggestion | null>(null);
  const [tripBusy, setTripBusy] = useState(false);
  // Base SITREP block — fetched fresh on every open (never baked into the
  // day-cached brief text, so the LEDs are always current). Best-effort: no
  // configured bases or a failed fetch just hides the section.
  const [sitreps, setSitreps] = useState<SitrepSummary[]>([]);
  // Keep-in-touch contacts due/overdue — the other half of the deterministic
  // "Your day" block. Best-effort, live at open like the SITREP LEDs.
  const [kitDue, setKitDue] = useState<{ id: string; name: string; status: string }[]>([]);
  // Family week ahead — deterministic, live at open, never in the cached AI
  // text. Deliberately reads only what is stored (no Gmail, no model): the
  // brief opens on every device every morning and must never pay.
  type WeekRow = { id: string; title: string; dueISO: string | null; daysUntil: number | null; personId?: string | null };
  type WeekDate = { id: string; title: string; dateISO: string; note?: string; tone: string; kind: string };
  type FamilyWeek = {
    empty: boolean; rollupLine: string | null; undated: number;
    lapsed: WeekRow[]; dueSoon: WeekRow[];
    conflicts: { title: string; reason: string; severity: string }[]; conflictLine: string | null;
    manualBills: WeekDate[]; docs: WeekDate[]; expected: WeekDate[]; covers: string;
  };
  const [week, setWeek] = useState<FamilyWeek | null>(null);

  useEffect(() => {
    if (!open || mode !== "briefing") return;
    fetch("/api/sitrep/summary")
      .then((r) => r.json())
      .then((d) => setSitreps(Array.isArray(d?.bases) ? d.bases : []))
      .catch(() => setSitreps([]));
    fetch("/api/family/week")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setWeek(d && typeof d.empty === "boolean" ? d : null))
      .catch(() => setWeek(null));
    fetch("/api/contacts")
      .then((r) => r.json())
      .then((d: { contacts?: { id: string; name: string; status: string }[] }) =>
        setKitDue((d.contacts ?? []).filter((c) => c.status === "overdue" || c.status === "due").slice(0, 5)))
      .catch(() => setKitDue([]));
  }, [open, mode]);

  // Date-only due comparison (same rule as Glance/Calendar so "due today" agrees).
  const dueTasks = useMemo(() => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    return tasks
      .filter((t) => t.status === "needsAction" && t.due)
      .map((t) => ({ t, state: (t.due as string).substring(0, 10) < today ? "overdue" as const : (t.due as string).substring(0, 10) === today ? "today" as const : "future" as const }))
      .filter((x) => x.state !== "future")
      .sort((a, b) => ((a.t.due ?? "") < (b.t.due ?? "") ? -1 : 1));
  }, [tasks]);

  // Calendar trip auto-suggest (commit 4/4): detect a likely TDY from today's
  // events and offer one-tap "set as your location". Client-side, decoupled
  // from the cached AI brief. Suppressed when a trip is already active or the
  // suggestion was dismissed.
  useEffect(() => {
    if (!open || mode !== "briefing") { setTripSuggestion(null); return; }
    let cancelled = false;
    (async () => {
      try {
        const today = new Date().toLocaleDateString("en-CA"); // local YYYY-MM-DD
        const s = suggestTrip(calendarEvents, today);
        if (!s) return;
        let dismissed: string[] = [];
        try { dismissed = JSON.parse(localStorage.getItem("trip-suggest-dismissed") || "[]"); } catch { /* ignore */ }
        if (dismissed.includes(s.eventId)) return;
        // Don't suggest if a trip is already active.
        const active = await fetch("/api/trips").then((r) => r.json()).then((d) => d.active).catch(() => null);
        if (cancelled || active) return;
        setTripSuggestion(s);
      } catch { /* best-effort */ }
    })();
    return () => { cancelled = true; };
  }, [open, mode, calendarEvents]);

  const acceptTrip = async () => {
    if (!tripSuggestion) return;
    setTripBusy(true);
    try {
      const res = await fetch("/api/trips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ location: tripSuggestion.location, label: tripSuggestion.label, startDate: tripSuggestion.startDate, endDate: tripSuggestion.endDate }),
      });
      if (!res.ok) { setTripBusy(false); return; }
      setTripSuggestion(null);
      // Regenerate the brief so weather + local news reflect the new location.
      refreshBriefing();
    } finally {
      setTripBusy(false);
    }
  };

  const dismissTrip = () => {
    if (!tripSuggestion) return;
    try {
      const prev: string[] = JSON.parse(localStorage.getItem("trip-suggest-dismissed") || "[]");
      localStorage.setItem("trip-suggest-dismissed", JSON.stringify([...new Set([...prev, tripSuggestion.eventId])].slice(-50)));
    } catch { /* ignore */ }
    setTripSuggestion(null);
  };

  // "Since you last looked" delta (P5) — pure client-side: articles newer than
  // the surface_state baseline + the current movers snapshot the TrendStrip
  // already cached. At 0545 the baseline is yesterday's, so this reads as
  // "overnight"; on a later re-open it reads as "since this morning".
  const sinceLast = useMemo(() => {
    if (!open || mode !== "briefing") return null;
    const newArticles = previousSeenNews > 0
      ? articles.filter((a) => {
          const t = Date.parse(a.pubDate);
          return Number.isFinite(t) && t > previousSeenNews;
        }).length
      : 0;
    const movers = (clientCache.peek<TrendMover[]>("trends:movers") ?? [])
      .filter((m) => m.state === "new" || m.state === "rising")
      .slice(0, 3);
    if (newArticles === 0 && movers.length === 0) return null;
    return { newArticles, movers };
  }, [open, mode, articles, previousSeenNews]);

  // Force-regenerate today's briefing (busts both the server-side date cache
  // via ?refresh=1 and the in-memory client cache).
  const refreshBriefing = async () => {
    if (refreshing || loading) return;
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch("/api/briefing?refresh=1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          articles,
          newsletters,
          events: calendarEvents,
          osint: osintTop,
          tz: zoneForRequests(),
        }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      // Still writing in the background (202): wait on the shared poll.
      const b = (res.status === 202 || data.pending) ? await watchBrief(data.startedAt) : data.briefing;
      if (!b) { const st = getBriefState().state; throw new Error(st.status === "failed" ? st.reason : "Today's brief did not finish — retry"); }
      setBriefing(b as Briefing);
      clientCache.set(BRIEFING_CACHE_KEY, b, 15 * 60 * 1000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to refresh");
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!open) { setError(null); setNewsWaitExpired(false); return; }

    setError(null);
    let cancelled = false;
    const controller = new AbortController();

    if (mode === "briefing") {
      // 1. Cache hit — show immediately with no loading state
      const cached = clientCache.peek<Briefing>(BRIEFING_CACHE_KEY);
      if (cached) {
        setBriefing(cached);
        setLoading(false);
        return;
      }

      setLoading(true);

      // 2. In-flight background pre-fetch — await it instead of making a duplicate request
      const inflightPromise = getInflight();
      if (inflightPromise) {
        inflightPromise.then(() => {
          if (cancelled) return;
          const result = clientCache.peek<Briefing>(BRIEFING_CACHE_KEY);
          if (result) { setBriefing(result); }
          else { const st = getBriefState().state; setError(st.status === "failed" ? st.reason : "Failed to generate briefing"); }
        }).finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
      }

      // 3a. No articles yet — the feed is still loading. Do NOT post: that is
      //     how a one-line brief got cached for the day. The effect re-runs
      //     when articles land; after NEWS_WAIT_MS it posts regardless.
      if (articles.length === 0 && !newsWaitExpired) {
        const t = setTimeout(() => { if (!cancelled) setNewsWaitExpired(true); }, NEWS_WAIT_MS);
        return () => { cancelled = true; clearTimeout(t); };
      }

      // 3b. Nothing cached or in-flight — fetch now, with everything the
      //     shell holds (the same inputs the background prefetch sends).
      fetch("/api/briefing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          articles,
          newsletters,
          events: calendarEvents,
          osint: osintTop,
          tz: zoneForRequests(),
        }),
        signal: controller.signal,
      })
        .then(async (r) => ({ r, data: await r.json() }))
        .then(async ({ r, data }) => {
          if (cancelled) return;
          if (data.error) throw new Error(data.error);
          const b = (r.status === 202 || data.pending) ? await watchBrief(data.startedAt) : data.briefing;
          if (cancelled) return;
          if (!b) { const st = getBriefState().state; throw new Error(st.status === "failed" ? st.reason : "Today's brief did not finish — retry"); }
          setBriefing(b as Briefing);
          clientCache.set(BRIEFING_CACHE_KEY, b, 15 * 60 * 1000);
        })
        .catch((e) => {
          if (cancelled || e.name === "AbortError") return;
          setError(e.message ?? "Failed to generate briefing");
        })
        .finally(() => { if (!cancelled) setLoading(false); });
    } else {
      setBriefing(null);
      // Reuse the prefetched digest if it's available; otherwise join an
      // in-flight prefetch or fall back to a fresh fetch.
      const cached = clientCache.peek<Digest>(DIGEST_CACHE_KEY);
      if (cached) {
        setDigest(cached);
        setLoading(false);
      } else if (getDigestInflight()) {
        setLoading(true);
        getDigestInflight()!
          .then(() => {
            if (cancelled) return;
            const result = clientCache.peek<Digest>(DIGEST_CACHE_KEY);
            if (result) setDigest(result);
            else setError("Digest prefetch did not produce a result");
          })
          .finally(() => { if (!cancelled) setLoading(false); });
      } else {
        setLoading(true);
        fetch("/api/digest", { signal: controller.signal })
          .then((r) => r.json())
          .then((data) => {
            if (cancelled) return;
            if (data.error) throw new Error(data.error);
            setDigest(data.digest);
            clientCache.set(DIGEST_CACHE_KEY, data.digest, 30 * 60 * 1000);
          })
          .catch((e) => {
            if (cancelled || e.name === "AbortError") return;
            setError(e.message ?? "Failed to generate digest");
          })
          .finally(() => { if (!cancelled) setLoading(false); });
      }
    }

    return () => { cancelled = true; controller.abort(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, articles.length === 0, newsWaitExpired]);

  if (!open) return null;

  const isBriefing = mode === "briefing";

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-slate-950 border border-slate-700/80 rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 ${
              isBriefing ? "bg-emerald-500/15 border border-emerald-500/30" : "bg-slate-800 border border-slate-700"
            }`}>
              {isBriefing ? (
                <BriefIcon size={16} strokeWidth={2.5} className="text-emerald-400" />
              ) : (
                <DigestIcon size={16} strokeWidth={2.25} className="text-slate-400" />
              )}
            </div>
            <div>
              <h2 className="text-sm font-bold uppercase tracking-widest text-slate-100">
                {isBriefing ? "Morning Brief" : "Weekly Digest"}
              </h2>
              <p className="text-[10px] text-slate-600 font-mono">
                {isBriefing ? "AI-generated situational overview" : "Reading patterns & recommendations"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isBriefing && briefing && (
              <button
                onClick={refreshBriefing}
                disabled={refreshing || loading}
                title="Regenerate today's brief from current articles"
                className="text-[11px] font-mono text-slate-400 hover:text-emerald-400 border border-slate-700 hover:border-emerald-500/40 px-2.5 py-1.5 rounded-md transition-all disabled:opacity-40 disabled:cursor-wait"
              >
                {refreshing ? "↻ …" : "↻ Refresh"}
              </button>
            )}
            {((isBriefing && briefing) || (!isBriefing && digest)) && (
              <>
                <button
                  onClick={() => openPrintWindow(
                    isBriefing ? buildBriefingHTML(briefing!, true) : buildDigestHTML(digest!, true)
                  )}
                  title="Open print-ready PDF view"
                  className="text-[11px] font-mono text-slate-400 hover:text-emerald-400 border border-slate-700 hover:border-emerald-500/40 px-2.5 py-1.5 rounded-md transition-all"
                >
                  PDF
                </button>
                <button
                  onClick={() => downloadHTML(
                    isBriefing ? buildBriefingHTML(briefing!, false) : buildDigestHTML(digest!, false),
                    isBriefing ? "morning-brief" : "weekly-digest"
                  )}
                  title="Download a standalone HTML copy"
                  className="text-[11px] font-mono text-slate-400 hover:text-emerald-400 border border-slate-700 hover:border-emerald-500/40 px-2.5 py-1.5 rounded-md transition-all"
                >
                  HTML
                </button>
              </>
            )}
            <button
              onClick={onClose}
              aria-label="Close"
              className="w-7 h-7 rounded-md inline-flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800"
            >
              <CloseIcon size={14} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {loading && (
            <div className="flex flex-col items-center justify-center py-16 gap-4">
              <div className="flex gap-1.5">
                <span className="w-2.5 h-2.5 bg-emerald-500 rounded-full animate-bounce [animation-delay:0ms]" />
                <span className="w-2.5 h-2.5 bg-emerald-500 rounded-full animate-bounce [animation-delay:150ms]" />
                <span className="w-2.5 h-2.5 bg-emerald-500 rounded-full animate-bounce [animation-delay:300ms]" />
              </div>
              <p className="text-xs text-slate-500 font-mono uppercase tracking-wider">
                {isBriefing
                  ? (articles.length === 0 && !newsWaitExpired ? "Waiting for today's news to load…" : "Generating brief…")
                  : "Analysing reading patterns…"}
              </p>
            </div>
          )}

          {error && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl p-4 text-sm">{error}</div>
          )}

          {!loading && briefing && (
            <div className="space-y-6">
              {/* Headline */}
              {tripSuggestion && (
                <div className="flex items-center gap-2 flex-wrap rounded-lg border border-sky-500/40 bg-sky-500/[0.07] px-3 py-2">
                  <span className="text-sky-300 text-sm">📍</span>
                  <span className="text-xs text-slate-200 leading-snug min-w-0">
                    Looks like you&apos;re in <span className="font-semibold text-sky-200">{tripSuggestion.label}</span>{" "}
                    <span className="font-mono text-[11px] text-slate-400">{tripSuggestion.startDate}→{tripSuggestion.endDate}</span>{" "}
                    <span className="text-slate-500">(from &ldquo;{tripSuggestion.eventTitle.slice(0, 40)}&rdquo;)</span> — set as your current location?
                  </span>
                  <span className="flex-1" />
                  <button
                    type="button"
                    onClick={acceptTrip}
                    disabled={tripBusy}
                    className="px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25 disabled:opacity-40 transition-all flex-shrink-0"
                  >
                    {tripBusy ? "Setting…" : "Set location"}
                  </button>
                  <button
                    type="button"
                    onClick={dismissTrip}
                    disabled={tripBusy}
                    className="text-slate-500 hover:text-slate-300 text-xs flex-shrink-0"
                    title="Dismiss"
                  >
                    ✕
                  </button>
                </div>
              )}

              {sinceLast && (
                <div className="flex items-center gap-2 flex-wrap text-[11px] font-mono bg-slate-900/60 border border-slate-800 rounded-lg px-3 py-1.5">
                  <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Since you last looked</span>
                  {sinceLast.newArticles > 0 && (
                    <span className="text-slate-300">▲ {sinceLast.newArticles} new article{sinceLast.newArticles === 1 ? "" : "s"}</span>
                  )}
                  {sinceLast.movers.map((m) => (
                    <span
                      key={`${m.kind}|${m.term}`}
                      className={m.state === "new" ? "text-rose-300" : "text-emerald-300"}
                      title={`${m.cur} mentions this week vs ${m.prev} last week`}
                    >
                      {m.state === "new" ? "✦" : "▲"} {m.term}
                    </span>
                  ))}
                </div>
              )}

              <div className="bg-emerald-500/8 border border-emerald-500/20 rounded-xl p-4">
                <p className="text-sm font-semibold text-slate-100 leading-relaxed">{briefing.headline}</p>
                {briefing.generatedAtMs ? (
                  <p className="mt-1.5 text-[10px] font-mono text-slate-500" title="This brief is a once-a-day snapshot shared across your devices — ↻ regenerates it. The Base SITREP block below is always live.">
                    generated {new Date(briefing.generatedAtMs).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(briefing.generatedTz ? { timeZone: briefing.generatedTz } : {}) })}
                    {briefing.generatedTz ? ` · ${briefing.generatedTz.split("/").pop()?.replace(/_/g, " ")}` : ""}
                  </p>
                ) : null}
              </div>

              {/* ◎ Your day — deterministic + live at open (like Base SITREP),
                  never part of the cached AI text: overdue/due tasks and
                  keep-in-touch contacts that are due. Hidden when clear. */}
              {(dueTasks.length > 0 || kitDue.length > 0) && (
                <div className="bg-violet-500/[0.06] border border-violet-500/25 rounded-xl p-4">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-violet-300 mb-2">◎ Your day</p>
                  <ul className="space-y-1">
                    {dueTasks.slice(0, 6).map(({ t, state }) => (
                      <li key={t.id} className="flex items-baseline gap-2 text-sm text-slate-200">
                        <span className={`text-[9px] font-bold uppercase tracking-wider flex-shrink-0 ${state === "overdue" ? "text-red-400" : "text-violet-300"}`}>
                          {state === "overdue" ? "overdue" : "today"}
                        </span>
                        <span className="min-w-0 truncate">{t.title}</span>
                      </li>
                    ))}
                    {kitDue.map((c) => (
                      <li key={`kit-${c.id}`} className="flex items-baseline gap-2 text-sm text-slate-300">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-sky-400 flex-shrink-0">reach out</span>
                        <span className="min-w-0 truncate">{c.name}</span>
                        {c.status === "overdue" && <span className="text-[10px] text-slate-500">(overdue)</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {briefing.schedule?.length > 0 && (
                  <BriefSection title="Schedule" items={briefing.schedule} accent="text-amber-400" dot="bg-amber-400" />
                )}
                {briefing.keyDevelopments?.length > 0 && (
                  <BriefSection title="Key Developments" items={briefing.keyDevelopments} accent="text-emerald-400" dot="bg-emerald-400" />
                )}
              </div>

              {/* ⚑ Base SITREP — per-base LEDs + one-line read, fetched live
                  (not part of the day-cached AI text). Quiet bases collapse
                  to a single line so the brief stays short. */}
              {sitreps.length > 0 && (() => {
                const attention = sitreps.filter((s) => Object.values(s.status).some((l) => l === "a" || l === "r") || s.worse.length > 0);
                const quiet = sitreps.filter((s) => !attention.includes(s));
                return (
                  <div>
                    <BriefHeader title="⚑ Base SITREP" />
                    <div className="space-y-2">
                      {attention.map((s) => (
                        <div key={s.icao} className="border border-violet-500/30 bg-violet-500/[.06] rounded-xl px-3.5 py-2.5">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="text-[12px] font-extrabold text-slate-100 tracking-wide">{s.icao}</span>
                            {(["wx", "ops", "threat", "infra", "spectrum"] as const).map((k) => (
                              <span key={k} className="inline-flex items-center gap-1 text-[8px] font-bold tracking-widest text-slate-500">
                                <span className={`w-1.5 h-1.5 rounded-full ${SITREP_LED[s.status[k]] ?? SITREP_LED.u}`} />
                                {k === "threat" ? "THR" : k === "infra" ? "INF" : k === "spectrum" ? "SPC" : k.toUpperCase()}
                              </span>
                            ))}
                          </div>
                          <p className="text-sm text-slate-300 leading-relaxed mt-1.5">{s.line}</p>
                          {s.worse.length > 0 && (
                            <p className="text-[10px] text-amber-400 font-bold uppercase tracking-wider mt-1">▲ {s.worse.join(" · ")} worse than yesterday</p>
                          )}
                        </div>
                      ))}
                      {quiet.length > 0 && (
                        <p className="text-xs text-slate-500 px-1">
                          {quiet.map((s) => s.icao).join(" · ")} — all green, nothing overnight.
                        </p>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* ⚑ Family week ahead — same live-at-open pattern as Base
                  SITREP. Renders only when there is something to say; a quiet
                  week is one line, and it names what it did NOT check. */}
              {week && !week.empty && (
                <div>
                  <BriefHeader title="⚑ Family — week ahead" />
                  <div className="space-y-2">
                    {week.lapsed.length > 0 && (
                      <div className="border border-red-500/30 bg-red-500/[.06] rounded-xl px-3.5 py-2.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-red-300 mb-1">Past due — still open</p>
                        {week.lapsed.map((r) => (
                          <p key={r.id} className="text-sm text-slate-200 leading-relaxed">
                            {r.title}
                            {r.daysUntil !== null && <span className="text-[10px] font-mono text-red-300 ml-2">{-r.daysUntil}d late</span>}
                          </p>
                        ))}
                      </div>
                    )}
                    {week.conflicts.length > 0 && (
                      <div className="border border-violet-500/30 bg-violet-500/[.06] rounded-xl px-3.5 py-2.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-violet-300 mb-1">✈ {week.conflictLine}</p>
                        {week.conflicts.map((c, i) => (
                          <p key={i} className="text-sm text-slate-200 leading-relaxed">{c.title} <span className="text-slate-500">— {c.reason}</span></p>
                        ))}
                      </div>
                    )}
                    {(week.dueSoon.length > 0 || week.manualBills.length > 0 || week.docs.length > 0 || week.expected.length > 0) && (
                      <div className="border border-slate-800 bg-slate-900/60 rounded-xl px-3.5 py-2.5 space-y-1">
                        {week.dueSoon.map((r) => (
                          <p key={r.id} className="text-sm text-slate-300 leading-relaxed">
                            <span className="text-amber-300 mr-1.5">⚑</span>{r.title}
                            <span className="text-[10px] font-mono text-slate-500 ml-2">{r.daysUntil === 0 ? "today" : `${r.daysUntil}d`}</span>
                          </p>
                        ))}
                        {week.manualBills.map((b) => (
                          <p key={b.id} className="text-sm text-slate-300 leading-relaxed">
                            <span className="text-amber-300 mr-1.5">$</span>{b.title}
                            <span className="text-[10px] font-mono text-slate-500 ml-2">{b.dateISO.slice(5)} · manual</span>
                          </p>
                        ))}
                        {week.docs.map((d) => (
                          <p key={d.id} className="text-sm text-slate-300 leading-relaxed">
                            <span className="text-sky-300 mr-1.5">⬒</span>{d.title}
                            <span className="text-[10px] font-mono text-slate-500 ml-2">{d.dateISO.slice(5)}</span>
                          </p>
                        ))}
                        {week.expected.map((d) => (
                          <p key={d.id} className="text-sm text-slate-300 leading-relaxed">
                            <span className="text-sky-300 mr-1.5">⬒</span>{d.title}
                            <span className="text-[10px] font-mono text-slate-500 ml-2">{d.dateISO.slice(5)}</span>
                          </p>
                        ))}
                      </div>
                    )}
                    {week.undated > 0 && (
                      <p className="text-xs text-slate-500 px-1">{week.undated} tracked item{week.undated === 1 ? "" : "s"} with no date given — the email never stated one.</p>
                    )}
                    <p className="text-[10px] text-slate-600 px-1">Covers {week.covers}.</p>
                  </div>
                </div>
              )}

              {(briefing.weather?.length ?? 0) > 0 && (
                <BriefSection title="Weather & travel" items={briefing.weather!} accent="text-sky-400" dot="bg-sky-400" />
              )}

              {briefing.topStories?.length > 0 && (
                <BriefSection title="Top Stories" items={briefing.topStories} accent="text-blue-400" dot="bg-blue-400" />
              )}

              {(briefing.trends?.length ?? 0) > 0 && (
                <BriefSection title="Trending — week over week" items={briefing.trends!} accent="text-rose-400" dot="bg-rose-400" />
              )}

              {briefing.connections && (
                <div>
                  <BriefHeader title="Cross-domain Connections" />
                  <p className="text-sm text-slate-300 leading-relaxed bg-slate-900/60 rounded-xl p-4 border border-slate-800">
                    {briefing.connections}
                  </p>
                </div>
              )}

              {briefing.suggestedFocus?.length > 0 && (
                <BriefSection title="Suggested Focus" items={briefing.suggestedFocus} accent="text-violet-400" dot="bg-violet-400" />
              )}
            </div>
          )}

          {!loading && digest && (
            <div className="space-y-6">
              {digest.topTopics?.length > 0 && (
                <div>
                  <BriefHeader title="Your Top Topics This Week" />
                  <div className="flex flex-wrap gap-2">
                    {digest.topTopics.map((t) => (
                      <span key={t} className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs px-3 py-1 rounded-lg font-mono font-medium">
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {digest.readingInsight && (
                <div>
                  <BriefHeader title="Reading Patterns" />
                  <p className="text-sm text-slate-300 leading-relaxed bg-slate-900/60 rounded-xl p-4 border border-slate-800">
                    {digest.readingInsight}
                  </p>
                </div>
              )}

              {digest.coverageGaps && (
                <div>
                  <BriefHeader title="Coverage Gaps" />
                  <p className="text-sm text-slate-400 leading-relaxed bg-amber-500/5 rounded-xl p-4 border border-amber-500/20">
                    {digest.coverageGaps}
                  </p>
                </div>
              )}

              {digest.nextWeekRecommendations?.length > 0 && (
                <BriefSection
                  title="Recommendations for Next Week"
                  items={digest.nextWeekRecommendations}
                  accent="text-violet-400"
                  dot="bg-violet-400"
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// The SITREP LED colours are the shared tokens (lib/levelTokens) + the glow.
const SITREP_LED: Record<string, string> = {
  g: `${LED_CLASS.g} ${LED_GLOW.g}`,
  a: `${LED_CLASS.a} ${LED_GLOW.a}`,
  r: `${LED_CLASS.r} ${LED_GLOW.r}`,
  u: LED_CLASS.u,
};

function BriefHeader({ title }: { title: string }) {
  return (
    <div className="flex items-center gap-2 mb-3">
      <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">{title}</span>
      <div className="flex-1 h-px bg-slate-800" />
    </div>
  );
}

function BriefSection({ title, items, accent, dot }: {
  title: string;
  items: string[];
  accent: string;
  dot: string;
}) {
  return (
    <div>
      <BriefHeader title={title} />
      <ul className="space-y-2">
        {items.map((item, i) => (
          <li key={i} className="flex gap-3 text-sm text-slate-300">
            <span className={`flex-shrink-0 w-1.5 h-1.5 rounded-full mt-1.5 ${dot}`} />
            <span className="leading-relaxed">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
