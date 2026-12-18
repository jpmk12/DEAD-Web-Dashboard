"use client";

// The Topic and Day views of the newsletter queue (2026-12-18, mockup
// docs/mockups/newsletter-review.html, option A as default). Pure rendering
// over lib/newsletterGroups; the seen / dismiss state lives in
// NewsletterSection, which owns the queue.

import { useEffect, useMemo, useRef, useState } from "react";
import type { NewsletterSummary } from "@/lib/types";
import {
  groupByTopic, groupByDay, issueKeys, topicForBullet, shortAge, EVERYTHING_ELSE,
  type TopicGroup, type TopicPoint, type ReviewView,
} from "@/lib/newsletterGroups";
import { gmailMessageUrl } from "@/lib/gmailLink";
import { ExternalLinkIcon } from "@/lib/icons";
import { useEffectiveZone } from "@/lib/zoneClient";

type Badge = (sourceId: string) => { label: string; className: string };

interface Props {
  view: Exclude<ReviewView, "issue">;
  issues: NewsletterSummary[];
  watchlist: string[];
  threads: string[];
  seen: Set<string>;
  saved: Set<string>;
  badgeFor: Badge;
  /** Mark keys seen. `opened` = issues whose points were on screen (the read signal). */
  onSeen: (keys: string[], label: string, opened: string[]) => void;
  onSave: (point: TopicPoint) => void;
  onOpen: (issueId: string) => void;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The topic word highlighted inside a bullet (watch / thread groups only). */
function Highlight({ text, term }: { text: string; term: string | null }) {
  if (!term) return <>{text}</>;
  const words = term.split(/\s+/).filter((w) => w.length >= 3).map(esc);
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`((?<![A-Za-z0-9])(?:${words.join("|")}))`, "gi");
  const parts = text.split(re);
  return <>{parts.map((p, i) => (i % 2 === 1 ? <mark key={i} className="bg-transparent text-orange-300 font-semibold">{p}</mark> : <span key={i}>{p}</span>))}</>;
}

function GroupChip({ g }: { g: Pick<TopicGroup, "key" | "kind"> }) {
  const cls = g.kind === "watch" ? "text-orange-300 bg-orange-500/10 border-orange-500/30"
    : g.kind === "thread" ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/30"
    : "text-slate-400 border-slate-700";
  return (
    <span className={`text-[10px] font-bold uppercase tracking-wider rounded px-1.5 py-0.5 border ${cls}`}>
      {g.kind === "watch" ? `⚑ ${g.key}` : g.kind === "thread" ? `thread · ${g.key}` : g.key}
    </span>
  );
}

export default function NewsletterReview(p: Props) {
  return p.view === "topic" ? <TopicView {...p} /> : <DayView {...p} />;
}

// ── Topic ────────────────────────────────────────────────────────────────
function TopicView({ issues, watchlist, threads, seen, saved, badgeFor, onSeen, onSave, onOpen }: Props) {
  const groups = useMemo(() => groupByTopic(issues, { watchlist, threads, seen }), [issues, watchlist, threads, seen]);
  // Everything else starts folded; the user's folds hold for the session.
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const isFolded = (k: string) => folds[k] ?? k === EVERYTHING_ELSE;
  const [cursor, setCursor] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const now = Date.now();

  // The points the keyboard walks: open groups only, in screen order.
  const flat = useMemo(() => groups.flatMap((g) => (isFolded(g.key) ? [] : g.points.map((pt) => ({ g, pt })))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, folds]);
  useEffect(() => { if (cursor >= flat.length) setCursor(flat.length - 1); }, [flat.length, cursor]);

  const groupDone = (g: TopicGroup) =>
    onSeen(g.points.flatMap((pt) => pt.keys), g.key, isFolded(g.key) ? [] : g.issueIds);
  const pointDone = (pt: TopicPoint) => onSeen(pt.keys, "1 point", pt.from.map((f) => f.id));

  // Keyboard: j / k move · x this point seen · X the group done · s save ·
  // o open the issue · Enter fold the group. Only while this view is on
  // screen (News › Read, Topic) and never inside an input or a dialog.
  const live = useRef({ flat, cursor });
  live.current = { flat, cursor };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.body.dataset.tab !== "news") return;
      const root = rootRef.current;
      if (!root || root.offsetParent === null) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest("input, textarea, select, [contenteditable=true]") || t.isContentEditable)) return;
      if (document.querySelector("[aria-modal=true]")) return;
      const { flat: f, cursor: c } = live.current;
      if (!f.length) return;
      const cur = c >= 0 ? f[c] : null;
      const move = (to: number) => {
        const n = Math.max(0, Math.min(f.length - 1, to));
        setCursor(n);
        root.querySelector(`[data-pt="${f[n].pt.keys[0]}"]`)?.scrollIntoView({ block: "nearest" });
      };
      if (e.key === "j") { e.preventDefault(); move(c + 1); }
      else if (e.key === "k") { e.preventDefault(); move(c - 1); }
      else if (e.key === "x" && cur) { e.preventDefault(); pointDone(cur.pt); }
      else if (e.key === "X" && cur) { e.preventDefault(); groupDone(cur.g); }
      else if (e.key === "s" && cur) { e.preventDefault(); onSave(cur.pt); }
      else if (e.key === "o" && cur) {
        e.preventDefault();
        const f0 = cur.pt.from[0];
        const href = gmailMessageUrl(f0.id, f0.accountEmail);
        if (href) { onOpen(f0.id); window.open(href, "_blank", "noopener,noreferrer"); }
      } else if (e.key === "Enter" && cur) { e.preventDefault(); setFolds((m) => ({ ...m, [cur.g.key]: !isFolded(cur.g.key) })); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folds, onSeen, onSave, onOpen]);

  if (!groups.length) {
    return <p className="px-4 py-6 text-sm text-slate-500 text-center bg-slate-900 rounded-xl border border-slate-800">Every point is read. The issues have left the queue; Catch me up still covers them.</p>;
  }

  let flatIdx = -1;
  return (
    <div ref={rootRef} className="bg-slate-900 rounded-xl border border-slate-800 overflow-hidden" data-nl-review="topic">
      {groups.map((g) => {
        const folded = isFolded(g.key);
        const term = g.kind === "none" ? null : g.key;
        // Inside Everything else, points sit under their issue so the fold
        // still reads as newsletters, not one long list.
        const byIssue = g.kind === "none";
        let lastIssue = "";
        return (
          <section key={g.key} className="border-t border-slate-800 first:border-t-0" data-nl-group={g.key}>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-4 py-2.5 bg-slate-950/40">
              <button type="button" onClick={() => setFolds((m) => ({ ...m, [g.key]: !folded }))} aria-expanded={!folded} className="flex items-center gap-2 min-w-0 text-left">
                <GroupChip g={g} />
                <span className="text-[11px] text-slate-500">
                  {g.points.length} point{g.points.length === 1 ? "" : "s"} from {g.issueIds.length} issue{g.issueIds.length === 1 ? "" : "s"}
                  {Number.isFinite(g.newestMs) ? ` · newest ${shortAge(new Date(g.newestMs).toISOString(), now)}` : ""}
                  {byIssue ? " — not on your watchlist or a thread" : ""}
                </span>
                <span className="text-slate-500 text-xs">{folded ? "▾" : "▴"}</span>
              </button>
              <button type="button" data-nl-done={g.key} onClick={() => groupDone(g)}
                title={`Mark these ${g.points.length} point${g.points.length === 1 ? "" : "s"} seen — an issue leaves the queue once all its points are seen`}
                className="ml-auto text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-md border border-emerald-500/40 text-emerald-400 bg-emerald-500/5 hover:bg-emerald-500/15">
                ✓ Done · {g.key}
              </button>
            </div>
            {!folded && (
              <ul className="py-1">
                {g.points.map((pt) => {
                  flatIdx += 1;
                  const at = flatIdx;
                  const head = byIssue && pt.from[0].id !== lastIssue ? pt.from[0] : null;
                  if (byIssue) lastIssue = pt.from[0].id;
                  const isSaved = pt.keys.some((k) => saved.has(k));
                  return (
                    <li key={pt.keys[0]}>
                      {head && (
                        <div className="flex flex-wrap items-center gap-2 px-4 pt-2 pb-0.5">
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md ${badgeFor(head.source).className}`}>{badgeFor(head.source).label}</span>
                          <span className="text-xs font-semibold text-slate-300 min-w-0 truncate">{head.subject}</span>
                          <span className="text-[10px] text-slate-600 font-mono whitespace-nowrap">{shortAge(head.date, now)}</span>
                        </div>
                      )}
                      <div data-pt={pt.keys[0]} onClick={() => setCursor(at)}
                        className={`group grid grid-cols-[10px_minmax(0,1fr)_auto] gap-x-2.5 px-4 py-1.5 hover:bg-slate-800/40 ${cursor === at ? "bg-sky-500/5 shadow-[inset_2px_0_0_rgb(125_211_252)]" : ""}`}>
                        <span className={`mt-[7px] w-1.5 h-1.5 rounded-full ${g.kind === "none" ? "bg-slate-600" : "bg-orange-400"}`} />
                        <div className="min-w-0">
                          <p className="text-sm text-slate-200 leading-snug">
                            <Highlight text={pt.text} term={term} />
                            {pt.also.length > 0 && <span className="ml-1.5 text-[10px] text-slate-500">also {pt.also.join(", ")}</span>}
                            {pt.via === "subject" && <span className="ml-1.5 text-[10px] text-slate-600" title="The bullet names no topic; its issue's subject does">via subject</span>}
                          </p>
                          {!byIssue && (
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-slate-500">
                              {pt.from.length > 1 && <span className="text-[9.5px] font-bold text-sky-300 border border-sky-400/30 rounded px-1">×{pt.from.length} issues</span>}
                              {pt.from.map((f, i) => (
                                <span key={f.id} className="inline-flex items-center gap-1.5 min-w-0">
                                  {i > 0 && <span className="text-slate-700">·</span>}
                                  <span className={`text-[9px] font-bold px-1.5 py-px rounded ${badgeFor(f.source).className}`}>{badgeFor(f.source).label}</span>
                                  <span className="truncate max-w-[280px]">{f.subject}</span>
                                  <span className="font-mono text-slate-600 whitespace-nowrap">{shortAge(f.date, now)}</span>
                                </span>
                              ))}
                            </div>
                          )}
                          {byIssue && pt.from.length > 1 && <span className="text-[9.5px] font-bold text-sky-300 border border-sky-400/30 rounded px-1">×{pt.from.length} issues</span>}
                        </div>
                        <div className="flex items-start gap-0.5 text-slate-600">
                          <button type="button" onClick={(e) => { e.stopPropagation(); pointDone(pt); }} title="Seen — remove this point (x)" aria-label="Mark this point seen"
                            className="w-6 h-6 rounded hover:text-emerald-400 hover:bg-emerald-500/10 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100">✓</button>
                          <button type="button" onClick={(e) => { e.stopPropagation(); onSave(pt); }} title={isSaved ? "Saved" : "Save this point (s)"} aria-label="Save this point"
                            className={`w-6 h-6 rounded ${isSaved ? "text-emerald-400" : "hover:text-emerald-400 hover:bg-emerald-500/10"}`}>{isSaved ? "★" : "☆"}</button>
                          {(() => {
                            const f0 = pt.from[0];
                            const href = gmailMessageUrl(f0.id, f0.accountEmail);
                            return href ? (
                              <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => { e.stopPropagation(); onOpen(f0.id); }}
                                title="Open the issue in Gmail (o)" aria-label="Open the issue in Gmail"
                                className="w-6 h-6 inline-flex items-center justify-center rounded hover:text-blue-400 hover:bg-blue-500/10"><ExternalLinkIcon size={11} /></a>
                            ) : null;
                          })()}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      <p className="hidden sm:block px-4 py-2 border-t border-slate-800 text-[10px] text-slate-600">
        Keys: <b className="text-slate-400">j</b>/<b className="text-slate-400">k</b> move · <b className="text-slate-400">x</b> point seen · <b className="text-slate-400">X</b> topic done · <b className="text-slate-400">s</b> save · <b className="text-slate-400">o</b> open · <b className="text-slate-400">Enter</b> fold. An issue leaves the queue once every one of its points is seen.
      </p>
    </div>
  );
}

// ── Day ──────────────────────────────────────────────────────────────────
function DayView({ issues, watchlist, threads, seen, badgeFor, onSeen, onOpen }: Props) {
  const { zone } = useEffectiveZone();
  const now = Date.now();
  const days = useMemo(() => groupByDay(issues, zone, now),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [issues, zone]);
  if (!days.length) {
    return <p className="px-4 py-6 text-sm text-slate-500 text-center bg-slate-900 rounded-xl border border-slate-800">Nothing left to read.</p>;
  }
  return (
    <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-hidden" data-nl-review="day">
      {days.map((d) => {
        const keys = d.issues.flatMap((n) => issueKeys(n));
        const left = keys.filter((k) => !seen.has(k)).length;
        return (
          <section key={d.ymd || "undated"} className="border-t border-slate-800 first:border-t-0" data-nl-day={d.ymd}>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-4 py-2.5 bg-slate-950/40">
              <span className="text-sm font-bold text-slate-100">{d.label}</span>
              <span className="text-[11px] text-slate-500">{d.issues.length} issue{d.issues.length === 1 ? "" : "s"} · {left} point{left === 1 ? "" : "s"} unread</span>
              <button type="button" data-nl-done={d.ymd} onClick={() => onSeen(keys, d.label.split(" · ")[0], d.issues.map((n) => n.id))}
                className="ml-auto text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-md border border-emerald-500/40 text-emerald-400 bg-emerald-500/5 hover:bg-emerald-500/15">
                ✓ Done with this day
              </button>
            </div>
            {d.issues.map((n) => {
              const tps: Pick<TopicGroup, "key" | "kind">[] = [];
              for (const b of n.bullets.length ? n.bullets : [n.subject]) {
                const t = topicForBullet(b, n.subject, watchlist, threads);
                if (t.kind !== "none" && !tps.some((x) => x.key === t.key)) tps.push({ key: t.key, kind: t.kind });
              }
              const href = gmailMessageUrl(n.id, n.accountEmail);
              const term = tps.find((t) => t.kind === "watch")?.key ?? null;
              return (
                <div key={n.id} className="px-4 py-2 border-t border-dashed border-slate-800/70 first-of-type:border-t-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md ${badgeFor(n.source).className}`}>{badgeFor(n.source).label}</span>
                    <span className="text-sm font-semibold text-slate-200 min-w-0">{n.subject}</span>
                    {tps.map((t) => <GroupChip key={t.key} g={t} />)}
                    {tps.length === 0 && <span className="text-[10px] uppercase tracking-wider text-slate-600 border border-slate-700 rounded px-1.5">routine</span>}
                    <span className="text-[10px] text-slate-600 font-mono">{shortAge(n.date, now)}</span>
                    {href && (
                      <a href={href} target="_blank" rel="noopener noreferrer" onClick={() => onOpen(n.id)} title="Open the issue in Gmail" aria-label="Open the issue in Gmail"
                        className="ml-auto w-6 h-6 inline-flex items-center justify-center rounded text-slate-600 hover:text-blue-400 hover:bg-blue-500/10"><ExternalLinkIcon size={11} /></a>
                    )}
                  </div>
                  {n.bullets.length > 0 ? (
                    <ul className="mt-1 ml-4 list-disc space-y-0.5 text-[13px] marker:text-slate-600">
                      {n.bullets.map((b, i) => (
                        <li key={i} className={seen.has(`${n.id}#${i}`) ? "text-slate-600" : "text-slate-300"}><Highlight text={b} term={term} /></li>
                      ))}
                    </ul>
                  ) : <p className="mt-1 ml-4 text-xs text-slate-600 italic">No key facts extracted.</p>}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
