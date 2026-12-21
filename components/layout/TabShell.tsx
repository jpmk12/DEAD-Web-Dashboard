"use client";

import { sharedGet } from "@/lib/sharedGet";
import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import TabBar, { Tab } from "./TabBar";
import MobileNavDrawer from "./MobileNavDrawer";
import SessionExpiredBanner from "@/components/SessionExpiredBanner";
import { BriefIcon, DigestIcon, CaptureIcon, PreferencesIcon, MenuIcon, SearchIcon } from "@/lib/icons";
import NewsShell from "@/components/news/NewsShell";
import OSINTTab from "@/components/osint/OSINTTab";
import GlanceTab from "@/components/glance/GlanceTab";
import { lazyClient } from "@/lib/lazyClient";
import { installDoorBuffer } from "@/lib/doorBuffer";
// Loaded on demand: neither is needed for Glance's first paint — the drawer
// is a 150 KB component rendered only while open, and the Family tab mounts
// only when opened (code review 2026-10-07: one 1.2 MB page chunk).
// `lazyClient`, not `next/dynamic`: a lazy chunk here resolved in ~100 ms
// but did not render until the shell re-rendered for an unrelated reason
// (see lib/lazyClient.tsx). Each carries a placeholder so a tap is answered
// at once instead of looking dead while the chunk arrives.
const FamilyTab = lazyClient(() => import("@/components/family/FamilyTab"), () => (
  <div className="px-4 py-6 text-[11px] font-mono uppercase tracking-wider text-slate-500 animate-pulse">Loading Family…</div>
));
const PreferencesDrawer = lazyClient(() => import("@/components/PreferencesDrawer"), () => (
  <>
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40" />
    <div className="fixed top-0 right-0 h-full w-full max-w-md lg:max-w-3xl bg-slate-950 border-l border-slate-800 z-50 flex items-center justify-center text-[11px] font-mono uppercase tracking-wider text-slate-500 animate-pulse">Loading preferences…</div>
  </>
));
// The tab bodies Glance's first paint does not need (review 2026-10-28: the
// page chunk was 306 KB gzip because every tab was a static import). Email
// and Calendar still MOUNT at load — Glance reads the triage and the brief
// waits on the calendar — but their code arrives as its own chunk right
// after hydration. Markets, Docs, Weather and Tools mount on first open.
const tabLoading = (label: string) => function TabLoading() {
  return <div className="px-4 py-6 text-[11px] font-mono uppercase tracking-wider text-slate-500 animate-pulse">Loading {label}…</div>;
};
const CalendarTab = lazyClient(() => import("@/components/calendar/CalendarTab"), tabLoading("Calendar"));
const EmailTab = lazyClient(() => import("@/components/email/EmailTab"), tabLoading("Email"));
const MarketsTab = lazyClient(() => import("@/components/markets/MarketsTab"), tabLoading("Economy"));
const WeatherTab = lazyClient(() => import("@/components/weather/WeatherTab"), tabLoading("Weather"));
const DocumentsTab = lazyClient(() => import("@/components/documents/DocumentsTab"), tabLoading("Docs"));
const ToolsTab = lazyClient(() => import("@/components/tools/ToolsTab"), tabLoading("Tools"));
// Doors into a tab that mounts late are parked until it takes them.
if (typeof window !== "undefined") installDoorBuffer(["docs:open", "docs:search", "watch:focus", "regional:select"]);
// Dialogs that mount on FIRST open and stay mounted after (their state then
// survives a close, as before); none is needed for the first paint.
const BriefingModal = lazyClient(() => import("@/components/BriefingModal"));
const QuickCaptureModal = lazyClient(() => import("@/components/QuickCaptureModal"));
const CommandPalette = lazyClient(() => import("@/components/CommandPalette"));
import TrackPicker from "@/components/TrackPicker";
import AppendPicker from "@/components/AppendPicker";
import SelectionChip from "@/components/SelectionChip";
import FloatingAssistant from "@/components/chat/FloatingAssistant";
import { CalendarEvent, GoogleTask, NewsItem, NewsletterSummary, ThreadsResult } from "@/lib/types";
import { prefetchBriefing } from "@/lib/briefingPrefetch";
import { prefetchDigest } from "@/lib/digestPrefetch";

const VALID_TABS: Tab[] = ["glance", "news", "calendar", "email", "family", "docs", "osint", "markets", "weather", "tools"];

export default function TabShell() {
  const [activeTab, setActiveTab] = useState<Tab>("glance");
  // Weather and Tools mount on FIRST activation and stay mounted after (code
  // review 2026-10-28): hidden-mounted at load they fetched places, METARs,
  // three forecasts per place, space weather, a multi-MB Windy embed and a
  // stored H-hour's whole considerations read for a tab nobody had opened.
  const [seenTabs, setSeenTabs] = useState<ReadonlySet<Tab>>(() => new Set<Tab>(["glance"]));
  useEffect(() => { setSeenTabs((s) => (s.has(activeTab) ? s : new Set(s).add(activeTab))); }, [activeTab]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  // Whether the calendar has reported at least once (even with []). The morning
  // brief must wait for this before generating, or it races the calendar fetch
  // and bakes an empty agenda into the day's cached brief (the "schedule
  // disappeared" bug). A timeout flips it true so a slow/failed calendar never
  // blocks the brief outright.
  const [calendarReady, setCalendarReady] = useState(false);
  const handleEventsLoaded = useCallback((evts: CalendarEvent[]) => {
    setCalendarEvents(evts);
    setCalendarReady(true);
  }, []);
  const [tasks, setTasks] = useState<GoogleTask[]>([]);
  const [tasksRefreshKey, setTasksRefreshKey] = useState(0);
  const [articles, setArticles] = useState<NewsItem[]>([]);
  const [newsletters, setNewsletters] = useState<NewsletterSummary[]>([]);
  // Same discipline as calendarReady, for the other two brief inputs: the
  // brief is day-cached, so the FIRST generation must carry newsletters and
  // OSINT signals or the day's brief is the thin one. Each flips true when
  // its source reports once (even with []), or on a grace timer so a dead
  // Gmail / feed never blocks the brief outright.
  const [newslettersReady, setNewslettersReady] = useState(false);
  const [osintReady, setOsintReady] = useState(false);
  const handleNewslettersChange = useCallback((n: NewsletterSummary[]) => {
    setNewsletters(n);
    setNewslettersReady(true);
  }, []);
  const handleOsintFeedLoaded = useCallback(() => setOsintReady(true), []);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [briefingOpen, setBriefingOpen] = useState(false);
  const [briefingMode, setBriefingMode] = useState<"briefing" | "digest">("briefing");
  const [captureOpen, setCaptureOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [watchlist, setWatchlist] = useState<string[]>([]);

  // "What changed since I last looked": frozen-at-mount snapshot of when the
  // user last viewed each surface. Drives dimming of items older than the
  // snapshot. Bumped on the server after dwell, but the snapshot here stays
  // fixed for the session so things don't dim mid-scroll.
  const [previousSeen, setPreviousSeen] = useState<Record<"email" | "news" | "newsletters" | "osint", number>>({
    email: 0, news: 0, newsletters: 0, osint: 0,
  });
  // Count of new high-priority OSINT signals since last visit — drives the
  // OSINT nav badge. Reported up by OSINTTab (which polls in the background
  // even while hidden).
  const [osintSignals, setOsintSignals] = useState(0);
  // High-priority unread email count, reported up by EmailTab — drives the
  // Email nav badge (decays naturally as mail is marked read).
  const [emailHigh, setEmailHigh] = useState(0);
  // Local watermark for the News badge. previousSeen stays frozen for the
  // session (it drives dimming and must not shift mid-scroll), so the badge
  // keeps its own watermark that advances when the user dwells on News.
  const [newsSeenLocal, setNewsSeenLocal] = useState(0);
  // Top OSINT signals, fed into the morning brief so it reflects monitored feeds.
  // The News tab's threads analysis, handed to the assistant (one assistant).
  const [threads, setThreads] = useState<ThreadsResult | null>(null);
  const [osintTop, setOsintTop] = useState<{ title: string; priority: string; reason: string; sources: number }[]>([]);

  useEffect(() => {
    fetch("/api/surface-state")
      .then((r) => r.json())
      .then((d: { lastSeen?: Record<"email" | "news" | "newsletters" | "osint", number> }) => {
        if (d.lastSeen) setPreviousSeen(d.lastSeen);
      })
      .catch(() => {});
  }, []);

  // Bump the server-side lastSeen after the user dwells on a tab for >5 s.
  // The news tab no longer co-bumps "newsletters" — NewsletterSection bumps
  // its own surface on the first expand of the session, so an unexpanded
  // newsletter section doesn't get falsely marked as seen.
  useEffect(() => {
    const surface: "email" | "news" | null =
      activeTab === "email" ? "email"
      : activeTab === "news" ? "news"
      : null;
    if (!surface) return;
    const t = setTimeout(() => {
      fetch("/api/surface-state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ surface }),
      }).catch(() => {});
      if (surface === "news") setNewsSeenLocal(Date.now());
    }, 5_000);
    return () => clearTimeout(t);
  }, [activeTab]);

  // "New since you last looked" story count for the News tab badge.
  const newsNew = useMemo(() => {
    const seen = Math.max(previousSeen.news, newsSeenLocal);
    if (!seen) return 0;
    return articles.filter((a) => {
      const t = Date.parse(a.pubDate || "");
      return Number.isFinite(t) && t > seen;
    }).length;
  }, [articles, previousSeen.news, newsSeenLocal]);

  // Global ⌘K / Ctrl+K opens the command palette from anywhere. Quick
  // capture (which used to own ⌘K) is an entry inside it.
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Each dialog mounts the first time it opens and stays mounted after.
  const [seenDialogs, setSeenDialogs] = useState({ brief: false, capture: false, palette: false });
  useEffect(() => {
    setSeenDialogs((d) => (d.brief || !briefingOpen) && (d.capture || !captureOpen) && (d.palette || !paletteOpen)
      ? d : { brief: d.brief || briefingOpen, capture: d.capture || captureOpen, palette: d.palette || paletteOpen });
  }, [briefingOpen, captureOpen, paletteOpen]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        // An editor owns ⌘K while it has focus (the Docs editor inserts a link).
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === "TEXTAREA" || t.isContentEditable)) return;
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Palette → shell actions. Same event pattern as `app:navigate`: the
  // palette knows names, the shell owns the modal state.
  useEffect(() => {
    const onCapture = () => setCaptureOpen(true);
    const onBrief = () => { setBriefingMode("briefing"); setBriefingOpen(true); };
    const onDigest = () => { setBriefingMode("digest"); setBriefingOpen(true); };
    const onPrefs = (e: Event) => {
      const group = (e as CustomEvent<string>).detail;
      // The drawer loads on demand and reads `?prefs=` on mount (URL wins
      // over memory), so the section is written first; the event below only
      // matters for a drawer that is already mounted.
      if (typeof group === "string") { try { const u = new URL(window.location.href); u.searchParams.set("prefs", group); window.history.replaceState(null, "", u.toString()); } catch { /* ignore */ } }
      setPrefsOpen(true);
      if (typeof group === "string") setTimeout(() => window.dispatchEvent(new CustomEvent("prefs:focus-group", { detail: group })), 150);
    };
    window.addEventListener("capture:open", onCapture);
    window.addEventListener("brief:open", onBrief);
    window.addEventListener("digest:open", onDigest);
    window.addEventListener("prefs:open", onPrefs);
    return () => {
      window.removeEventListener("capture:open", onCapture);
      window.removeEventListener("brief:open", onBrief);
      window.removeEventListener("digest:open", onDigest);
      window.removeEventListener("prefs:open", onPrefs);
    };
  }, []);

  // Cross-tab navigation for components too deep to hold `onNavigate`.
  // Glance gets the prop because it is a direct child; a card nested inside
  // OSINT → WatchPane would need it drilled three levels for one link, the
  // same prop-drilling the docs properties panel avoided with an event.
  // Validated against VALID_TABS so a stale dispatcher can't blank the shell.
  useEffect(() => {
    const onNav = (e: Event) => {
      const t = (e as CustomEvent<string>).detail;
      if (typeof t === "string" && (VALID_TABS as string[]).includes(t)) setActiveTab(t as Tab);
    };
    window.addEventListener("app:navigate", onNav);
    return () => window.removeEventListener("app:navigate", onNav);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const param = params.get("tab");
    if (VALID_TABS.includes(param as Tab)) setActiveTab(param as Tab);
    // `?prefs=<section>` opens Preferences on that section — the URL-
    // addressable settings a recommendation card or a pasted link can use.
    const prefs = params.get("prefs");
    if (prefs) {
      setPrefsOpen(true);
      setTimeout(() => window.dispatchEvent(new CustomEvent("prefs:focus-group", { detail: prefs })), 150);
    }
    // `?at=CENTCOM/Jordan/OJAQ` — the OSINT board's place (lib/osintPlace.ts);
    // the old `?room=country:Germany` still works. The board reads the param
    // itself once armed; this just lands the user on the Commands pane so it arms.
    if (params.get("at") || params.get("room")) {
      setActiveTab("osint");
      setTimeout(() => window.dispatchEvent(new CustomEvent("osint:set-pane", { detail: "commands" })), 40);
    }
  }, []);

  // Mirror the active tab onto <body> so components with no path to this
  // state (the assistant's ChatPanel) can say where the user is looking.
  useEffect(() => {
    document.body.dataset.tab = activeTab;
  }, [activeTab]);

  const watchlistLoaded = useRef(false);
  const loadWatchlist = useCallback(() => {
    // Shared with the other mount-time readers; a "changed" event asks fresh.
    sharedGet<{ prefs?: { watchlist?: string[] } }>("/api/user-prefs", { fresh: watchlistLoaded.current })
      .then(({ ok, body }) => {
        watchlistLoaded.current = true;
        // A failed read keeps the watchlist held — never clears the ⚑ chips.
        if (!ok || !Array.isArray(body?.prefs?.watchlist)) return;
        setWatchlist(body.prefs.watchlist);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadWatchlist();
    // Accepting a watchlist suggestion on the Sources pane dispatches this;
    // nothing listened before, so ⚑ chips and Glance stayed stale until reload.
    window.addEventListener("watchlist:changed", loadWatchlist);
    return () => window.removeEventListener("watchlist:changed", loadWatchlist);
  }, [loadWatchlist]);

  // Kick off the weekly digest fetch on mount — it only needs the user's
  // pref history (already on the server), not loaded articles. The result
  // sits in clientCache so the Digest modal opens instantly.
  //
  // Also re-fire on window focus and on the custom "dashboard-cache-cleared"
  // event the Preferences drawer dispatches after a save. Without these,
  // a failed first attempt (transient network blip) OR a cache clear from
  // a prefs save would leave the modal cold-fetching on first open.
  useEffect(() => {
    // Not at mount (2026-11-24, the load-time review): on a fresh server the
    // digest is a Sonnet call, and it ran alongside the ~50 requests of page
    // load. Primed 45 s in instead — the modal still opens warm.
    const first = setTimeout(() => prefetchDigest(), 45_000);
    const reprime = () => prefetchDigest();
    // visibilitychange catches Chrome tab switches more reliably than focus.
    const onVisible = () => { if (!document.hidden) prefetchDigest(); };
    window.addEventListener("focus", reprime);
    window.addEventListener("dashboard-cache-cleared", reprime);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      window.removeEventListener("focus", reprime);
      window.removeEventListener("dashboard-cache-cleared", reprime);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Don't let a slow/failed calendar block the brief forever — after a grace
  // period, proceed without it (better an agenda-less brief than none).
  useEffect(() => {
    const t = setTimeout(() => setCalendarReady(true), 12_000);
    return () => clearTimeout(t);
  }, []);
  // Newsletters ride Gmail and the OSINT feed fans out to every configured
  // source, so their grace is longer than the calendar's.
  useEffect(() => {
    const t = setTimeout(() => { setNewslettersReady(true); setOsintReady(true); }, 25_000);
    return () => clearTimeout(t);
  }, []);

  // Start brief generation in background once articles, the calendar,
  // newsletters AND the OSINT feed have each reported (or timed out).
  // Gating on readiness flags (not just counts) is what stops the brief from
  // racing a fetch and caching a thin brief — no schedule, no newsletter
  // bullets, no OSINT signals — for the whole day. A newsletter-less or
  // feed-less morning still generates: each flag flips on a grace timer.
  // The 1.5-s settle lets the child effects that report osintTop/newsletters
  // land before the POST (child effects fire before this one in the same
  // commit, so the closure here would otherwise see the previous values).
  // prefetchBriefing guards against duplicates internally (isFresh + inflight)
  // and allows one bounded upgrade if an input arrives after the first POST.
  useEffect(() => {
    if (articles.length === 0 || !calendarReady || !newslettersReady || !osintReady) return;
    const fire = () => prefetchBriefing(articles, newsletters, calendarEvents, osintTop);
    const settle = setTimeout(fire, 1_500);
    const reprime = () => {
      if (articles.length > 0) fire();
    };
    window.addEventListener("focus", reprime);
    window.addEventListener("dashboard-cache-cleared", reprime);
    return () => {
      clearTimeout(settle);
      window.removeEventListener("focus", reprime);
      window.removeEventListener("dashboard-cache-cleared", reprime);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articles.length, newsletters.length, osintTop.length, calendarReady, newslettersReady, osintReady]);

  const openBriefing = () => { setBriefingMode("briefing"); setBriefingOpen(true); };
  const openDigest = () => { setBriefingMode("digest"); setBriefingOpen(true); };

  return (
    <div className="min-h-screen flex flex-col bg-slate-950">
      <SessionExpiredBanner />
      <header className="bg-slate-900/95 backdrop-blur-sm border-b border-slate-800 sticky top-0 z-30">
        {/* Green tactical accent line */}
        <div className="h-0.5 bg-gradient-to-r from-emerald-500 via-green-400 to-transparent" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          {/* Logo / Title */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex-shrink-0 w-7 h-7 rounded-md bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center">
              <span className="text-emerald-400 text-xs">◆</span>
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-bold tracking-widest uppercase text-slate-100 leading-none">
                DEAD&apos;s Dashboard
              </h1>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2 flex-shrink-0">
            {/* Desktop actions; on phones these live in the nav drawer instead */}
            <div className="hidden lg:flex items-center gap-2">
            {/* Primary CTA: Morning Brief */}
            <button
              onClick={openBriefing}
              title="Generate morning brief from loaded news"
              className="flex items-center gap-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-bold uppercase tracking-wider px-3 py-1.5 rounded-md transition-all glow-green"
            >
              <BriefIcon size={15} strokeWidth={2.5} className="leading-none" />
              <span className="hidden sm:inline">Brief</span>
            </button>

            {/* Secondary: Weekly digest */}
            <button
              onClick={openDigest}
              title="Weekly reading digest"
              className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-slate-500 text-slate-300 text-[11px] font-bold uppercase tracking-wider px-3 py-1.5 rounded-md transition-all"
            >
              <DigestIcon size={15} strokeWidth={2.25} className="leading-none" />
              <span className="hidden sm:inline">Digest</span>
            </button>

            {/* Command palette (⌘K / Ctrl+K) */}
            <button
              onClick={() => setPaletteOpen(true)}
              title="Go anywhere (⌘K) — tabs, bases, boards, countries, docs, settings"
              aria-label="Open command palette"
              className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-slate-500 text-slate-300 text-[11px] font-bold uppercase tracking-wider px-3 py-1.5 rounded-md transition-all"
            >
              <SearchIcon size={15} strokeWidth={2.5} className="leading-none" />
              <kbd className="hidden xl:inline font-mono text-[10px] text-slate-500 normal-case tracking-normal">⌘K</kbd>
            </button>

            {/* Quick capture */}
            <button
              onClick={() => setCaptureOpen(true)}
              title="Quick capture — task, event, or note"
              className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-emerald-500/50 text-slate-300 hover:text-emerald-400 text-[11px] font-bold uppercase tracking-wider px-3 py-1.5 rounded-md transition-all"
            >
              <CaptureIcon size={15} strokeWidth={2.5} className="leading-none" />
              <span className="hidden sm:inline">Capture</span>
            </button>

            {/* Preferences & account management */}
            <button
              onClick={() => setPrefsOpen(true)}
              title="Preferences & accounts"
              className="w-8 h-8 flex items-center justify-center bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-slate-500 text-slate-400 hover:text-slate-200 rounded-md transition-all"
            >
              <PreferencesIcon size={16} strokeWidth={2.25} />
            </button>
            </div>

            {/* Phone hamburger — opens the full nav + actions drawer */}
            <button
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="lg:hidden w-9 h-9 flex items-center justify-center bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 rounded-md transition-all touch-manipulation"
            >
              <MenuIcon size={20} strokeWidth={2.25} />
            </button>
          </div>
        </div>

        {/* Desktop tab row; phones use the hamburger drawer instead */}
        <div className="hidden lg:block">
          <TabBar activeTab={activeTab} onTabChange={setActiveTab} badges={{ osint: osintSignals, email: emailHigh, news: newsNew }} />
        </div>
      </header>

      <MobileNavDrawer
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        badges={{ osint: osintSignals, email: emailHigh, news: newsNew }}
        onBrief={openBriefing}
        onDigest={openDigest}
        onCapture={() => setCaptureOpen(true)}
        onPreferences={() => setPrefsOpen(true)}
        onSearch={() => setPaletteOpen(true)}
      />

      {seenDialogs.palette && <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />}

      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 py-6 pb-safe">
        {/* All tabs stay mounted — CSS hidden keeps them alive for instant switching and parallel pre-fetch */}
        <div className={activeTab !== "glance" ? "hidden" : ""}>
          <GlanceTab
            active={activeTab === "glance"}
            articles={articles}
            newsletters={newsletters}
            calendarEvents={calendarEvents}
            osintTop={osintTop}
            osintSignals={osintSignals}
            previousSeen={previousSeen}
            watchlist={watchlist}
            onNavigate={setActiveTab}
            onOpenBrief={openBriefing}
            onOpenDigest={openDigest}
            onOpenCapture={() => setCaptureOpen(true)}
          />
        </div>

        <div className={activeTab !== "news" ? "hidden" : ""}>
          <NewsShell
            onArticlesChange={setArticles}
            onNewslettersChange={handleNewslettersChange}
            onThreadsChange={setThreads}
            watchlist={watchlist}
            previousSeenNews={previousSeen.news}
            previousSeenNewsletters={previousSeen.newsletters}
          />
        </div>

        <div className={activeTab !== "calendar" ? "hidden" : ""}>
          <CalendarTab active={activeTab === "calendar"} onEventsLoaded={handleEventsLoaded} tasksRefreshKey={tasksRefreshKey} onTasksLoaded={setTasks} />
        </div>

        <div className={activeTab !== "email" ? "hidden" : ""}>
          <EmailTab previousSeen={previousSeen.email} onPriorityCount={setEmailHigh} active={activeTab === "email"} />
        </div>

        <div className={activeTab !== "docs" ? "hidden" : ""}>
          {seenTabs.has("docs") && <DocumentsTab />}
        </div>

        <div className={activeTab !== "osint" ? "hidden" : ""}>
          <OSINTTab
            active={activeTab === "osint"}
            previousSeen={previousSeen.osint}
            onSignalCount={setOsintSignals}
            onTopSignals={setOsintTop}
            onFeedLoaded={handleOsintFeedLoaded}
          />
        </div>

        {/* Family mounts only when opened: its digest reads Gmail and calls the
            model, so an always-mounted pane would spend on every app load. */}
        {activeTab === "family" && (
          <div>
            <FamilyTab active={activeTab === "family"} />
          </div>
        )}

        <div className={activeTab !== "markets" ? "hidden" : ""}>
          {seenTabs.has("markets") && <MarketsTab articles={articles} active={activeTab === "markets"} />}
        </div>

        <div className={activeTab !== "weather" ? "hidden" : ""}>
          {seenTabs.has("weather") && <WeatherTab />}
        </div>

        {/* Tools: date-time arithmetic in the browser; the place reads and the
            H-hour considerations are its only requests (none in private mode). */}
        <div className={activeTab !== "tools" ? "hidden" : ""}>
          {seenTabs.has("tools") && <ToolsTab />}
        </div>
      </main>

      {prefsOpen && (
        <PreferencesDrawer
          open={prefsOpen}
          onClose={() => setPrefsOpen(false)}
          onSaved={loadWatchlist}
        />
      )}

      {seenDialogs.brief && <BriefingModal
        open={briefingOpen}
        mode={briefingMode}
        onClose={() => setBriefingOpen(false)}
        articles={articles}
        newsletters={newsletters}
        calendarEvents={calendarEvents}
        osintTop={osintTop}
        tasks={tasks}
        previousSeenNews={previousSeen.news}
      />}

      {seenDialogs.capture && <QuickCaptureModal
        open={captureOpen}
        onClose={() => setCaptureOpen(false)}
        onCaptured={(kind) => {
          // Refresh the tasks rail when a new task lands; calendar refresh
          // happens on tab switch.
          if (kind === "task") setTasksRefreshKey((k) => k + 1);
        }}
      />}

      {/* The one Track dialog — opens on `track:open` from ⌘K, Preferences,
          map popups, board rows, situation rooms and Glance rows. */}
      <TrackPicker />
      {/* The one Append-to dialog + the selection chip that opens it
          (REVIEW-2026-10 §9). */}
      <AppendPicker />
      <SelectionChip />

      {/* Global AI assistant — reachable from every tab. */}
      <FloatingAssistant
        calendarEvents={calendarEvents}
        tasks={tasks}
        articles={articles}
        newsletters={newsletters}
        threads={threads}
        onTaskAdded={() => setTasksRefreshKey((k) => k + 1)}
      />
    </div>
  );
}
