// Module-level store for background brief generation.
// prefetchBriefing() fires once articles+newsletters are loaded and keeps
// the result in clientCache so BriefingModal can display it instantly.
//
// The thin-brief bug (2026-09-30): the brief is day-cached, so WHATEVER
// inputs the first POST carries are the day's brief. After the August spend
// cut the OSINT feed stopped loading in the background, and newsletters
// often land after the first articles — so the first POST went out with no
// OSINT signals and no newsletter bullets, the model wrote a short brief,
// and it was cached for the day. TabShell now gates the first POST on every
// input reporting (or a grace timer), and this module allows ONE bounded
// upgrade: if the brief it holds was generated with zero newsletters or zero
// OSINT signals and those have since arrived, it asks once more. The server
// applies the same rule (`shouldUpgradeBrief`), so a re-ask never spends
// unless it really adds a section, and never more than once a day.

import { clientCache, CACHE_TTL } from "./clientCache";
import { shouldUpgradeBrief, generationsOf, MAX_GENERATIONS, type BriefInputs, type BriefUpgradeRecord } from "./briefingUpgrade";
import { fetchEffectiveZone, deviceZone } from "./zoneClient";

export const CACHE_KEY = "briefing:result";

let inflight: Promise<void> | null = null;

// ── The brief's state, shared by the Glance card and the modal (2026-12-21,
//    Glance phase 3: "it sat on 'being generated' with no time, no fallback
//    and no error"). The server now answers within 20 s and keeps writing in
//    the background (202 `pending`); this module polls GET /api/briefing
//    until today's brief lands, and keeps the newest OLDER brief so the card
//    can show it in today's place, labelled. ──
export interface OlderBrief { briefing: unknown; generatedAt: number }
export type BriefStatus =
  | { status: "idle" }
  | { status: "writing"; startedAt: number }
  | { status: "failed"; reason: string }
  | { status: "ready" };
let state: BriefStatus = { status: "idle" };
let older: OlderBrief | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) { try { l(); } catch { /* ignore */ } } };
const setState = (s: BriefStatus) => { state = s; emit(); };
export function getBriefState(): { state: BriefStatus; older: OlderBrief | null } { return { state, older }; }
export function subscribeBrief(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

const POLL_MS = 10_000;
const POLL_TRIES = 42; // ~7 min — past the server's 300-s model ceiling
let polling: Promise<unknown> | null = null;

interface StatusBody {
  briefing?: unknown; pending?: boolean; startedAt?: number | null;
  failed?: string | null; latest?: OlderBrief | null; error?: string;
  /** The brief returned is the OLD one: a refresh is still being written. */
  regenerating?: boolean;
  /** A refresh newer than the brief returned failed (the old brief stands). */
  refreshFailed?: string | null;
}

async function readStatus(): Promise<StatusBody | null> {
  try {
    const z = await fetchEffectiveZone();
    const r = await fetch(`/api/briefing?tz=${encodeURIComponent(z?.zone ?? deviceZone())}`, { cache: "no-store" });
    return r.ok ? (await r.json()) as StatusBody : null;
  } catch { return null; }
}

/** Take a brief from a status reply. True only when it is the FINAL one — a
 *  brief served while a refresh is still being written is kept on screen but
 *  the poll goes on; a refresh that failed after it is reported. */
function adopt(b: StatusBody): boolean {
  if (b.latest) older = b.latest;
  if (b.briefing) {
    clientCache.set(CACHE_KEY, b.briefing, CACHE_TTL.NEWS);
    const rec = b.briefing as BriefUpgradeRecord;
    lastBrief = { ...rec, inputs: rec.inputs ?? lastBrief?.inputs };
    if (b.regenerating) return false;
    if (b.refreshFailed) { setState({ status: "failed", reason: b.refreshFailed }); return true; }
    setState({ status: "ready" });
    return true;
  }
  return false;
}

/** Poll until today's brief lands, the server reports a failure, or the
 *  tries run out. Resolves to the brief (null when none landed). */
export function watchBrief(startedAt?: number): Promise<unknown | null> {
  if (startedAt) setState({ status: "writing", startedAt });
  if (polling) return polling.then(() => clientCache.peek(CACHE_KEY) ?? null);
  polling = (async () => {
    for (let i = 0; i < POLL_TRIES; i++) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      const b = await readStatus();
      if (!b) continue;
      if (adopt(b)) return;
      if (b.failed) { setState({ status: "failed", reason: b.failed }); return; }
      if (b.pending && b.startedAt) { if (state.status !== "writing") setState({ status: "writing", startedAt: b.startedAt }); continue; }
      // Neither written nor writing: the generation ended without a brief.
      if (!b.pending && i > 0) { setState({ status: "failed", reason: "Today's brief did not finish — retry" }); return; }
    }
    if (state.status === "writing") setState({ status: "failed", reason: "Today's brief is taking longer than expected — retry" });
  })().finally(() => { polling = null; });
  return polling.then(() => clientCache.peek(CACHE_KEY) ?? null);
}

/** Learn where today's brief stands without starting one (the Glance card on
 *  mount, a second tab): today's brief, a generation in progress, a failure,
 *  and the newest older brief. */
export function checkBriefStatus(): void {
  if (clientCache.isFresh(CACHE_KEY)) { if (state.status !== "ready") setState({ status: "ready" }); return; }
  void readStatus().then((b) => {
    if (!b || adopt(b)) return;
    if (b.regenerating && b.startedAt) { void watchBrief(b.startedAt); return; }
    if (b.failed && state.status !== "writing") setState({ status: "failed", reason: b.failed });
    else if (b.pending && b.startedAt) void watchBrief(b.startedAt);
    else emit();
  });
}
/** What the brief now in clientCache was generated (or served) from — its
 *  inputs, its generation count and whether it has any sections — so the
 *  SAME rule the server applies can decide whether a re-ask would spend. */
let lastBrief: BriefUpgradeRecord | null = null;
/** Re-asks this page has made; together with the server's generation count
 *  this keeps the client from asking past MAX_GENERATIONS. */
let reasksThisSession = 0;
/** The server rate-limits generation to one per 15 s per user; an upgrade
 *  re-ask arriving inside that window would 429 and be lost. */
const UPGRADE_GAP_MS = 16_000;
let lastPostAt = 0;
let upgradeTimer: ReturnType<typeof setTimeout> | null = null;

export function prefetchBriefing(
  articles: unknown[],
  newsletters: unknown[],
  events: unknown[],
  osint: unknown[] = [],
): void {
  if (articles.length === 0) return;
  const inputs: BriefInputs = { articles: articles.length, newsletters: newsletters.length, osint: osint.length, events: events.length };

  if (clientCache.isFresh(CACHE_KEY)) {
    // Held brief is thin and the missing inputs are here now: a bounded
    // re-ask, spaced past the server's rate limit. The server applies the
    // same rule, so a re-ask it disagrees with costs one cached read.
    const canReask = lastBrief
      && generationsOf(lastBrief) + reasksThisSession < MAX_GENERATIONS
      && shouldUpgradeBrief(lastBrief, inputs);
    if (canReask && !upgradeTimer) {
      const wait = Math.max(0, UPGRADE_GAP_MS - (Date.now() - lastPostAt));
      upgradeTimer = setTimeout(() => {
        upgradeTimer = null;
        reasksThisSession += 1;
        post(articles, newsletters, events, osint, inputs);
      }, wait);
    }
    return;
  }
  if (inflight) return;
  post(articles, newsletters, events, osint, inputs);
}

/** ↻ retry from the card after a failure: a forced generation (refresh=1
 *  passes the server's 60-s failure hold). */
export function retryBriefing(articles: unknown[], newsletters: unknown[], events: unknown[], osint: unknown[] = []): void {
  if (inflight) return;
  const inputs: BriefInputs = { articles: articles.length, newsletters: newsletters.length, osint: osint.length, events: events.length };
  post(articles, newsletters, events, osint, inputs, true);
}

function post(articles: unknown[], newsletters: unknown[], events: unknown[], osint: unknown[], inputs: BriefInputs, refresh = false): void {
  // The EFFECTIVE zone (lib/effectiveZone: pin › active trip › device) so the
  // brief's "today"/schedule/weather follow where the operator IS, not only
  // the laptop clock. The server applies the same rule; sending the zone
  // keeps the cache key and the prose in step with the Glance rail.
  lastPostAt = Date.now();

  if (state.status !== "ready") setState({ status: "writing", startedAt: Date.now() });
  inflight = fetchEffectiveZone()
    .then((z) => fetch(`/api/briefing${refresh ? "?refresh=1" : ""}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ articles, newsletters, events, osint, tz: z?.zone ?? deviceZone() }),
    }))
    .then(async (r) => {
      const data = await r.json().catch(() => ({ error: `The server answered HTTP ${r.status} without a body` }));
      if (r.status === 202 || data.pending) {
        // Still writing in the background — poll until it lands. The
        // in-flight promise spans the poll so the modal can wait on it.
        await watchBrief(typeof data.startedAt === "number" ? data.startedAt : Date.now());
        return;
      }
      if (!data.error && data.briefing) {
        clientCache.set(CACHE_KEY, data.briefing, CACHE_TTL.NEWS);
        // Prefer the server's own record of what the brief was built from
        // (a cached brief from another device carries its inputs); else ours.
        const b = (data.briefing ?? {}) as BriefUpgradeRecord;
        lastBrief = { ...b, inputs: b.inputs ?? inputs };
        setState({ status: "ready" });
      } else if (!clientCache.peek(CACHE_KEY)) {
        setState({ status: "failed", reason: String(data.error ?? "Today's brief failed") });
        void readStatus().then((b) => { if (b?.latest) { older = b.latest; emit(); } });
      }
    })
    .catch(() => { if (!clientCache.peek(CACHE_KEY)) setState({ status: "failed", reason: "Could not reach the dashboard to write the brief" }); })
    .finally(() => { inflight = null; });
}

export function getInflight(): Promise<void> | null {
  return inflight;
}
