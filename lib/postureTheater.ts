// Posture moves on Glance, as a theater picture (Glance redesign phase 4,
// 2026-12-21: "a good early cue for movement in the theater. Open to
// improvements").
//
// PURE, client-safe, tested (tests/postureTheater.test.ts). Type-only
// imports, so Glance does not load the posture or chatter grammar.
//   - one row per move, each tagged by what it IS (DEPLOY ➜ · RETURN ⬅ ·
//     WORKUP ⟲ · EXERCISE ◇ · REPOSITION ⇄ · LIFT ✈), corroboration said in
//     words: "N SOURCES" or "LEAD · 1";
//   - U.S. lift chatter (tankers / airlift) in the same list;
//   - a theater strip: per command, moves INTO ➜ and OUT ⬅ in the window;
//     a precursor (workup, exercise) is neither and is counted apart;
//   - the "not counted" footer: what only looked like a move, and why.

import type { PostureMove, MoveKind, SetAsideItem } from "./postureMoves";
import type { ChatterCluster } from "./mobilityChatter";
import type { Aor } from "./aor";

export type MoveDir = "in" | "out" | "precursor";
export function moveDir(kind: MoveKind): MoveDir {
  if (kind === "withdraw") return "out";
  if (kind === "workup" || kind === "exercise") return "precursor";
  return "in";
}

export const MOVE_TAG: Record<MoveKind, string> = {
  deploy: "➜ DEPLOY", surge: "➜ SURGE", mobilize: "➜ MOBILIZE", reposition: "⇄ REPOSITION",
  exercise: "◇ EXERCISE", workup: "⟲ WORKUP", withdraw: "⬅ RETURN", lift: "✈ LIFT",
};

/** The note under a precursor — what usually follows it. */
const KIND_NOTE: Partial<Record<MoveKind, string>> = {
  workup: "pre-deployment workup: a deployment usually follows in weeks",
  exercise: "exercise: forces usually return to garrison when it ends",
};

export interface PmRow {
  id: string;
  kind: MoveKind;
  tag: string;
  dir: MoveDir;
  title: string;
  sub: string;
  aor: Aor;
  actor: string;
  side: string;
  sources: number;
  corroborated: boolean;
  link: string;
  pubDate: string;
  falsifier: string;
  mine: boolean;
}

function ageLabel(iso: string, nowMs: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const h = Math.max(0, (nowMs - t) / 3_600_000);
  return h < 1 ? "<1 h" : h < 24 ? `${Math.round(h)} h` : `${Math.round(h / 24)} d`;
}

const LIFT_FALSIFIER = "ADS-B shows no mobility or tanker lift above the command's own normal within 72 h, or the aircraft are reported returning.";

/** One list: posture moves (their own `lift` rows dropped — the chatter
 *  clusters below say more) and U.S. lift chatter clusters. Corroborated
 *  first, then newest. */
export function postureRows(moves: PostureMove[], chatter: ChatterCluster[], nowMs: number): PmRow[] {
  const rows: PmRow[] = [];
  for (const m of moves) {
    if (m.kind === "lift") continue;
    const where = m.aor !== "UNKNOWN" ? m.aor : "command unresolved";
    rows.push({
      id: m.id, kind: m.kind, tag: MOVE_TAG[m.kind], dir: moveDir(m.kind),
      title: m.headline,
      sub: [KIND_NOTE[m.kind], m.actor !== "unattributed" ? m.actor : null, where, ageLabel(m.pubDate, nowMs), m.corroborated ? null : m.source].filter(Boolean).join(" · "),
      aor: m.aor, actor: m.actor, side: m.side, sources: m.sources, corroborated: m.corroborated,
      link: m.link, pubDate: m.pubDate, falsifier: m.falsifier, mine: false,
    });
  }
  for (const c of chatter) {
    const what = [c.count ? `${c.count}×` : "", c.airframes.slice(0, 2).join("/") || (c.tankers ? "tankers" : "airlift")].filter(Boolean).join(" ");
    const verb = c.direction === "away" ? "returning from" : c.direction === "toward" ? "toward" : "moving";
    const place = c.places.length ? c.places.slice(0, 2).join(" / ") : c.aor !== "UNKNOWN" ? c.aor : "";
    rows.push({
      id: `lift-${c.id}`, kind: "lift", tag: MOVE_TAG.lift, dir: c.direction === "away" ? "out" : c.direction === "toward" ? "in" : "precursor",
      title: `${what} ${verb}${place ? ` ${place}` : ""}`.replace(/\s+/g, " ").trim(),
      sub: [c.aor !== "UNKNOWN" ? c.aor : "command unresolved", `${c.reports} report${c.reports === 1 ? "" : "s"}`, ageLabel(c.pubDate, nowMs), c.corroborated ? null : c.lead.source, "reported, not observed"].filter(Boolean).join(" · "),
      aor: c.aor, actor: c.actor, side: c.side, sources: c.sources, corroborated: c.corroborated,
      link: c.lead.link, pubDate: c.pubDate, falsifier: LIFT_FALSIFIER, mine: c.mine,
    });
  }
  return rows.sort((a, b) =>
    Number(b.corroborated) - Number(a.corroborated) ||
    Number(b.mine) - Number(a.mine) ||
    (Date.parse(b.pubDate) || 0) - (Date.parse(a.pubDate) || 0));
}

/** "3 SOURCES" or "LEAD · 1" — corroboration in words. */
export function corLabel(r: PmRow): string {
  return r.corroborated ? `${r.sources} SOURCES` : "LEAD · 1";
}

const CMD_ORDER: Aor[] = ["CENTCOM", "EUCOM", "INDOPACOM", "AFRICOM", "NORTHCOM", "SOUTHCOM"];

export interface TheaterCell {
  key: Aor | "all";
  label: string;
  into: number;
  out: number;
  precursor: number;
  total: number;
  /** "➜ 1 · ⬅ 1" · "1 workup" · "quiet" · "4 moves". */
  line: string;
}

function precursorWord(rows: PmRow[]): string {
  const w = rows.filter((r) => r.kind === "workup").length;
  const e = rows.filter((r) => r.kind === "exercise").length;
  const o = rows.filter((r) => r.dir === "precursor" && r.kind !== "workup" && r.kind !== "exercise").length;
  return [w ? `${w} workup${w === 1 ? "" : "s"}` : "", e ? `${e} exercise${e === 1 ? "" : "s"}` : "", o ? `${o} unclear` : ""].filter(Boolean).join(" · ");
}

/** ALL first, then every command with a move or a watched place (fixed
 *  order — a cell does not jump about), then UNPLACED when a move has no
 *  command. A watched command with nothing reads "quiet": absence of a
 *  report, not evidence of none. */
export function theaterCells(rows: PmRow[], watched: Aor[]): TheaterCell[] {
  const cell = (key: Aor | "all", label: string, xs: PmRow[]): TheaterCell => {
    const into = xs.filter((r) => r.dir === "in").length;
    const out = xs.filter((r) => r.dir === "out").length;
    const precursor = xs.filter((r) => r.dir === "precursor").length;
    const parts = [into ? `➜ ${into}` : "", out ? `⬅ ${out}` : ""].filter(Boolean);
    const pre = precursorWord(xs);
    const line = key === "all"
      ? `${xs.length} move${xs.length === 1 ? "" : "s"}`
      : xs.length === 0 ? "quiet" : [parts.join(" · "), pre].filter(Boolean).join(" · ");
    return { key, label, into, out, precursor, total: xs.length, line };
  };
  const out: TheaterCell[] = [cell("all", "ALL", rows)];
  const want = new Set<Aor>([...watched.filter((a) => a !== "UNKNOWN"), ...rows.map((r) => r.aor).filter((a) => a !== "UNKNOWN")]);
  for (const a of CMD_ORDER) if (want.has(a)) out.push(cell(a, a, rows.filter((r) => r.aor === a)));
  const unplaced = rows.filter((r) => r.aor === "UNKNOWN");
  if (unplaced.length) out.push(cell("UNKNOWN", "UNPLACED", unplaced));
  return out;
}

export function filterRows(rows: PmRow[], key: Aor | "all"): PmRow[] {
  return key === "all" ? rows : rows.filter((r) => r.aor === key);
}

const REASON_NOUN: Record<SetAsideItem["reason"], [string, string]> = {
  award: ["an award citation", "award citations"],
  tracker: ["a weekly fleet tracker", "weekly fleet trackers"],
  opinion: ["an opinion piece", "opinion pieces"],
};

/** "Not counted: 2 headlines that only looked like moves (an award
 *  citation, an opinion piece)." — null when nothing was set aside. */
export function setAsideLine(items: SetAsideItem[]): string | null {
  if (!items.length) return null;
  const by = new Map<SetAsideItem["reason"], number>();
  for (const it of items) by.set(it.reason, (by.get(it.reason) ?? 0) + 1);
  const what = (["award", "tracker", "opinion"] as const)
    .filter((r) => by.has(r))
    .map((r) => { const n = by.get(r)!; return n === 1 ? REASON_NOUN[r][0] : `${n} ${REASON_NOUN[r][1]}`; })
    .join(", ");
  return `Not counted: ${items.length} headline${items.length === 1 ? "" : "s"} that only looked like ${items.length === 1 ? "a move" : "moves"} (${what}).`;
}

/** Server + client set-aside lists merged by title. */
export function mergeSetAside(a: SetAsideItem[], b: SetAsideItem[]): SetAsideItem[] {
  const seen = new Set<string>();
  const out: SetAsideItem[] = [];
  for (const it of [...a, ...b]) {
    const k = it.title.trim().toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(it);
  }
  return out;
}
