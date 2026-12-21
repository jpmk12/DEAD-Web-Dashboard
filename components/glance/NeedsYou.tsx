"use client";

// Needs you — your own items by kind, with pills (Glance redesign phase 4).
// Rules in lib/needsYou (pure, tested). Only your items: the world rows the
// old list mixed in (weather, disasters, posture, OSINT) are Right Now's.

import { useEffect, useMemo, useState } from "react";
import type { EmailMessage } from "@/lib/types";
import { sharedGet } from "@/lib/sharedGet";
import { clientCache } from "@/lib/clientCache";
import { toast } from "@/lib/feedback";
import {
  buildNeeds, filterNeeds, groupNeeds, pillCounts, sanitizePill, effectivePill,
  NEED_PILLS, PILL_LABEL, type NeedPill, type NeedFamilyWeek, type NeedItem, type NeedTaskIn,
} from "@/lib/needsYou";

type Nav = (tab: "calendar" | "email" | "family") => void;
const PILL_KEY = "glance.needsYou.pill";
const EMAIL_CACHE_KEY = "gmail:emails";

function readPill(): NeedPill {
  try { return sanitizePill(localStorage.getItem(PILL_KEY)); } catch { return "all"; }
}

const TAG_CLS: Record<string, string> = {
  od: "text-red-300 border-red-500/40 bg-red-500/10",
  today: "text-violet-200 border-violet-500/40 bg-violet-500/10",
  mail: "text-slate-300 border-slate-600 bg-slate-800/50",
  fresh: "text-emerald-300 border-emerald-500/40 bg-emerald-500/10",
  fam: "text-rose-300 border-rose-500/40 bg-rose-500/10",
};

function tagCls(it: NeedItem): string {
  if (it.overdue) return TAG_CLS.od;
  if (it.kind === "mail") return it.unseen ? TAG_CLS.fresh : TAG_CLS.mail;
  if (it.kind === "family") return TAG_CLS.fam;
  return TAG_CLS.today;
}

const GLYPH: Record<NeedItem["kind"], string> = { task: "☐", mail: "◎", family: "♥" };

export default function NeedsYou({
  active, tasks, completing, onComplete, onDefer, emails, emailSeenMs, warming, onNavigate,
}: {
  active: boolean;
  tasks: (NeedTaskIn & { busy?: boolean })[];
  completing: Set<string>;
  onComplete: (id: string) => void;
  onDefer: (id: string) => void;
  emails: EmailMessage[];
  emailSeenMs: number;
  warming: boolean;
  onNavigate: Nav;
}) {
  const [pill, setPill] = useState<NeedPill>("all");
  useEffect(() => { setPill(readPill()); }, []);
  const [family, setFamily] = useState<NeedFamilyWeek | null>(null);
  const [cleared, setCleared] = useState<Set<string>>(new Set());
  const [marking, setMarking] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    sharedGet<NeedFamilyWeek & { empty?: boolean }>("/api/family/week").then((r) => {
      if (!cancelled && r.ok && r.body && typeof r.body === "object") setFamily(r.body);
    });
    return () => { cancelled = true; };
  }, [active]);

  const items = useMemo(() => {
    const mail = emails
      .filter((e) => e.priority === "High" && !cleared.has(e.id))
      .map((e) => ({
        id: e.id, account: e.account, subject: e.subject, from: e.from, date: e.date,
        why: e.why, summary: e.summary, keep: e.keep, unseen: (Date.parse(e.date ?? "") || 0) > emailSeenMs,
      }));
    const d = new Date();
    const todayYmd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return buildNeeds({ tasks, mail, family, todayYmd }, d.getTime());
  }, [tasks, emails, cleared, family, emailSeenMs]);

  const counts = pillCounts(items);
  const view = effectivePill(pill, counts);
  const shown = filterNeeds(items, view);
  const groups = groupNeeds(shown);

  const choose = (p: NeedPill) => {
    setPill(p);
    try { localStorage.setItem(PILL_KEY, p); } catch { /* a convenience, not state */ }
  };

  const markRead = async (it: NeedItem) => {
    if (!it.account || it.keep) return;
    setMarking((s) => new Set(s).add(it.id));
    try {
      const r = await fetch("/api/gmail/mark-read", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: it.ids, account: it.account }),
      });
      const j = r.ok ? await r.json() as { done?: string[]; failed?: string[] } : null;
      const done = j?.done ?? [];
      if (!j) throw new Error(`HTTP ${r.status}`);
      setCleared((s) => { const n = new Set(s); for (const id of done) n.add(id); return n; });
      const cached = clientCache.peek<EmailMessage[]>(EMAIL_CACHE_KEY);
      if (cached) clientCache.set(EMAIL_CACHE_KEY, cached.filter((e) => !done.includes(e.id)), 5 * 60_000);
      if (j.failed?.length) toast.warn(`Gmail refused ${j.failed.length} — left in place`);
    } catch (e) {
      toast.error(`Could not mark read (${e instanceof Error ? e.message : "error"})`);
    } finally {
      setMarking((s) => { const n = new Set(s); n.delete(it.id); return n; });
    }
  };

  const door = view === "mail" ? "email" : view === "family" ? "family" : "calendar";
  const doorLabel = door === "email" ? "Email →" : door === "family" ? "Family →" : "Tasks →";

  return (
    <section className="rounded-lg border border-violet-500/25 bg-violet-950/[0.08] overflow-hidden" data-needs-you>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 border-b border-violet-500/20 bg-slate-800/30">
        <h3 className="text-[11px] font-bold uppercase tracking-widest text-violet-300">Needs you</h3>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Kinds of item">
          {NEED_PILLS.map((p) => {
            const c = counts[p];
            const on = view === p;
            const disabled = p !== "all" && c.n === 0;
            return (
              <button key={p} type="button" role="tab" aria-selected={on} disabled={disabled} data-pill={p}
                onClick={() => choose(p)}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                  on ? "border-violet-400/60 bg-violet-500/20 text-violet-100" : "border-slate-700 text-slate-400 hover:text-slate-200 hover:border-slate-500"
                } disabled:opacity-35 disabled:hover:text-slate-400`}>
                {c.urgent && p !== "overdue" && <span className="w-1.5 h-1.5 rounded-full bg-red-400" aria-hidden />}
                {p === "overdue" && c.n > 0 && <span className="w-1.5 h-1.5 rounded-full bg-red-400" aria-hidden />}
                {PILL_LABEL[p]} <span className="tabular-nums text-slate-400">{c.n}</span>
              </button>
            );
          })}
        </div>
        <button type="button" onClick={() => onNavigate(door)} className="ml-auto text-[10px] font-semibold uppercase tracking-wider text-slate-500 hover:text-violet-300">{doorLabel}</button>
      </div>

      {items.length === 0 ? (
        warming
          ? <div className="px-3 py-4 text-xs text-slate-500 animate-pulse">Reading your tasks and mail…</div>
          : <p className="px-3 py-5 text-center text-xs text-slate-500">Nothing with your name on it right now — no task due, no mail the triage called High, no family date past due.</p>
      ) : (
        <div>
          {groups.map((g) => (
            <div key={g.kind}>
              {(view === "all" || view === "overdue") && (
                <div className="px-3 pt-2 pb-0.5 text-[10px] font-bold uppercase tracking-widest text-slate-500" data-need-group={g.kind}>{g.label}</div>
              )}
              <ul>
                {g.items.map((it) => {
                  const busy = it.kind === "task" ? completing.has(it.ids[0]) : marking.has(it.id);
                  return (
                    <li key={it.id} className="group flex items-start gap-2.5 px-3 py-2 border-l-2 border-l-violet-500/50 hover:bg-violet-500/[0.06]" data-need={it.kind}>
                      {it.kind === "task" ? (
                        <button type="button" onClick={() => onComplete(it.ids[0])} disabled={busy} title="Mark complete" aria-label={`Mark "${it.title}" complete`}
                          className="mt-0.5 flex-shrink-0 w-4 h-4 rounded border border-violet-400/60 hover:bg-violet-500/20 flex items-center justify-center text-[10px] text-violet-200 disabled:opacity-40">
                          {busy ? <span className="animate-pulse">•</span> : <span className="opacity-50 group-hover:opacity-100">✓</span>}
                        </button>
                      ) : (
                        <span className={`mt-0.5 flex-shrink-0 w-4 text-center text-sm ${it.kind === "mail" ? "text-violet-300" : "text-rose-300"}`} aria-hidden>{GLYPH[it.kind]}</span>
                      )}
                      <button type="button" onClick={() => onNavigate(it.kind === "task" ? "calendar" : it.kind === "mail" ? "email" : "family")} className="min-w-0 flex-1 text-left">
                        <span className="block text-sm font-medium text-slate-200 group-hover:text-white leading-snug">
                          {it.title}{it.count > 1 && <span className="ml-1 text-[11px] font-mono text-slate-400">×{it.count}</span>}
                        </span>
                        {it.sub && <span className="block text-xs text-slate-500 truncate">{it.sub}</span>}
                      </button>
                      <span className="flex flex-shrink-0 items-center gap-1.5 mt-0.5">
                        <span className={`text-[9px] font-bold uppercase tracking-wider border rounded px-1.5 py-px ${tagCls(it)}`}>{it.tag}</span>
                        {it.kind === "task" && (
                          <button type="button" onClick={() => onDefer(it.ids[0])} disabled={busy} title="Defer to tomorrow"
                            className="text-[10px] font-semibold text-slate-500 hover:text-violet-300 border border-slate-700 hover:border-violet-400/50 rounded px-1.5 py-px disabled:opacity-30">⏭ tmrw</button>
                        )}
                        {it.kind === "mail" && (
                          it.keep
                            ? <span className="text-[10px] text-amber-300" title="Kept — clear it on the Email tab">⚑ kept</span>
                            : <button type="button" onClick={() => markRead(it)} disabled={busy} title={it.count > 1 ? `Mark all ${it.count} read` : "Mark read"}
                                className="text-[10px] font-semibold text-slate-500 hover:text-emerald-300 border border-slate-700 hover:border-emerald-500/50 rounded px-1.5 py-px disabled:opacity-30">{busy ? "…" : "✓ read"}</button>
                        )}
                        {it.kind === "family" && (
                          <button type="button" onClick={() => onNavigate("family")} className="text-[10px] font-semibold text-slate-500 hover:text-rose-300 border border-slate-700 rounded px-1.5 py-px">open</button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
