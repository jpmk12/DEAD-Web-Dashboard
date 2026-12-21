"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { NewsletterSummary, NewsThread } from "@/lib/types";
import { ExternalLinkIcon } from "@/lib/icons";
import { queueReason, perSource, oldestAgeDays } from "@/lib/newsletterQueue";
import { clientCache, CACHE_TTL } from "@/lib/clientCache";
import { DigestIcon } from "@/lib/icons";
import { gmailMessageUrl } from "@/lib/gmailLink";
import { fetchUiState, patchUiState, UI_KEYS } from "@/lib/clientUiState";
import { toast } from "@/lib/feedback";
import { formatDistanceToNow, parseISO } from "date-fns";
import NewsletterReview from "./NewsletterReview";
import { asReviewView, issueFullySeen, issueKeys, pruneSeen, unseenPointCount, type ReviewView, type TopicPoint } from "@/lib/newsletterGroups";

// Mirror of lib/newsletterPrefs.normalizeSubject — kept here because that
// module transitively imports mysql2 and can't be pulled into the client bundle.
function normalizeSubject(subject: string): string {
  return subject
    .split(/[:\|–]|\s+-\s+/)[0]
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

const CACHE_KEY = "newsletters:items";
const SOURCE_META_KEY = "newsletters:sourcemeta";

// Badge palette keyed by colour name. New user-defined sources without an
// explicit colour are assigned one deterministically from this set (hashColor).
const BADGE_PALETTE: Record<string, string> = {
  blue:    "bg-blue-500/10 text-blue-400 border border-blue-500/30",
  emerald: "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30",
  violet:  "bg-violet-500/10 text-violet-400 border border-violet-500/30",
  amber:   "bg-amber-500/10 text-amber-400 border border-amber-500/30",
  sky:     "bg-sky-500/10 text-sky-400 border border-sky-500/30",
  rose:    "bg-rose-500/10 text-rose-400 border border-rose-500/30",
  teal:    "bg-teal-500/10 text-teal-400 border border-teal-500/30",
  orange:  "bg-orange-500/10 text-orange-400 border border-orange-500/30",
};
const PALETTE_KEYS = Object.keys(BADGE_PALETTE);

type SourceMeta = { id: string; label: string; color: string | null };

function hashColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE_KEYS[h % PALETTE_KEYS.length];
}

interface NewsletterSectionProps {
  onSummariesLoaded: (summaries: NewsletterSummary[]) => void;
  refreshKey?: number;
  onLoadingChange?: (loading: boolean) => void;
  watchlist?: string[];
  previousSeen?: number;
  /** Today's threads — a newsletter that matches one earns a default row. */
  threads?: Pick<NewsThread, "label">[];
}

/** Background summaries: re-ask every POLL_MS, at most MAX_POLLS times (~2 min). */
const POLL_MS = 6_000;
const MAX_POLLS = 20;

const LS_DISMISSED = "nl-dismissed";
const LS_KEPT      = "nl-kept";
const LS_QUIET_DISMISSED = "nl-quiet-dismissed"; // normalised subjects the user already chose to ignore
const LS_VIEW = "nl-view";
const LS_SEEN = "nl-seen";
const UNDO_MS = 20_000;

function loadSet(key: string): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(key) ?? "[]") as string[]); }
  catch { return new Set(); }
}
function saveSet(key: string, set: Set<string>) {
  try { localStorage.setItem(key, JSON.stringify([...set])); } catch { /* ignore */ }
}

function sendFeedback(payload: { id?: string; subject: string; action: string }) {
  return fetch("/api/newsletter-feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

// Persist a hide/keep toggle server-side so the state follows the user across
// devices (the local sets are still written for instant feedback / offline).
function syncHideKeep(id: string, action: "hide" | "show" | "keep" | "unkeep") {
  return fetch("/api/newsletter-feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, action }),
  }).catch(() => {});
}

const gmailUrl = (n: NewsletterSummary) => gmailMessageUrl(n.id, n.accountEmail);

function bulletMatchesWatchlist(bullet: string, watchlist: string[]): boolean {
  const lower = bullet.toLowerCase();
  return watchlist.some((t) => lower.includes(t.toLowerCase()));
}

export default function NewsletterSection({ onSummariesLoaded, refreshKey = 0, onLoadingChange, watchlist = [], previousSeen = 0, threads = [] }: NewsletterSectionProps) {
  const { status } = useSession();
  const [newsletters, setNewsletters] = useState<NewsletterSummary[]>([]);
  // id → display badge, supplied by /api/newsletters (resolved from the user's
  // configured sources). Falls back to a hashed palette colour for any id not
  // present (e.g. a summary whose source rule was later removed).
  const [sourceMeta, setSourceMeta] = useState<Record<string, SourceMeta>>({});
  // Bumped when a prefs save clears caches — forces a re-fetch so edited
  // newsletter sources take effect immediately (the fetch effect otherwise
  // only re-runs on auth/refreshKey changes).
  const [reloadTick, setReloadTick] = useState(0);
  const badgeFor = useCallback((id: string): { label: string; className: string } => {
    const meta = sourceMeta[id];
    const colorKey = (meta?.color && BADGE_PALETTE[meta.color]) ? meta.color : hashColor(id);
    return {
      label: meta?.label ?? id.toUpperCase(),
      className: BADGE_PALETTE[colorKey] ?? BADGE_PALETTE.blue,
    };
  }, [sourceMeta]);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [kept, setKept] = useState<Set<string>>(new Set());
  // Normalised subject keys the server flags as "never expanded by the user."
  const [quietSubjects, setQuietSubjects] = useState<string[]>([]);
  // Quiet-series prompts the user has dismissed locally (don't show again
  // until their open-counts change).
  const [quietDismissed, setQuietDismissed] = useState<Set<string>>(new Set());
  // Normalised series subjects the user has opened/deep-dived this session.
  // The recorded open lands server-side, but the quiet list is built from a
  // cached fetch, so a just-opened series would otherwise keep showing until
  // the next refresh. Filtering on this set drops it from the prompt at once.
  const [openedSeries, setOpenedSeries] = useState<Set<string>>(new Set());
  const [showHidden, setShowHidden] = useState(false);
  const [showQuietList, setShowQuietList] = useState(false);
  const [compactMode, setCompactMode] = useState(false);
  // The QUEUE (REVIEW-2026-10 N8): by default only the rows that earned one
  // (a watchlist hit, a thread match, a kept pin) show; "show all" opens
  // the rest. Nothing is hidden from Catch me up (the digest).
  const [showAll, setShowAll] = useState(false);
  // Sources Gmail refused this pass (rate limit, sign-in) — named, never read
  // as "no mail" (2026-11-02, "axios is set but never shows up").
  const [failedSources, setFailedSources] = useState<{ label: string; account: string; reason: string }[]>([]);
  // Mail read this pass that Gmail refused to mark read (left unread there).
  const [unmarked, setUnmarked] = useState<{ account: string; count: number }[]>([]);
  // Series the user stopped summarising FROM A ROW (REVIEW-2026-10 §12 item
  // 6): rule ids, applied at once so the rows leave before the re-fetch
  // confirms it; a failed write puts them back.
  const [mutedRules, setMutedRules] = useState<Set<string>>(new Set());
  const mutingRef = useRef<Set<string>>(new Set());
  // Summaries still being written in the background (2026-11-25): the route
  // answers 202 with what is already summarised and this re-asks until the
  // job lands — the poll joins the running job, it never starts another.
  const [pendingCount, setPendingCount] = useState(0);
  const [pollTick, setPollTick] = useState(0);
  const pollsRef = useRef(0);
  // Review by topic / day / issue (2026-12-18). Topic is the default; the
  // choice and the bullets already read follow the user across devices.
  const [view, setView] = useState<ReviewView>("topic");
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<{ label: string; keys: string[]; dismissedIds: string[]; count: number } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openedSent = useRef<Set<string>>(new Set());

  const onSummariesLoadedRef = useRef(onSummariesLoaded);
  useEffect(() => { onSummariesLoadedRef.current = onSummariesLoaded; });

  // Load persisted keep/dismiss state
  useEffect(() => {
    setDismissed(loadSet(LS_DISMISSED));
    setKept(loadSet(LS_KEPT));
    setQuietDismissed(loadSet(LS_QUIET_DISMISSED));
    try { const v = localStorage.getItem(LS_VIEW); if (v) setView(asReviewView(v)); } catch { /* ignore */ }
    setSeen(loadSet(LS_SEEN));
    // Union the server-synced quiet-prompt dismissals so a series silenced on
    // another device stays silenced here. (Hide/keep sync via newsletter_prefs;
    // the quiet-prompt suppression is UI state, so it rides the ui-state store.)
    fetchUiState().then((st) => {
      const q = st[UI_KEYS.newsletterQuietDismissed];
      if (Array.isArray(q)) setQuietDismissed((prev) => new Set([...prev, ...q.filter((x): x is string => typeof x === "string")]));
      const v = st[UI_KEYS.newsletterView];
      if (typeof v === "string") setView(asReviewView(v));
      const sb = st[UI_KEYS.newsletterSeen];
      if (Array.isArray(sb)) setSeen((prev) => new Set([...prev, ...sb.filter((x): x is string => typeof x === "string")]));
    });
  }, []);

  useEffect(() => {
    if (status !== "authenticated") return;

    const stale = clientCache.peek<NewsletterSummary[]>(CACHE_KEY);
    const isFresh = clientCache.isFresh(CACHE_KEY);
    const isManualRefresh = refreshKey > 0;

    const staleMeta = clientCache.peek<Record<string, SourceMeta>>(SOURCE_META_KEY);
    if (staleMeta) setSourceMeta(staleMeta);
    const polling = pollTick > 0 && pollsRef.current > 0;
    if (stale && !polling) { setNewsletters(stale); onSummariesLoadedRef.current(stale); }
    if (isFresh && !isManualRefresh && !polling) return;

    if (!polling) pollsRef.current = 0;
    const showSpinner = (!stale || isManualRefresh) && !polling;
    if (showSpinner) { setLoading(true); onLoadingChange?.(true); }

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    // `refresh=1` only on the first request of a manual refresh — a poll that
    // carried it would start a new job every time instead of joining one.
    const q = isManualRefresh && !polling ? "?refresh=1" : "";
    fetch(`/api/newsletters${q}`, { signal: controller.signal, headers: { "x-dead-client": "1" } })
      .then(async (r) => {
        // A refused read (401 / 500 with an error body) is NOT an empty queue:
        // keep what is on screen and say so — never cache [] as fresh.
        const d = await r.json().catch(() => null);
        if (!r.ok || !d || !Array.isArray(d.newsletters)) throw new Error((d && typeof d.error === "string" && d.error) || `HTTP ${r.status}`);
        return d;
      })
      .then((data) => {
        const items: NewsletterSummary[] = data.newsletters ?? [];
        const pending = data.pending === true && pollsRef.current < MAX_POLLS;
        setNewsletters(items);
        // The server's list already reflects any rule switched off from a row.
        setMutedRules(new Set());
        setPendingCount(pending ? Number(data.pendingCount) || 0 : 0);
        if (pending) {
          // Not reported up and not cached: the brief waits for the finished
          // set (its newsletter gate has its own grace), and a partial list
          // must not be pinned as fresh.
          pollsRef.current += 1;
          if (items.length > 0 && showSpinner) { setLoading(false); onLoadingChange?.(false); }
          timer = setTimeout(() => setPollTick((t) => t + 1), POLL_MS);
        } else {
          pollsRef.current = 0;
          onSummariesLoadedRef.current(items);
          clientCache.set(CACHE_KEY, items, CACHE_TTL.NEWSLETTERS);
        }
        if (Array.isArray(data.sources)) {
          const map: Record<string, SourceMeta> = {};
          for (const s of data.sources) {
            if (s && typeof s.id === "string") {
              map[s.id] = { id: s.id, label: typeof s.label === "string" ? s.label : s.id, color: typeof s.color === "string" ? s.color : null };
            }
          }
          setSourceMeta(map);
          clientCache.set(SOURCE_META_KEY, map, CACHE_TTL.NEWSLETTERS);
        }
        setQuietSubjects(Array.isArray(data.quietSubjects) ? data.quietSubjects : []);
        setFailedSources(Array.isArray(data.failed)
          ? (data.failed as { label?: unknown; account?: unknown; reason?: unknown }[]).filter((f) => f && typeof f.label === "string")
              .map((f) => ({ label: String(f.label), account: f.account === "secondary" ? "secondary" : "primary", reason: typeof f.reason === "string" ? f.reason : "Gmail refused" }))
          : []);
        setUnmarked(Array.isArray(data.unmarked)
          ? (data.unmarked as { account?: unknown; count?: unknown }[]).filter((u) => u && typeof u.count === "number" && u.count > 0)
              .map((u) => ({ account: u.account === "secondary" ? "secondary" : "primary", count: Number(u.count) }))
          : []);
        // Merge the server's hide/keep sets over the locally-loaded ones so the
        // state is consistent across devices (union keeps any not-yet-synced
        // local change from this device).
        if (Array.isArray(data.dismissed)) setDismissed((prev) => new Set([...prev, ...data.dismissed as string[]]));
        if (Array.isArray(data.kept)) setKept((prev) => new Set([...prev, ...data.kept as string[]]));
        if (!pending || items.length > 0) {
          if (showSpinner || polling) { setLoading(false); onLoadingChange?.(false); }
        }
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        if (showSpinner || polling) { setLoading(false); onLoadingChange?.(false); }
        setPendingCount(0);
        const reason = e instanceof Error ? e.message : "the read failed";
        setFailedSources([{ label: "Newsletters", account: "primary", reason: `not read this pass — ${reason}` }]);
      });
    return () => { controller.abort(); if (timer) clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, refreshKey, reloadTick, pollTick]);

  // A prefs save (e.g. editing newsletter sources) clears the client caches and
  // dispatches this event — re-pull so the new source list applies right away.
  useEffect(() => {
    const onCleared = () => {
      clientCache.delete(CACHE_KEY);
      clientCache.delete(SOURCE_META_KEY);
      setReloadTick((t) => t + 1);
    };
    window.addEventListener("dashboard-cache-cleared", onCleared);
    return () => window.removeEventListener("dashboard-cache-cleared", onCleared);
  }, []);

  // Track per-session whether we've bumped the "newsletters" surface yet.
  // Bumping on first expand is the right signal for "I actually read
  // newsletters this visit"; bumping on tab-activation would dim future
  // visits' content even if the user never opened a single newsletter.
  const surfaceBumped = useRef(false);
  const bumpSurface = useCallback(() => {
    if (surfaceBumped.current) return;
    surfaceBumped.current = true;
    fetch("/api/surface-state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ surface: "newsletters" }),
    }).catch(() => {});
  }, []);

  const toggle = useCallback((n: NewsletterSummary) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(n.id)) { next.delete(n.id); } else {
        next.add(n.id);
        sendFeedback({ subject: n.subject, action: "opened" });
        setOpenedSeries((s) => new Set(s).add(normalizeSubject(n.subject)));
        bumpSurface();
      }
      return next;
    });
  }, [bumpSurface]);

  // Clicking through to read the original email is a stronger interest signal
  // than expanding the summary — record it as a weighted "deep_dive" so the
  // series ranks higher and is exempt from the quiet-series prune. Deduped per
  // session so repeatedly clicking the same item's link (the header ↗ and the
  // footer link both fire this) doesn't keep inflating its score by +3 each.
  const deepDived = useRef<Set<string>>(new Set());
  const openOriginal = useCallback((n: NewsletterSummary) => {
    if (deepDived.current.has(n.id)) return;
    deepDived.current.add(n.id);
    sendFeedback({ subject: n.subject, action: "deep_dive" });
    setOpenedSeries((s) => new Set(s).add(normalizeSubject(n.subject)));
    bumpSurface();
  }, [bumpSurface]);

  const keepNewsletter = useCallback((n: NewsletterSummary, e: React.MouseEvent) => {
    e.stopPropagation();
    setKept((prev) => {
      const next = new Set(prev);
      if (next.has(n.id)) { next.delete(n.id); syncHideKeep(n.id, "unkeep"); } else {
        next.add(n.id);
        sendFeedback({ id: n.id, subject: n.subject, action: "useful" });
        syncHideKeep(n.id, "keep");
      }
      saveSet(LS_KEPT, next);
      return next;
    });
  }, []);

  const dismissNewsletter = useCallback((n: NewsletterSummary, e: React.MouseEvent) => {
    e.stopPropagation();
    setDismissed((prev) => {
      const next = new Set(prev).add(n.id);
      saveSet(LS_DISMISSED, next);
      return next;
    });
    sendFeedback({ id: n.id, subject: n.subject, action: "not_useful" });
    syncHideKeep(n.id, "hide");
  }, []);

  // "Stop summarising this series": a row maps to a configured rule by
  // `n.source` (the rule id — see NewsletterSummary.source). The mapping is
  // unambiguous exactly when the route's `sources` metadata carries that id,
  // so the button is offered only then; a summary whose rule was removed has
  // nothing to stop. The write DISABLES the rule (reversible in Preferences →
  // Sources & feeds), through the same append door as the news sources.
  const stopSeries = useCallback(async (n: NewsletterSummary, e: React.MouseEvent) => {
    e.stopPropagation();
    const ruleId = n.source;
    const meta = sourceMeta[ruleId];
    if (!meta || mutingRef.current.has(ruleId)) return;
    mutingRef.current.add(ruleId);
    setMutedRules((prev) => new Set(prev).add(ruleId));
    try {
      const res = await fetch("/api/user-prefs/append", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ field: "newsletterSources", value: ruleId, op: "remove" }),
      });
      const d = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      toast.ok(`Stopped summarising ${meta.label}`, "The rule is switched off, not deleted — turn it back on in Preferences → Sources & feeds.");
      window.dispatchEvent(new Event("dashboard-cache-cleared"));
    } catch (err) {
      setMutedRules((prev) => { const next = new Set(prev); next.delete(ruleId); return next; });
      toast.error(`Could not stop summarising ${meta.label}`, err);
    } finally {
      mutingRef.current.delete(ruleId);
    }
  }, [sourceMeta]);

  const visibleNewsletters = useMemo(
    () => newsletters.filter((n) => !dismissed.has(n.id) && !mutedRules.has(n.source)),
    [newsletters, dismissed, mutedRules]
  );

  const reasons = useMemo(() => {
    const m = new Map<string, ReturnType<typeof queueReason>>();
    for (const n of visibleNewsletters) m.set(n.id, queueReason(n, watchlist, threads, kept));
    return m;
  }, [visibleNewsletters, watchlist, threads, kept]);
  const earned = useMemo(() => visibleNewsletters.filter((n) => reasons.get(n.id)), [visibleNewsletters, reasons]);
  const routineCount = visibleNewsletters.length - earned.length;
  const sorted = useMemo(() => {
    const base = showAll || earned.length === 0 ? visibleNewsletters : earned;
    const rank = (n: NewsletterSummary) => (kept.has(n.id) ? 0 : reasons.get(n.id) ? 1 : 2);
    return [...base].sort((a, b) => rank(a) - rank(b));
  }, [visibleNewsletters, earned, showAll, kept, reasons]);
  const sources = useMemo(() => perSource(visibleNewsletters), [visibleNewsletters]);
  const oldest = useMemo(() => oldestAgeDays(visibleNewsletters), [visibleNewsletters]);
  const clearQueue = () => {
    const ids = visibleNewsletters.map((n) => n.id);
    setDismissed((prev) => { const next = new Set(prev); ids.forEach((id) => next.add(id)); saveSet(LS_DISMISSED, next); return next; });
    ids.forEach((id) => syncHideKeep(id, "hide"));
  };

  // ── Topic / Day review ────────────────────────────────────────────────
  const persistSeen = (next: Set<string>) => {
    const pruned = pruneSeen(next, newsletters.length ? newsletters : [...next].map((k) => ({ id: k.slice(0, k.lastIndexOf("#")) })));
    saveSet(LS_SEEN, new Set(pruned));
    patchUiState({ [UI_KEYS.newsletterSeen]: pruned });
  };
  const chooseView = (v: ReviewView) => {
    setView(v);
    try { localStorage.setItem(LS_VIEW, v); } catch { /* ignore */ }
    patchUiState({ [UI_KEYS.newsletterView]: v });
  };
  /** Mark bullets read. An issue whose every bullet is now read leaves the
   *  queue (hidden like ×, unless kept); `opened` issues were on screen, so
   *  they count as read for the series-ranking signal. Undo for 20 s. */
  const markSeen = useCallback((keys: string[], label: string, opened: string[]) => {
    if (!keys.length) return;
    const next = new Set(seen);
    keys.forEach((k) => next.add(k));
    const leaving = visibleNewsletters.filter((n) => !kept.has(n.id) && issueFullySeen(n, next)).map((n) => n.id);
    setSeen(next);
    persistSeen(next);
    if (leaving.length) {
      setDismissed((prev) => { const d = new Set(prev); leaving.forEach((id) => d.add(id)); saveSet(LS_DISMISSED, d); return d; });
      leaving.forEach((id) => syncHideKeep(id, "hide"));
    }
    for (const id of opened) {
      const n = newsletters.find((x) => x.id === id);
      if (!n || openedSent.current.has(n.id)) continue;
      openedSent.current.add(n.id);
      sendFeedback({ subject: n.subject, action: "opened" });
      setOpenedSeries((s) => new Set(s).add(normalizeSubject(n.subject)));
    }
    bumpSurface();
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo({ label, keys, dismissedIds: leaving, count: keys.length });
    undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen, visibleNewsletters, kept, newsletters, bumpSurface]);
  const undoSeen = () => {
    if (!undo) return;
    const next = new Set(seen);
    undo.keys.forEach((k) => next.delete(k));
    setSeen(next);
    persistSeen(next);
    if (undo.dismissedIds.length) {
      setDismissed((prev) => { const d = new Set(prev); undo.dismissedIds.forEach((id) => d.delete(id)); saveSet(LS_DISMISSED, d); return d; });
      undo.dismissedIds.forEach((id) => syncHideKeep(id, "show"));
    }
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo(null);
  };
  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);
  const savePoint = useCallback((pt: TopicPoint) => {
    if (pt.keys.some((k) => savedKeys.has(k))) return;
    const f = pt.from[0];
    setSavedKeys((prev) => { const s2 = new Set(prev); pt.keys.forEach((k) => s2.add(k)); return s2; });
    fetch("/api/saved", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: `nl:${pt.keys[0]}`, type: "newsletter-bullet", title: pt.text, content: `${pt.text}\n— ${f.subject}`, source: badgeFor(f.source).label, link: gmailMessageUrl(f.id, f.accountEmail) || undefined }),
    }).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); toast.ok("Saved", pt.text.slice(0, 90)); })
      .catch((err) => {
        setSavedKeys((prev) => { const s2 = new Set(prev); pt.keys.forEach((k) => s2.delete(k)); return s2; });
        toast.error("Could not save the point", err);
      });
  }, [savedKeys, badgeFor]);
  const openIssue = useCallback((id: string) => {
    const n = newsletters.find((x) => x.id === id);
    if (n) openOriginal(n);
  }, [newsletters, openOriginal]);
  const threadLabels = useMemo(() => threads.map((t) => t.label), [threads]);
  const pointsLeft = useMemo(() => unseenPointCount(visibleNewsletters, seen), [visibleNewsletters, seen]);

  const sortedBullets = useMemo(() =>
    compactMode
      ? (showHidden ? newsletters : visibleNewsletters)
          .flatMap((n) => n.bullets.map((b) => ({ bullet: b, source: n.source, watched: bulletMatchesWatchlist(b, watchlist) })))
          .sort((a, b) => (b.watched ? 1 : 0) - (a.watched ? 1 : 0))
      : [],
  [compactMode, showHidden, newsletters, visibleNewsletters, watchlist]);

  if (status !== "authenticated" || (!loading && newsletters.length === 0)) return null;

  const hiddenCount = newsletters.filter((n) => dismissed.has(n.id)).length;

  // Quiet series the user hasn't already dismissed — and hasn't opened this
  // session (so expanding a card removes it from the prompt without a refresh).
  const actionableQuiet = quietSubjects.filter((k) => !quietDismissed.has(k) && !openedSeries.has(k));
  // Map back to specific newsletter IDs in the current load that belong to those series.
  const quietIds = actionableQuiet.flatMap((key) =>
    newsletters.filter((n) => normalizeSubject(n.subject) === key && !dismissed.has(n.id)).map((n) => n.id)
  );

  const hideQuietSeries = () => {
    if (quietIds.length === 0) return;
    // Move every quiet newsletter into the dismissed (hidden) set and persist
    // the normalised subjects so we don't keep prompting next time.
    setDismissed((prev) => {
      const next = new Set(prev);
      quietIds.forEach((id) => next.add(id));
      saveSet(LS_DISMISSED, next);
      return next;
    });
    quietIds.forEach((id) => syncHideKeep(id, "hide"));
    setQuietDismissed((prev) => {
      const next = new Set(prev);
      actionableQuiet.forEach((k) => next.add(k));
      saveSet(LS_QUIET_DISMISSED, next);
      patchUiState({ [UI_KEYS.newsletterQuietDismissed]: [...next] });
      return next;
    });
  };

  // Hide just one of the quiet series (the user clicked the per-row button
  // in the expanded list).
  const hideOneSeries = (key: string) => {
    const ids = newsletters
      .filter((n) => normalizeSubject(n.subject) === key && !dismissed.has(n.id))
      .map((n) => n.id);
    setDismissed((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      saveSet(LS_DISMISSED, next);
      return next;
    });
    ids.forEach((id) => syncHideKeep(id, "hide"));
    setQuietDismissed((prev) => {
      const next = new Set(prev);
      next.add(key);
      saveSet(LS_QUIET_DISMISSED, next);
      patchUiState({ [UI_KEYS.newsletterQuietDismissed]: [...next] });
      return next;
    });
  };

  const ignoreQuietPrompt = () => {
    setQuietDismissed((prev) => {
      const next = new Set(prev);
      actionableQuiet.forEach((k) => next.add(k));
      saveSet(LS_QUIET_DISMISSED, next);
      patchUiState({ [UI_KEYS.newsletterQuietDismissed]: [...next] });
      return next;
    });
  };

  return (
    <section className="mb-8">
      {/* The queue header: per-source unread counts, the age of the oldest,
          Catch me up (the digest) as the primary action, Clear queue, show all. */}
      {!loading && visibleNewsletters.length === 0 && failedSources.length > 0 && (
        <div className="mb-3 px-3 py-2 text-[10px] text-amber-400/90 bg-slate-900/60 border border-amber-500/30 rounded-xl">
          Newsletters not read this pass: {failedSources.map((f) => `${f.label}${f.account === "secondary" ? " (2nd account)" : ""} — ${f.reason}`).join(" · ")}. UNKNOWN, not "no mail" — retried on the next load.
        </div>
      )}
      {!loading && visibleNewsletters.length > 0 && (
        <div className="mb-3 bg-slate-900/60 border border-slate-700/60 rounded-xl">
          <div className="flex items-center gap-2 px-3 py-2 flex-wrap">
            <span className="text-xs font-bold uppercase tracking-widest text-slate-400">Newsletters</span>
            {sources.map((s) => { const b = badgeFor(s.source); return <span key={s.source} className={`text-[10px] font-bold font-mono px-1.5 py-0.5 rounded-md ${b.className}`}>{b.label} <span className="opacity-90">{s.count}</span></span>; })}
            <span className="text-[10px] text-slate-600 font-mono">{visibleNewsletters.length} unread{oldest !== null && oldest > 0 ? ` · oldest ${oldest} d` : ""}</span>
            {pendingCount > 0 && (
              <span className="text-[10px] text-sky-400/90 font-mono animate-pulse" title="New newsletters are being read and summarised in the background — they join the queue when done">
                summarising {pendingCount} new…
              </span>
            )}
            <div className="ml-auto flex items-center gap-1.5 flex-wrap justify-end">
              <span className="inline-flex rounded-md border border-slate-700 overflow-hidden" role="tablist" aria-label="Review newsletters by">
                {(["topic", "day", "issue"] as const).map((v) => (
                  <button key={v} type="button" role="tab" aria-selected={view === v} data-nl-view={v} onClick={() => chooseView(v)}
                    title={v === "topic" ? "Every bullet under what it is about — watchlist, thread, everything else" : v === "day" ? "One block per day, issues open" : "One row per newsletter, as written"}
                    className={`text-[10px] font-bold uppercase tracking-wider px-2 py-1 transition-all ${view === v ? "bg-slate-700 text-slate-100" : "text-slate-500 hover:text-slate-300"}`}>
                    {v}
                  </button>
                ))}
              </span>
              <button
                onClick={() => window.dispatchEvent(new Event("digest:open"))}
                title="The digest reads every unread newsletter, including the routine ones folded below"
                className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-2.5 py-1 rounded-md transition-all"
              >
                <DigestIcon size={13} strokeWidth={2.5} className="leading-none" /> Catch me up
              </button>
              <button onClick={clearQueue} title="Remove every unread newsletter from the queue (the digest has already read them)" className="text-[10px] font-bold uppercase tracking-wider bg-slate-800/80 hover:bg-slate-800 border border-slate-700 hover:border-slate-500 text-slate-400 hover:text-slate-200 px-2 py-1 rounded-md transition-all">✓ Clear queue</button>
              {view === "issue" && routineCount > 0 && earned.length > 0 && (
                <button onClick={() => setShowAll((v) => !v)} className="text-[10px] font-bold uppercase tracking-wider bg-slate-800/80 hover:bg-slate-800 border border-slate-700 hover:border-slate-500 text-slate-400 hover:text-slate-200 px-2 py-1 rounded-md transition-all">
                  {showAll ? "earned only" : `show all ${visibleNewsletters.length} ▾`}
                </button>
              )}
              {view === "issue" && <button
                onClick={() => setCompactMode((m) => !m)}
                title={compactMode ? "Switch to card view" : "Flat bullets from every newsletter"}
                className={`text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-md border transition-all ${compactMode ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/40" : "text-slate-500 border-slate-700 hover:border-slate-500 hover:text-slate-300"}`}
              >
                ≡ bullets
              </button>}
            </div>
          </div>
          {failedSources.length > 0 && (
            <div className="px-3 pb-1 text-[10px] text-amber-400/90" title="These sources were not read this pass — their mail stays unread in Gmail and is retried on the next load">
              Not read this pass: {failedSources.map((f) => `${f.label}${f.account === "secondary" ? " (2nd account)" : ""} — ${f.reason}`).join(" · ")}. UNKNOWN, not "no mail".
            </div>
          )}
          {unmarked.length > 0 && (
            <div className="px-3 pb-1 text-[10px] text-amber-400/90" title="Read and summarised here, but Gmail refused to remove the unread flag — retried on the next load">
              Gmail refused to mark {unmarked.map((u) => `${u.count} in the ${u.account === "secondary" ? "2nd" : "primary"} account`).join(" and ")} read — left unread there.
            </div>
          )}
          <div className="px-3 pb-2 flex items-center gap-3 text-[10px] text-slate-600 flex-wrap">
            {view !== "issue" && <span>{pointsLeft} point{pointsLeft === 1 ? "" : "s"} unread across {visibleNewsletters.length} issue{visibleNewsletters.length === 1 ? "" : "s"}. {view === "topic" ? "Bullets are filed under your watchlist and threads; the rest folds into Everything else." : "Newest day first."} An issue leaves the queue once all its points are read.</span>}
            {view === "issue" && earned.length > 0 && !showAll && routineCount > 0 && <span>Showing the {earned.length} that touch your watchlist, a thread or a pin; {routineCount} more {routineCount === 1 ? "is" : "are"} routine.</span>}
            {view === "issue" && earned.length === 0 && <span>None touch your watchlist or a thread today — all {visibleNewsletters.length} shown.</span>}
            {actionableQuiet.length > 0 && (
              <button type="button" onClick={() => setShowQuietList((v) => !v)} className="ml-auto text-slate-500 hover:text-slate-300 underline decoration-dotted">
                {actionableQuiet.length} series you&apos;ve never opened — review {showQuietList ? "▴" : "▾"}
              </button>
            )}
          </div>
          {showQuietList && actionableQuiet.length > 0 && (
          <div className="flex items-center gap-2 px-3 py-2 border-t border-slate-800/60 text-xs">
            <span className="text-slate-500 flex-1">Series you have never expanded — hide them so they stop queueing, or keep them.</span>
            <button
              onClick={hideQuietSeries}
              className="text-[10px] font-bold uppercase tracking-wider bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 hover:text-red-300 px-2 py-1 rounded-md transition-all"
            >
              Hide all
            </button>
            <button
              onClick={ignoreQuietPrompt}
              title="Not now"
              className="text-[10px] font-bold uppercase tracking-wider bg-slate-800/80 hover:bg-slate-800 border border-slate-700 hover:border-slate-500 text-slate-500 hover:text-slate-300 px-2 py-1 rounded-md transition-all"
            >
              Ignore
            </button>
          </div>
          )}
          {showQuietList && actionableQuiet.length > 0 && (
            <ul className="border-t border-slate-800/60 divide-y divide-slate-800/40">
              {actionableQuiet.map((key) => {
                // Map normalized key back to a representative original subject
                // line. Fall back to the key itself if no newsletter in the
                // current load matches (shouldn't happen since computeQuietSubjects
                // only returns keys present in the current items).
                const items = newsletters.filter((n) => normalizeSubject(n.subject) === key);
                const subject = items[0]?.subject ?? key;
                const source = items[0]?.source ?? "";
                const account = items[0]?.accountEmail ?? "";
                return (
                  <li key={key} className="flex items-center gap-2 px-3 py-1.5">
                    <div className="flex-1 min-w-0">
                      <div className="truncate text-slate-300" title={subject}>{subject}</div>
                      <div className="flex gap-1.5 items-center text-[10px] text-slate-600">
                        {source && <span className="uppercase font-mono">{badgeFor(source).label}</span>}
                        {source && account && <span>·</span>}
                        {account && <span className="truncate" title={account}>{account}</span>}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-slate-600 tabular-nums shrink-0">×{items.length}</span>
                    <button
                      onClick={() => hideOneSeries(key)}
                      title="Hide just this series"
                      className="text-[10px] font-bold uppercase tracking-wider bg-red-500/5 hover:bg-red-500/15 border border-red-500/20 text-red-500/80 hover:text-red-300 px-1.5 py-0.5 rounded transition-all shrink-0"
                    >
                      Hide
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {loading && (
        <div className="flex items-center gap-3 mb-3">
          <span className="text-xs font-bold uppercase tracking-widest text-slate-500">Newsletters</span>
          <div className="flex-1 h-px bg-slate-800" />
          <span className="text-[10px] text-slate-600 font-mono uppercase tracking-wider animate-pulse">Summarising…</span>
        </div>
      )}

      {loading && (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 bg-slate-900 rounded-xl border border-slate-800 animate-pulse" />
          ))}
        </div>
      )}

      {undo && (
        <div className="mb-2 flex flex-wrap items-center gap-2 px-3 py-1.5 text-[11px] text-sky-200 bg-sky-500/10 border border-sky-500/30 rounded-lg" role="status">
          <span>Marked {undo.label} read — {undo.count} point{undo.count === 1 ? "" : "s"}{undo.dismissedIds.length ? `, ${undo.dismissedIds.length} issue${undo.dismissedIds.length === 1 ? "" : "s"} left the queue` : ""}.</span>
          <button type="button" onClick={undoSeen} className="ml-auto font-bold uppercase tracking-wider text-[10px] text-sky-300 hover:text-sky-100">↶ Undo</button>
        </div>
      )}

      {!loading && view !== "issue" && visibleNewsletters.length > 0 && (
        <NewsletterReview
          view={view}
          issues={visibleNewsletters}
          watchlist={watchlist}
          threads={threadLabels}
          seen={seen}
          saved={savedKeys}
          badgeFor={badgeFor}
          onSeen={markSeen}
          onSave={savePoint}
          onOpen={openIssue}
        />
      )}

      {/* Compact/digest mode */}
      {!loading && view === "issue" && compactMode && (
        <div className="bg-slate-900 rounded-xl border border-slate-800 divide-y divide-slate-800/60">
          {sortedBullets.length === 0 ? (
            <p className="px-4 py-3 text-sm text-slate-600 italic">No bullets extracted.</p>
          ) : (
            sortedBullets.map(({ bullet, source, watched }, i) => {
              const badge = badgeFor(source);
              return (
                <div key={i} className={`flex gap-3 px-4 py-2.5 ${watched ? "bg-orange-500/5" : ""}`}>
                  <span className={`flex-shrink-0 mt-1 text-sm ${watched ? "text-orange-400" : "text-emerald-500"}`}>›</span>
                  <div className="flex-1 min-w-0">
                    <p className={`text-xs leading-relaxed ${watched ? "text-slate-100 font-medium" : "text-slate-300"}`}>
                      {watched && <span className="text-[10px] font-bold text-orange-400 mr-1.5">⚑</span>}
                      {bullet}
                    </p>
                  </div>
                  <span className={`flex-shrink-0 self-start text-[9px] font-bold px-1.5 py-0.5 rounded-md mt-0.5 ${badge.className}`}>
                    {badge.label}
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Normal card view */}
      {!loading && view === "issue" && !compactMode && (
        <div className="space-y-2">
          {sorted.map((n) => {
            const open = expanded.has(n.id);
            const gmailHref = gmailUrl(n);
            const isKept = kept.has(n.id);
            const badge = badgeFor(n.source);
            const timeAgo = (() => {
              try { return formatDistanceToNow(parseISO(n.date), { addSuffix: true }); }
              catch { return ""; }
            })();
            const hasWatchlistMatch = n.bullets.some((b) => bulletMatchesWatchlist(b, watchlist));
            const isStale = (() => {
              if (!previousSeen) return false;
              try { return parseISO(n.date).getTime() < previousSeen; } catch { return false; }
            })();

            return (
              <div
                key={n.id}
                className={`bg-slate-900 rounded-xl border overflow-hidden transition-all ${
                  isKept
                    ? "border-emerald-500/40 shadow-[0_0_12px_-4px_rgb(16_185_129_/_0.2)]"
                    : hasWatchlistMatch
                    ? "border-orange-500/40 shadow-[0_0_14px_-4px_rgb(249_115_22_/_0.15)]"
                    : "border-slate-800"
                } ${isStale ? "opacity-60 hover:opacity-100" : ""}`}
              >
                {/* Card header — click to expand */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => toggle(n)}
                  onKeyDown={(e) => e.key === "Enter" && toggle(n)}
                  className="w-full flex items-center gap-2 px-4 py-3 text-left hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  {/* Source badge */}
                  <span className={`flex-shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-md ${badge.className}`}>
                    {badge.label}
                  </span>

                  {/* Account pill */}
                  {n.accountEmail && (
                    <span
                      title={n.accountEmail}
                      className={`flex-shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded-md border max-w-[130px] truncate ${
                        n.account === "secondary"
                          ? "bg-violet-500/10 text-violet-400 border-violet-500/30"
                          : "bg-slate-800 text-slate-500 border-slate-700"
                      }`}
                    >
                      {n.accountEmail}
                    </span>
                  )}

                  {/* Why this row earned its place */}
                  {(() => { const r = reasons.get(n.id); return r ? (
                    <span className={`flex-shrink-0 text-[9px] font-bold uppercase tracking-wider rounded px-1.5 py-0.5 ${r.kind === "watch" ? "text-orange-300 bg-orange-500/15" : r.kind === "thread" ? "text-emerald-300 bg-emerald-500/15" : "text-slate-300 bg-slate-700/60"}`}>{r.text}</span>
                  ) : hasWatchlistMatch ? <span className="flex-shrink-0 text-[11px] font-bold text-orange-400">⚑</span> : null; })()}

                  {/* Subject + date */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-slate-200 truncate">{n.subject}</p>
                    {timeAgo && <p className="text-[10px] text-slate-600 mt-0.5 font-mono">{timeAgo}</p>}
                  </div>

                  {/* Keep / Remove quick actions */}
                  <div className="flex items-center gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                    {gmailHref && (
                      <a
                        href={gmailHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => openOriginal(n)}
                        title="Read the original email in Gmail"
                        className="w-7 h-7 flex items-center justify-center rounded-md text-slate-600 hover:text-blue-400 hover:bg-blue-500/10 transition-all text-sm"
                        aria-label="Open in Gmail"
                      >
                        <ExternalLinkIcon size={12} />
                      </a>
                    )}
                    <button
                      onClick={(e) => keepNewsletter(n, e)}
                      title={isKept ? "Un-keep" : "Keep — pin to top"}
                      className={`w-7 h-7 flex items-center justify-center rounded-md text-sm transition-all ${
                        isKept
                          ? "text-emerald-400 bg-emerald-500/15 border border-emerald-500/30"
                          : "text-slate-600 hover:text-emerald-400 hover:bg-emerald-500/10"
                      }`}
                    >
                      {isKept ? "★" : "☆"}
                    </button>
                    <button
                      onClick={(e) => dismissNewsletter(n, e)}
                      title="Remove — hide this newsletter"
                      className="w-7 h-7 flex items-center justify-center rounded-md text-slate-600 hover:text-red-400 hover:bg-red-500/10 transition-all text-base leading-none"
                    >
                      ×
                    </button>
                    {sourceMeta[n.source] && (
                      <button
                        type="button"
                        onClick={(e) => void stopSeries(n, e)}
                        title={`Stop summarising ${badge.label} — switches the source rule off`}
                        aria-label={`Stop summarising ${badge.label}`}
                        className="w-7 h-7 flex items-center justify-center rounded-md text-slate-600 hover:text-red-400 hover:bg-red-500/10 transition-all text-sm leading-none"
                      >
                        ⊘
                      </button>
                    )}
                  </div>

                  {/* Expand chevron */}
                  <span className={`text-slate-500 flex-shrink-0 text-xs transition-transform ${open ? "rotate-180" : ""}`}>
                    ▾
                  </span>
                </div>

                {/* Expanded content */}
                {open && (
                  <div className="border-t border-slate-800/80">
                    <ul className="px-4 pt-3 pb-2.5 space-y-2">
                      {n.bullets.length > 0 ? (
                        n.bullets.map((b, i) => {
                          const watched = bulletMatchesWatchlist(b, watchlist);
                          return (
                            <li key={i} className={`flex gap-2.5 text-sm ${watched ? "bg-orange-500/5 -mx-2 px-2 py-1 rounded-md" : ""}`}>
                              <span className={`flex-shrink-0 mt-0.5 ${watched ? "text-orange-400" : "text-emerald-500"}`}>›</span>
                              <span className={watched ? "text-slate-100 font-medium" : "text-slate-300"}>
                                {watched && <span className="text-[10px] font-bold text-orange-400 mr-1.5">⚑</span>}
                                {b}
                              </span>
                            </li>
                          );
                        })
                      ) : (
                        <li className="text-sm text-slate-600 italic">No key facts extracted.</li>
                      )}
                    </ul>
                    {gmailHref && (
                      <div className="px-4 pb-3 -mt-0.5">
                        <a
                          href={gmailHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => openOriginal(n)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400/80 hover:text-blue-300 transition-colors"
                        >
                          Read the original email in Gmail
                          <ExternalLinkIcon size={11} aria-hidden />
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Hidden items footer */}
          {hiddenCount > 0 && (
            <button
              onClick={() => setShowHidden((v) => !v)}
              className="w-full text-center text-[10px] text-slate-500 hover:text-slate-300 font-mono py-1 transition-colors"
            >
              {showHidden ? "Hide removed items" : `${hiddenCount} removed newsletter${hiddenCount > 1 ? "s" : ""} — show`}
            </button>
          )}

          {/* Dismissed items (shown when showHidden) */}
          {showHidden && newsletters.filter((n) => dismissed.has(n.id)).map((n) => {
            const badge = badgeFor(n.source);
            return (
              <div key={n.id} className="bg-slate-900/40 rounded-xl border border-slate-800/50 px-4 py-3 flex items-center gap-2 opacity-50">
                <span className={`flex-shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-md ${badge.className}`}>
                  {badge.label}
                </span>
                <p className="flex-1 text-xs text-slate-500 truncate">{n.subject}</p>
                <button
                  onClick={() => {
                    setDismissed((prev) => {
                      const next = new Set(prev);
                      next.delete(n.id);
                      saveSet(LS_DISMISSED, next);
                      return next;
                    });
                    syncHideKeep(n.id, "show");
                    // Restored whole: its bullets read in Topic / Day come back unread.
                    const ks = new Set(issueKeys(n));
                    if ([...seen].some((k) => ks.has(k))) {
                      const next = new Set([...seen].filter((k) => !ks.has(k)));
                      setSeen(next);
                      persistSeen(next);
                    }
                  }}
                  className="text-[10px] text-slate-600 hover:text-slate-300 transition-colors ml-2 flex-shrink-0"
                >
                  Restore
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
