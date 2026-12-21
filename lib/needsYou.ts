// Needs you — the items with YOUR name on them, by kind (Glance redesign
// phase 4, 2026-12-21: "Needs you now may need some tabs or pills to show
// me the different types … there is a lot in there").
//
// PURE, client-safe, tested (tests/needsYou.test.ts). Only your own items:
// tasks due or overdue, mail the triage called High, and family deadlines
// past due or due this week. The world rows that used to share this list
// (weather, disasters, posture, OSINT) live in Right Now, where a badge
// says whether they are new.

export type NeedKind = "task" | "mail" | "family";
export type NeedPill = "all" | "overdue" | "task" | "mail" | "family";
export const NEED_PILLS: NeedPill[] = ["all", "overdue", "task", "mail", "family"];
export const PILL_LABEL: Record<NeedPill, string> = { all: "All", overdue: "Overdue", task: "Tasks", mail: "Mail", family: "Family" };

export interface NeedTaskIn { id: string; title: string; state: "overdue" | "today"; /** yyyy-mm-dd… (Google Tasks due is a date). */ due?: string }
export interface NeedMailIn {
  id: string; account: "primary" | "secondary"; subject: string; from: string;
  date?: string; why?: string; summary?: string; unseen?: boolean; keep?: boolean;
}
export interface NeedFamilyIn { id: string; title: string; dueISO: string | null; daysUntil: number | null }
export interface NeedFamilyWeek { lapsed?: NeedFamilyIn[]; dueSoon?: NeedFamilyIn[]; conflicts?: { title: string; reason?: string }[] }

export interface NeedItem {
  id: string;
  kind: NeedKind;
  title: string;
  sub: string;
  /** OVERDUE · TODAY · PAST DUE · DUE IN 3 D · 4 D (mail age) · NEW. */
  tag: string;
  overdue: boolean;
  /** Mail rows: every message id the row stands for (merged duplicates). */
  ids: string[];
  account?: "primary" | "secondary";
  count: number;
  unseen?: boolean;
  keep?: boolean;
  /** Sort within a kind: lower first. */
  order: number;
}

function senderName(from: string): string {
  const m = /^\s*"?([^"<]+?)"?\s*</.exec(from);
  const name = (m ? m[1] : from).trim();
  return name.replace(/@.*/, "") || from;
}

/** A subject with its reply / forward prefixes and counters stripped — two
 *  "Security alert" mails from Google are one row "×2". */
export function subjectKey(subject: string): string {
  return subject.toLowerCase()
    .replace(/^\s*((re|fw|fwd|aw)\s*:\s*)+/g, "")
    .replace(/\(\d+\)|\[\d+\]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** "4 D" / "3 H" / "20 M" — the age chip on a mail row. */
export function ageTag(iso: string | undefined, nowMs: number): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "MAIL";
  const m = Math.max(0, Math.round((nowMs - t) / 60_000));
  if (m < 60) return `${m} M`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} H`;
  return `${Math.round(h / 24)} D`;
}

/** The "why" a mail row is here: the triage's own reason, else its summary. */
export function mailWhy(m: NeedMailIn): string {
  const why = (m.why ?? "").trim();
  if (why && !/^not triaged/i.test(why) && !/^triaging/i.test(why)) return why;
  return (m.summary ?? "").trim();
}

/** "5 d late" — whole calendar days between a task's due date and today. */
export function daysLate(due: string | undefined, todayYmd: string): number | null {
  const d = due?.slice(0, 10);
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  return Math.round((Date.parse(`${todayYmd}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 86_400_000);
}

export function buildNeeds(input: { tasks: NeedTaskIn[]; mail: NeedMailIn[]; family: NeedFamilyWeek | null; todayYmd?: string }, nowMs: number): NeedItem[] {
  const out: NeedItem[] = [];
  const today = input.todayYmd ?? new Date(nowMs).toISOString().slice(0, 10);

  input.tasks.forEach((t, i) => {
    out.push({
      id: `task-${t.id}`, kind: "task", title: t.title || "(untitled task)",
      sub: t.state === "overdue" ? ((n) => (n && n > 0 ? `was due ${t.due!.slice(0, 10)} · ${n} d late` : "past its due date"))(daysLate(t.due, today)) : "due today",
      tag: t.state === "overdue" ? "OVERDUE" : "TODAY", overdue: t.state === "overdue", ids: [t.id], count: 1,
      order: (t.state === "overdue" ? 0 : 1000) + i,
    });
  });

  // Mail: merge the same sender + subject into one row.
  const groups = new Map<string, NeedMailIn[]>();
  for (const m of input.mail) {
    const key = `${m.account}|${senderName(m.from).toLowerCase()}|${subjectKey(m.subject)}`;
    const g = groups.get(key);
    if (g) g.push(m); else groups.set(key, [m]);
  }
  for (const g of Array.from(groups.values())) {
    g.sort((a, b) => (Date.parse(b.date ?? "") || 0) - (Date.parse(a.date ?? "") || 0));
    const lead = g[0];
    const oldest = g[g.length - 1];
    const why = mailWhy(lead);
    const unseen = g.some((m) => m.unseen);
    out.push({
      id: `mail-${lead.id}`, kind: "mail", title: lead.subject || "(no subject)",
      sub: [senderName(lead.from), why].filter(Boolean).join(" · "),
      tag: unseen ? "NEW" : ageTag(oldest.date, nowMs), overdue: false,
      ids: g.map((m) => m.id), account: lead.account, count: g.length, unseen,
      keep: g.some((m) => m.keep),
      // New first, then newest first.
      order: (unseen ? 0 : 1e13) - (Date.parse(lead.date ?? "") || 0),
    });
  }

  const conflicts = input.family?.conflicts ?? [];
  const conflictFor = (title: string) => conflicts.filter((c) => c.title === title).length;
  for (const f of input.family?.lapsed ?? []) {
    const n = conflictFor(f.title);
    out.push({
      id: `family-${f.id}`, kind: "family", title: f.title,
      sub: [f.dueISO ? `was due ${f.dueISO}` : null, n ? `${n} trip conflict${n === 1 ? "" : "s"}` : null].filter(Boolean).join(" · "),
      tag: "PAST DUE", overdue: true, ids: [f.id], count: 1, order: f.daysUntil ?? 0,
    });
  }
  for (const f of input.family?.dueSoon ?? []) {
    const n = conflictFor(f.title);
    const d = f.daysUntil ?? null;
    out.push({
      id: `family-${f.id}`, kind: "family", title: f.title,
      sub: [f.dueISO ? `due ${f.dueISO}` : null, n ? `${n} trip conflict${n === 1 ? "" : "s"} while you're away` : null].filter(Boolean).join(" · "),
      tag: d === 0 ? "TODAY" : d != null ? `DUE IN ${d} D` : "DUE SOON", overdue: false, ids: [f.id], count: 1,
      order: 1000 + (d ?? 99),
    });
  }
  return out;
}

export function filterNeeds(items: NeedItem[], pill: NeedPill): NeedItem[] {
  if (pill === "all") return items;
  if (pill === "overdue") return items.filter((i) => i.overdue);
  return items.filter((i) => i.kind === pill);
}

export interface PillCount { n: number; urgent: boolean }
export function pillCounts(items: NeedItem[]): Record<NeedPill, PillCount> {
  const c = (xs: NeedItem[]): PillCount => ({ n: xs.length, urgent: xs.some((x) => x.overdue) });
  return {
    all: c(items),
    overdue: c(items.filter((i) => i.overdue)),
    task: c(items.filter((i) => i.kind === "task")),
    mail: c(items.filter((i) => i.kind === "mail")),
    family: c(items.filter((i) => i.kind === "family")),
  };
}

const KIND_ORDER: NeedKind[] = ["task", "mail", "family"];
const KIND_NOUN: Record<NeedKind, string> = { task: "Tasks", mail: "Mail", family: "Family" };

export interface NeedGroup { kind: NeedKind; label: string; items: NeedItem[] }

/** Groups in a fixed order (tasks, mail, family), each sorted overdue first;
 *  the header says how many and what kind of urgent ("Tasks · 3 overdue",
 *  "Mail · 3 asking for you", "Family · 2 past due"). */
export function groupNeeds(items: NeedItem[]): NeedGroup[] {
  const out: NeedGroup[] = [];
  for (const kind of KIND_ORDER) {
    const xs = items.filter((i) => i.kind === kind).sort((a, b) => a.order - b.order);
    if (!xs.length) continue;
    const od = xs.filter((x) => x.overdue).length;
    const n = xs.reduce((s, x) => s + x.count, 0);
    const label = kind === "task" ? `${KIND_NOUN.task} · ${od ? `${od} overdue` : `${xs.length} due today`}${od && xs.length > od ? ` · ${xs.length - od} today` : ""}`
      : kind === "mail" ? `${KIND_NOUN.mail} · ${n} asking for you`
      : `${KIND_NOUN.family} · ${od ? `${od} past due` : `${xs.length} due this week`}${od && xs.length > od ? ` · ${xs.length - od} this week` : ""}`;
    out.push({ kind, label, items: xs });
  }
  return out;
}

export function sanitizePill(raw: unknown): NeedPill {
  return typeof raw === "string" && (NEED_PILLS as string[]).includes(raw) ? (raw as NeedPill) : "all";
}

/** A remembered pill that has nothing under it falls back to All, so the
 *  block never opens on an empty view while other items wait. */
export function effectivePill(pill: NeedPill, counts: Record<NeedPill, PillCount>): NeedPill {
  return counts[pill].n > 0 ? pill : "all";
}
