// The daily snapshot (PURE, client-safe, tested in tests/snapshotExport.test.ts):
// the dashboard as ONE self-contained HTML file for a computer that has email
// but no Internet, plus the email that carries it (subject, an Outlook-safe
// HTML body and a plain-text body).
//
// Disciplines, the same as every export in the app:
//  - ZERO JavaScript and zero external resources — no fonts, images, styles
//    or links that need the network. Sections open and close with the
//    browser's own <details>, which needs no code.
//  - Every dynamic string goes through esc(). The only markup taken as-is is
//    what our own renderers produced: each SITREP body (lib/sitrepExport) and
//    the map SVG (lib/snapshotMap) — both escape their own text.
//  - "SNAPSHOT AS OF …Z — NOT LIVE" on the file and the email; a section whose
//    source did not answer reads UNAVAILABLE, never empty, never "clear".
//  - No links that leave the file: a headline's source is shown as text,
//    because an http link cannot open on the machine this is for.
//  - Personal surfaces are not inputs at all: there is no field here for
//    family, household, email triage, tasks or documents.

import { esc, SITREP_CSS } from "./sitrepExport";
import { AOR_LABELS } from "./aor";
import type { CommandWxSummary } from "./commandWx";
import type { FlightCategory } from "./types";

export type SnapLed = "r" | "a" | "g" | "u";

export const SNAPSHOT_SECTIONS = [
  { key: "bottom", label: "Bottom line" },
  { key: "changes", label: "What changed" },
  { key: "primer", label: "Where to look first" },
  { key: "news", label: "News — threads & top stories" },
  { key: "newsletters", label: "Newsletter summaries" },
  { key: "calendar", label: "Work calendar (today & tomorrow)" },
  { key: "osint", label: "OSINT — commands, I&W, events" },
  { key: "map", label: "Map (static picture)" },
  { key: "airfields", label: "Airfields & SITREPs" },
  { key: "operational", label: "Lines, demand & crews" },
  { key: "weather", label: "Weather by command, threats, space wx" },
  { key: "economy", label: "Economy — warfare read" },
  { key: "reference", label: "Light data & date tables" },
  { key: "sources", label: "Sources — what answered" },
] as const;
export type SnapshotSectionKey = (typeof SNAPSHOT_SECTIONS)[number]["key"];
export const ALL_SNAPSHOT_SECTIONS: SnapshotSectionKey[] = SNAPSHOT_SECTIONS.map((s) => s.key);

/** Keep only known section keys, in the canonical order; empty or junk → all. */
export function sanitizeSections(raw: unknown): SnapshotSectionKey[] {
  if (!Array.isArray(raw)) return [...ALL_SNAPSHOT_SECTIONS];
  const want = new Set(raw.filter((x): x is string => typeof x === "string"));
  const out = ALL_SNAPSHOT_SECTIONS.filter((k) => want.has(k));
  return out.length ? out : [...ALL_SNAPSHOT_SECTIONS];
}

export interface SnapshotField {
  icao: string; label: string; role: "hub" | "spoke" | null; star: boolean; country: string; aor: string;
  leds: { wx: SnapLed; ops: SnapLed; threat: SnapLed; infra: SnapLed; spectrum: SnapLed } | null;
  driver: string;
}

export interface SnapshotInput {
  atISO: string;
  preparedBy: string;
  /** The declared AO in parts (hub · spokes · AOIs). */
  ao: string[];
  sections: SnapshotSectionKey[];
  /** Posture counts across the watch, for the subject line and the bottom line. */
  posture: { red: number; amber: number; green: number; unknown: number } | null;
  brief: { headline: string; keyDevelopments: string[]; focus: string[]; topStories: string[]; generatedAt: string | null } | null;
  changes: { line: string | null; worse: string[]; better: string[]; fresh: string[] } | null;
  alerts: { severity: string; title: string; sub: string }[] | null;
  primer: { items: { tone: "red" | "amber" | "slate"; subject: string; text: string; note: string }[]; footer: string } | null;
  commands: { label: string; tone: SnapLed; why: string; iw: string | null; posture: string; demand: string | null; events: number }[] | null;
  boards: { label: string; level: string; trajectory: string; anomaly: number; learning: boolean; drivers: string[] }[] | null;
  events: { title: string; kind: string; severity: "red" | "amber" | "sky"; aor: string; when: string | null }[] | null;
  functional: { label: string; tone: SnapLed; why: string; cells: { label: string; tone: SnapLed; text: string }[] }[] | null;
  movement: { moves: string[]; chatter: string[]; themes: string[] } | null;
  straits: { name: string; tone: SnapLed; line: string }[] | null;
  fields: SnapshotField[] | null;
  /** One per SITREP base: the body from sitrepBodyHtml (already escaped). */
  sitreps: { icao: string; label: string; html: string; read: "ai" | "deterministic" | "none" }[];
  sitrepsUnavailable: string[];
  lines: string[] | null;
  demand: { aor: string; direction: string; confidence: string; line: string }[] | null;
  demandSkill: string | null;
  crew: { headline: string; mismatches: string[]; stale: boolean; declared: boolean } | null;
  weather: { aor: string; label: string; summary: CommandWxSummary; fields: { icao: string; cat: FlightCategory; metar: string | null; taf: string | null }[] }[] | null;
  spaceWx: string | null;
  threats: string[] | null;
  /** The map SVG from snapshotMapSvg (trusted). */
  map: string | null;
  threads: { date: string; throughLine: string | null; threads: { label: string; trend: string; headline: string; summary: string; amc: string | null; sources: string[] }[] } | null;
  newsletters: { source: string; subject: string; bullets: string[]; date: string | null }[] | null;
  calendar: { day: string; time: string; title: string; location: string | null }[] | null;
  economy: { read: string | null; fallback: boolean; calls: { actor: string; level: string; call: string }[]; actors: { label: string; level: string; why: string }[]; energy: string[] } | null;
  reference: {
    lunar: { place: string; rows: { date: string; illum: number; dark: string; moonFree: string; eent: string; bmnt: string }[] }[];
    days: { date: string; weekday: string; jd: string; yyddd: string }[];
  } | null;
  sources: { name: string; ok: boolean; note?: string }[];
}

const stampOf = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)}Z`;
const AOR = (a: string) => (AOR_LABELS as Record<string, string>)[a] ?? a;
const has = (i: SnapshotInput, k: SnapshotSectionKey) => i.sections.includes(k);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Day of the year (UTC) — the Julian date a flying schedule prints. */
function jdOf(iso: string): string {
  const d = new Date(iso);
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  return String(Math.floor((d.getTime() - start) / 86_400_000) + 1).padStart(3, "0");
}

// ── Counts and the subject line ─────────────────────────────────────────

const ledRank: Record<SnapLed, number> = { g: 0, u: 1, a: 2, r: 3 };
const worstLed = (l: SnapshotField["leds"]): SnapLed => (l ? (Object.values(l) as SnapLed[]).reduce((w, x) => (ledRank[x] > ledRank[w] ? x : w), "g") : "u");

export interface SnapshotCounts {
  red: number; unknown: number; changes: number; alerts: number; down: number;
  /** The posture read did not answer — the red / UNKNOWN counts cover airfields only. */
  postureBlind: boolean;
  /** The change read did not answer — `changes` is not a count of nothing. */
  changesBlind: boolean;
  alertsBlind: boolean;
}

/** The numbers the subject line and the bottom line carry. PURE. */
export function snapshotCounts(i: SnapshotInput): SnapshotCounts {
  const fields = i.fields ?? [];
  const red = (i.posture?.red ?? 0) + fields.filter((f) => worstLed(f.leds) === "r").length;
  const unknown = (i.posture?.unknown ?? 0) + fields.filter((f) => f.leds === null || worstLed(f.leds) === "u").length;
  const changes = i.changes ? i.changes.worse.length + i.changes.better.length + i.changes.fresh.length : 0;
  return {
    red, unknown, changes, alerts: i.alerts?.length ?? 0, down: i.sources.filter((s) => !s.ok).length,
    postureBlind: i.posture === null, changesBlind: i.changes === null, alertsBlind: i.alerts === null,
  };
}

const changesWord = (c: SnapshotCounts) => (c.changesBlind ? "changes UNAVAILABLE" : `${c.changes} change${c.changes === 1 ? "" : "s"}`);

/** "DEAD daily · Mon 07 Dec · JD 341 · 2 red · 3 UNKNOWN · 4 changes · as of 0600Z". PURE. */
export function snapshotSubject(i: SnapshotInput): string {
  const d = new Date(i.atISO);
  const c = snapshotCounts(i);
  const parts = [
    `DEAD daily · ${DAY[d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, "0")} ${MON[d.getUTCMonth()]}`,
    `JD ${jdOf(i.atISO)}`,
    `${c.red} red`,
    `${c.unknown} UNKNOWN`,
    ...(c.postureBlind ? ["posture UNAVAILABLE"] : []),
    changesWord(c),
  ];
  if (c.down) parts.push(`${c.down} source${c.down === 1 ? "" : "s"} down`);
  parts.push(`as of ${i.atISO.slice(11, 13)}${i.atISO.slice(14, 16)}Z`);
  return parts.join(" · ");
}

export function snapshotFilename(atISO: string): string {
  return `DEAD-snapshot-${atISO.slice(0, 10)}-${atISO.slice(11, 13)}${atISO.slice(14, 16)}Z.html`;
}

// ── The attached file ───────────────────────────────────────────────────

const unavailable = (what: string) => `<p class="ss-na">${esc(what)} — UNAVAILABLE this pass (not clear).</p>`;
const LED_WORD: Record<SnapLed, string> = { r: "RED", a: "AMBER", g: "GREEN", u: "UNKNOWN" };
const dot = (l: SnapLed) => `<span class="ss-dot ss-${l}" title="${LED_WORD[l]}"></span>`;
const lvlCls = (l: string) => (l === "alert" ? "r" : l === "warning" ? "o" : l === "watch" ? "a" : "g");
const sevLed = (s: string): SnapLed => (s === "red" ? "r" : s === "amber" || s === "orange" ? "a" : s === "green" ? "g" : "u");
const ul = (items: string[], cls = "") => `<ul class="ss-ul${cls ? ` ${cls}` : ""}">${items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;

const CAT_HEX: Record<FlightCategory, string> = { VFR: "#22c55e", MVFR: "#3b82f6", IFR: "#ef4444", LIFR: "#d946ef", UNKNOWN: "#475569" };

function section(id: string, title: string, meta: string, body: string, open = true): string {
  return `<details class="ss-sec" id="${id}"${open ? " open" : ""}><summary><span class="ss-sum">${esc(title)}</span><span class="ss-meta">${esc(meta)}</span></summary><div class="ss-body">${body}</div></details>`;
}

function band(s: CommandWxSummary): string {
  const maxN = Math.max(1, ...s.band.map((c) => c.length));
  const cols = s.band.map((col) => `<div class="ss-bcol">${Array.from({ length: maxN }, (_, k) => `<i style="background:${k < col.length ? CAT_HEX[col[k]] : "transparent"}"></i>`).join("")}</div>`).join("");
  const z = (h: number) => `${String(new Date(s.bandStartMs + h * 3_600_000).getUTCHours()).padStart(2, "0")}Z`;
  return `<div class="ss-band" style="height:${Math.min(46, 8 + maxN * 7)}px">${cols}</div><div class="ss-axis"><span>${z(0)}</span><span>${z(6)}</span><span>${z(12)}</span><span>${z(18)}</span><span>${z(24)}</span></div>`;
}

const CSS = `
.ss-wrap{max-width:980px;margin:0 auto;padding:24px 16px 48px;display:flex;flex-direction:column;gap:12px}
.ss-mast{border:1px solid #1e293b;background:rgba(15,23,42,.6);border-radius:14px;padding:14px 16px;display:flex;flex-wrap:wrap;gap:8px 16px;justify-content:space-between}
.ss-mast h1{font-size:18px;color:#f1f5f9;margin:0}
.ss-sub{font-size:11px;color:#64748b;margin-top:3px}
.ss-stamp{font:700 11px ui-monospace,Menlo,Consolas,monospace;color:#a78bfa;border:1px solid rgba(139,92,246,.4);background:rgba(139,92,246,.08);border-radius:8px;padding:3px 10px;align-self:flex-start;letter-spacing:.06em}
.ss-ao{display:flex;flex-wrap:wrap;gap:2px 10px;font-size:11px;color:#94a3b8;margin-top:6px}
.ss-toc{display:flex;flex-wrap:wrap;gap:6px}
.ss-toc a{font-size:11px;color:#7dd3fc;border:1px solid #273449;border-radius:999px;padding:2px 9px;text-decoration:none}
.ss-sec{border:1px solid #1e293b;border-radius:12px;background:rgba(15,23,42,.45)}
.ss-sec>summary{cursor:pointer;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;padding:9px 13px;list-style:none}
.ss-sec>summary::-webkit-details-marker{display:none}
.ss-sec>summary::before{content:"▸";color:#64748b;font-size:11px}
.ss-sec[open]>summary::before{content:"▾"}
.ss-sum{font-size:13px;font-weight:700;color:#f1f5f9}
.ss-meta{margin-left:auto;font:10.5px ui-monospace,Menlo,Consolas,monospace;color:#64748b}
.ss-body{border-top:1px solid #1e293b;padding:10px 13px;display:flex;flex-direction:column;gap:8px;font-size:12.5px;color:#cbd5e1;line-height:1.5}
.ss-h{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#64748b;margin-top:4px}
.ss-ul{margin:0;padding-left:18px}
.ss-ul li{margin:2px 0}
.ss-na{color:#fca5a5;font-weight:600;margin:0}
.ss-note{color:#64748b;font-size:11px;margin:0}
.ss-dot{display:inline-block;width:9px;height:9px;border-radius:99px;margin-right:5px;vertical-align:0}
.ss-r{background:#ef4444}.ss-a{background:#f59e0b}.ss-g{background:#34d399}.ss-u{background:#475569}.ss-o{background:#f97316}.ss-s{background:#38bdf8}
.ss-pill{display:inline-block;font:700 9.5px ui-monospace,Menlo,Consolas,monospace;padding:1px 6px;border-radius:4px;color:#0b1220;margin-right:4px}
.ss-t{width:100%;border-collapse:collapse;font-size:12px}
.ss-t th{text-align:left;font-size:9.5px;letter-spacing:.1em;text-transform:uppercase;color:#64748b;padding:4px 6px;border-bottom:1px solid #1e293b}
.ss-t td{padding:4px 6px;border-bottom:1px solid #111827;vertical-align:top}
.ss-scroll{overflow-x:auto}
.ss-card{border:1px solid #1e293b;border-radius:10px;padding:8px 10px}
.ss-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px}
.ss-mono{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11px;color:#94a3b8;white-space:pre-wrap;word-break:break-word}
.ss-band{display:grid;grid-template-columns:repeat(24,minmax(0,1fr));gap:1px;align-items:end}
.ss-bcol{display:flex;flex-direction:column-reverse;gap:1px;height:100%}
.ss-bcol i{display:block;flex:1;border-radius:1px}
.ss-axis{display:flex;justify-content:space-between;font:9px ui-monospace,Menlo,monospace;color:#475569}
.ss-two{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:12px}
@media (max-width:760px){.ss-two{grid-template-columns:1fr}}
.ss-sitrep{border:1px solid #1e293b;border-radius:10px}
.ss-sitrep>summary{cursor:pointer;padding:8px 12px;font-weight:700;color:#e2e8f0;font-size:12.5px}
.ss-sitrep .wrap{max-width:none;padding:6px 10px 12px}
.ss-foot{font-size:10.5px;color:#475569;line-height:1.5}
@media print{.ss-sec,.ss-mast,.ss-card{border-color:#bbb;background:#fff}.ss-body,.ss-sum{color:#111}.ss-toc{display:none}}
`;

function airfieldsSection(i: SnapshotInput): string {
  const parts: string[] = [];
  if (!i.fields) parts.push(unavailable("Airfield status"));
  else if (!i.fields.length) parts.push(`<p class="ss-note">No airfield tracked.</p>`);
  else {
    const rows = i.fields.map((f) => {
      const l = f.leds;
      const cell = (x: SnapLed | undefined) => `<td>${x ? dot(x) : dot("u")}</td>`;
      return `<tr><td><b>${esc(f.icao)}</b>${f.role ? ` <span class="ss-note">${esc(f.role)}</span>` : ""}${f.star ? " ★" : ""}<div class="ss-note">${esc(f.label)}${f.country ? ` · ${esc(f.country)}` : ""}</div></td>${cell(l?.wx)}${cell(l?.ops)}${cell(l?.threat)}${cell(l?.infra)}${cell(l?.spectrum)}<td>${esc(l ? f.driver : f.driver || "no SITREP slot — UNKNOWN")}</td></tr>`;
    }).join("");
    parts.push(`<div class="ss-scroll"><table class="ss-t"><tr><th>Field</th><th>Wx</th><th>Ops</th><th>Threat</th><th>Infra</th><th>Spec</th><th>Driver</th></tr>${rows}</table></div>`);
  }
  if (i.sitreps.length) {
    parts.push(`<div class="ss-h">Full SITREP per base — open one</div>`);
    for (const s of i.sitreps) {
      const readNote = s.read === "ai" ? "" : s.read === "deterministic" ? " · Commander's Read: deterministic (no recent AI read)" : " · no Commander's Read";
      parts.push(`<details class="ss-sitrep"><summary>${esc(s.icao)} — ${esc(s.label)}<span class="ss-note">${esc(readNote)}</span></summary>${s.html}</details>`);
    }
  }
  if (i.sitrepsUnavailable.length) parts.push(`<p class="ss-na">SITREP not assembled this pass: ${esc(i.sitrepsUnavailable.join(", "))} — UNKNOWN, not clear.</p>`);
  return parts.join("");
}

function osintSection(i: SnapshotInput): string {
  const p: string[] = [];
  p.push(`<div class="ss-h">Combatant commands</div>`);
  if (!i.commands) p.push(unavailable("The command board"));
  else p.push(`<div class="ss-scroll"><table class="ss-t"><tr><th>Command</th><th>I&amp;W</th><th>Posture</th><th>Demand 7 d</th><th>Events</th><th>Why</th></tr>${i.commands.map((c) =>
    `<tr><td>${dot(c.tone)}<b>${esc(c.label)}</b></td><td>${esc(c.iw ?? "no board")}</td><td>${esc(c.posture)}</td><td>${esc(c.demand ?? "—")}</td><td>${c.events}</td><td>${esc(c.why)}</td></tr>`).join("")}</table></div>`);
  p.push(`<div class="ss-h">I&amp;W boards</div>`);
  if (!i.boards) p.push(unavailable("The I&W boards"));
  else if (!i.boards.length) p.push(`<p class="ss-note">No board declared.</p>`);
  else p.push(i.boards.map((b) => `<div class="ss-card"><span class="ss-pill ss-${lvlCls(b.level)}">${esc(b.level.toUpperCase())}</span><b>${esc(b.label)}</b> <span class="ss-note">anomaly ${b.anomaly >= 0 ? "+" : ""}${b.anomaly.toFixed(2)} · ${esc(b.trajectory)}${b.learning ? " · learning (held at watch)" : ""}</span>${b.drivers.length ? ul(b.drivers) : ""}</div>`).join(""));
  if (i.functional?.length) {
    p.push(`<div class="ss-h">Functional commands</div>`);
    p.push(i.functional.map((f) => `<div class="ss-card">${dot(f.tone)}<b>${esc(f.label)}</b> <span class="ss-note">${esc(f.why)}</span><div>${f.cells.map((c) => `<div>${dot(c.tone)}<b>${esc(c.label)}</b> — ${esc(c.text)}</div>`).join("")}</div></div>`).join(""));
  }
  p.push(`<div class="ss-h">Significant events</div>`);
  if (!i.events) p.push(unavailable("The events list"));
  else if (!i.events.length) p.push(`<p class="ss-note">None listed — absence of signal, not evidence of calm.</p>`);
  else p.push(`<div class="ss-scroll"><table class="ss-t"><tr><th></th><th>Event</th><th>Command</th><th>When</th></tr>${i.events.slice(0, 30).map((e) =>
    `<tr><td>${dot(e.severity === "red" ? "r" : e.severity === "amber" ? "a" : "u")}</td><td>${esc(e.title)} <span class="ss-note">${esc(e.kind)}</span></td><td>${esc(AOR(e.aor))}</td><td class="ss-mono">${esc(e.when ?? "undated")}</td></tr>`).join("")}</table></div>`);
  p.push(`<div class="ss-h">Chokepoints</div>`);
  if (!i.straits) p.push(unavailable("The chokepoint reads"));
  else p.push(i.straits.map((s) => `<div>${dot(s.tone)}<b>${esc(s.name)}</b> — ${esc(s.line)}</div>`).join("") || `<p class="ss-note">No chokepoint read.</p>`);
  p.push(`<div class="ss-h">Posture moves, lift chatter, your themes</div>`);
  if (!i.movement) p.push(unavailable("Posture moves"));
  else {
    const m = i.movement;
    p.push(m.moves.length ? ul(m.moves) : `<p class="ss-note">No force movement read in the reporting.</p>`);
    if (m.chatter.length) p.push(`<div class="ss-note">U.S. lift chatter — your sources, reported not observed:</div>${ul(m.chatter)}`);
    if (m.themes.length) p.push(`<div class="ss-note">Your themes — your sources:</div>${ul(m.themes)}`);
  }
  return p.join("");
}

function weatherSection(i: SnapshotInput): string {
  const p: string[] = [];
  if (!i.weather) p.push(unavailable("Airfield weather"));
  else if (!i.weather.length) p.push(`<p class="ss-note">No airfield tracked.</p>`);
  else for (const w of i.weather) {
    const s = w.summary;
    const tone = s.tone === "g" ? "g" : s.tone;
    p.push(`<div class="ss-card"><div>${dot(tone)}<b>${esc(w.label)}</b> — <b>${esc(s.lead)}</b> — ${esc(s.detail)}</div>`
      + `<div class="ss-note">${s.fields} field${s.fields === 1 ? "" : "s"} · ${s.tafs} TAF${s.tafs === 1 ? "" : "s"} · fields by flight category, next 24 h</div>${band(s)}`
      + (s.issues.length ? ul(s.issues.map((x) => `${x.tone === "r" ? "■ " : ""}${x.label} — ${x.fields.join(" ")}${x.when ? ` · ${x.when}` : ""} (${x.sources.join(", ")})`)) : `<p class="ss-note">No major issue in the METARs, TAFs or the model's 30-h hazards.</p>`)
      + (s.unread.length ? `<p class="ss-note">Also followed: ${esc(s.unread.join(" · "))} — no airfield tracked there, not read here.</p>` : "")
      + `<details><summary class="ss-note">METAR / TAF as issued</summary>${w.fields.map((f) => `<div class="ss-mono"><b>${esc(f.icao)}</b> ${esc(f.cat)}\n${esc(f.metar ?? "no METAR")}\n${esc(f.taf ?? "no TAF")}</div>`).join("")}</details></div>`);
  }
  p.push(`<div class="ss-h">Threats &amp; disasters</div>`);
  p.push(i.threats ? (i.threats.length ? ul(i.threats) : `<p class="ss-note">None at your places and fields.</p>`) : unavailable("Weather threats"));
  p.push(`<div class="ss-h">Space weather</div>`);
  p.push(i.spaceWx ? `<p style="margin:0">${esc(i.spaceWx)}</p>` : unavailable("Space weather"));
  return p.join("");
}

export function renderSnapshotHtml(i: SnapshotInput): string {
  const stamp = stampOf(i.atISO);
  const c = snapshotCounts(i);
  const sec: string[] = [];
  const toc: string[] = [];
  const add = (key: SnapshotSectionKey, id: string, title: string, meta: string, body: string, open = true) => {
    if (!has(i, key)) return;
    toc.push(`<a href="#${id}">${esc(title)}</a>`);
    sec.push(section(id, title, meta, body, open));
  };

  // 1 · Bottom line
  {
    const b: string[] = [];
    if (i.brief) {
      b.push(`<p style="margin:0;font-weight:600;color:#f1f5f9">${esc(i.brief.headline)}</p>`);
      if (i.brief.keyDevelopments.length) b.push(`<div class="ss-h">Key developments</div>${ul(i.brief.keyDevelopments)}`);
      if (i.brief.focus.length) b.push(`<div class="ss-h">Suggested focus</div>${ul(i.brief.focus)}`);
      b.push(`<p class="ss-note">From the morning brief${i.brief.generatedAt ? ` generated ${esc(stampOf(i.brief.generatedAt))}` : ""} (its schedule and email parts are left out).</p>`);
    } else b.push(`<p class="ss-note">No morning brief generated today — the counts below still stand.</p>`);
    const pc = i.posture;
    b.push(`<p style="margin:0">${c.red} red · ${c.unknown} UNKNOWN · ${esc(changesWord(c))} · ${c.alertsBlind ? "alerts UNAVAILABLE" : `${c.alerts} active alert${c.alerts === 1 ? "" : "s"}`}${pc ? ` · posture ${pc.red} red / ${pc.amber} amber / ${pc.green} green / ${pc.unknown} UNKNOWN` : ""}</p>`);
    if (c.postureBlind) b.push(unavailable("Force posture") + `<p class="ss-note">The red / UNKNOWN counts above cover airfields only — they are not a clear posture.</p>`);
    if (i.alerts?.length) b.push(`<div class="ss-h">Active alerts</div>${i.alerts.map((a) => `<div>${dot(sevLed(a.severity))}<b>${esc(a.title)}</b> <span class="ss-note">${esc(a.sub)}</span></div>`).join("")}`);
    else if (i.alerts === null) b.push(unavailable("Alerts"));
    add("bottom", "bottom", "Bottom line", c.postureBlind ? "posture UNAVAILABLE" : `${c.red} red · ${c.unknown} UNKNOWN`, b.join(""));
  }
  // 2 · What changed
  {
    const ch = i.changes;
    const body = !ch ? unavailable("What changed")
      : (ch.worse.length + ch.better.length + ch.fresh.length === 0)
        ? `<p class="ss-note">${esc(ch.line ?? "Nothing moved since the last look.")}</p>`
        : `${ch.line ? `<p class="ss-note">${esc(ch.line)}</p>` : ""}${ch.worse.length ? `<div class="ss-h">Worse</div>${ul(ch.worse)}` : ""}${ch.better.length ? `<div class="ss-h">Better</div>${ul(ch.better)}` : ""}${ch.fresh.length ? `<div class="ss-h">New</div>${ul(ch.fresh)}` : ""}`;
    add("changes", "changes", "What changed", changesWord(c), body);
  }
  // 3 · Where to look first
  add("primer", "primer", "Where to look first", i.primer ? `${i.primer.items.length} item${i.primer.items.length === 1 ? "" : "s"}` : "UNAVAILABLE",
    !i.primer ? unavailable("The primer")
      : `${i.primer.items.map((p) => `<div>${dot(p.tone === "red" ? "r" : p.tone === "amber" ? "a" : "u")}<b>${esc(p.subject)}</b> — ${esc(p.text)} <span class="ss-note">${esc(p.note)}</span></div>`).join("") || `<p class="ss-note">Nothing needs you first.</p>`}<p class="ss-note">${esc(i.primer.footer)}</p>`);
  // 4 · News
  {
    const t = i.threads;
    const body: string[] = [];
    if (!t) body.push(unavailable("Today's threads"));
    else {
      if (t.throughLine) body.push(`<p style="margin:0;font-weight:600;color:#f1f5f9">${esc(t.throughLine)}</p>`);
      body.push(t.threads.map((x) => `<div class="ss-card"><b>${esc(x.label)}</b> <span class="ss-note">${esc(x.trend)}</span><div style="color:#e2e8f0">${esc(x.headline)}</div><div>${esc(x.summary)}</div>${x.amc ? `<div><b>AMC:</b> ${esc(x.amc)}</div>` : ""}${x.sources.length ? `<div class="ss-note">Sources: ${esc(x.sources.slice(0, 8).join(", "))}</div>` : ""}</div>`).join(""));
      body.push(`<p class="ss-note">Threads read of ${esc(t.date)}.</p>`);
    }
    if (i.brief?.topStories.length) body.push(`<div class="ss-h">Top stories (from the morning brief)</div>${ul(i.brief.topStories)}`);
    add("news", "news", "News", t ? `${t.threads.length} thread${t.threads.length === 1 ? "" : "s"}` : "UNAVAILABLE", body.join(""));
  }
  // 5 · Newsletters
  add("newsletters", "newsletters", "Newsletter summaries", i.newsletters ? `${i.newsletters.length}` : "UNAVAILABLE",
    !i.newsletters ? unavailable("Newsletter summaries")
      : i.newsletters.length ? i.newsletters.map((n) => `<div class="ss-card"><b>${esc(n.source)}</b> <span class="ss-note">${esc(n.subject)}${n.date ? ` · ${esc(n.date)}` : ""}</span>${ul(n.bullets)}</div>`).join("")
      : `<p class="ss-note">No newsletter summarised in the last day.</p>`, false);
  // 6 · Calendar
  add("calendar", "calendar", "Work calendar", i.calendar ? `${i.calendar.length} event${i.calendar.length === 1 ? "" : "s"}` : "UNAVAILABLE",
    !i.calendar ? unavailable("The calendar")
      : i.calendar.length ? `<table class="ss-t"><tr><th>Day</th><th>Time</th><th>Event</th></tr>${i.calendar.map((e) => `<tr><td>${esc(e.day)}</td><td class="ss-mono">${esc(e.time)}</td><td>${esc(e.title)}${e.location ? ` <span class="ss-note">${esc(e.location)}</span>` : ""}</td></tr>`).join("")}</table>`
      : `<p class="ss-note">Nothing on the calendar today or tomorrow.</p>`);
  // 7 · OSINT
  add("osint", "osint", "OSINT — commands, I&W, events", i.commands ? `${i.commands.length} commands` : "UNAVAILABLE", osintSection(i));
  // 8 · Map
  add("map", "map", "Map", "static picture", i.map ? `${i.map}<p class="ss-note">Countries tinted by posture (unwatched = plain land, not green) · squares = your airfields · dots = events. A picture of ${esc(stamp)}.</p>` : unavailable("The map"));
  // 9 · Airfields & SITREPs
  add("airfields", "airfields", "Airfields & SITREPs", i.fields ? `${i.fields.length} field${i.fields.length === 1 ? "" : "s"} · ${i.sitreps.length} SITREP${i.sitreps.length === 1 ? "" : "s"}` : "UNAVAILABLE", airfieldsSection(i));
  // 10 · Operational
  {
    const b: string[] = [];
    b.push(`<div class="ss-h">Lines — next 4 days</div>`);
    b.push(!i.lines ? unavailable("Lines") : i.lines.length ? ul(i.lines) : `<p class="ss-note">No line declared.</p>`);
    b.push(`<div class="ss-h">Demand — 7 days</div>`);
    if (!i.demand) b.push(unavailable("The demand horizon"));
    else b.push(`<table class="ss-t"><tr><th>Command</th><th>Outlook</th><th>Confidence</th><th>Why</th></tr>${i.demand.map((d) => `<tr><td>${esc(AOR(d.aor))}</td><td><b>${esc(d.direction.toUpperCase())}</b></td><td>${esc(d.confidence)}</td><td>${esc(d.line)}</td></tr>`).join("")}</table>${i.demandSkill ? `<p class="ss-note">${esc(i.demandSkill)}</p>` : ""}`);
    b.push(`<div class="ss-h">Crews</div>`);
    b.push(!i.crew ? unavailable("Crew counts") : !i.crew.declared ? `<p class="ss-note">No crew counts declared — do not assume crews are available.</p>`
      : `<p style="margin:0">${esc(i.crew.headline)}${i.crew.stale ? " <span class=\"ss-note\">(stale — confirm)</span>" : ""}</p>${i.crew.mismatches.length ? ul(i.crew.mismatches.map((m) => `⚠ ${m}`)) : ""}`);
    add("operational", "operational", "Lines, demand & crews", i.lines ? `${i.lines.length} line${i.lines.length === 1 ? "" : "s"}` : "", b.join(""));
  }
  // 11 · Weather
  add("weather", "weather", "Weather by command", i.weather ? `${i.weather.length} command${i.weather.length === 1 ? "" : "s"}` : "UNAVAILABLE", weatherSection(i));
  // 12 · Economy
  {
    const e = i.economy;
    const body = !e ? unavailable("The economic warfare read")
      : `${e.read ? `<p style="margin:0">${esc(e.read)}</p>${e.fallback ? `<p class="ss-note">The model read was not available — this is the board rendered as prose.</p>` : ""}` : `<p class="ss-note">No economic read generated today.</p>`}`
        + (e.calls.length ? `<div class="ss-h">Calls by actor</div>${e.calls.map((x) => `<div><span class="ss-pill ss-${lvlCls(x.level)}">${esc(x.level.toUpperCase())}</span><b>${esc(x.actor)}</b> — ${esc(x.call)}</div>`).join("")}` : "")
        + (e.actors.length ? `<div class="ss-h">Actor board</div>${e.actors.map((a) => `<div><span class="ss-pill ss-${lvlCls(a.level)}">${esc(a.level.toUpperCase())}</span><b>${esc(a.label)}</b> <span class="ss-note">${esc(a.why)}</span></div>`).join("")}` : "")
        + (e.energy.length ? `<p class="ss-note">${esc(e.energy.join(" · "))}</p>` : "");
    add("economy", "economy", "Economy — warfare read", e ? `${e.actors.length} actors` : "UNAVAILABLE", body, false);
  }
  // 13 · Reference
  {
    const r = i.reference;
    const body = !r ? unavailable("Reference tables")
      : r.lunar.map((l) => `<div class="ss-h">Light data — ${esc(l.place)} (Zulu)</div><div class="ss-scroll"><table class="ss-t"><tr><th>Night of</th><th>Illum</th><th>EENT</th><th>BMNT</th><th>Dark</th><th>Moon-free</th></tr>${l.rows.map((x) => `<tr><td>${esc(x.date)}</td><td>${x.illum}%</td><td class="ss-mono">${esc(x.eent)}</td><td class="ss-mono">${esc(x.bmnt)}</td><td>${esc(x.dark)}</td><td>${esc(x.moonFree)}</td></tr>`).join("")}</table></div>`).join("")
        + `<div class="ss-h">Julian dates</div><table class="ss-t"><tr><th>Date</th><th>Day</th><th>JD</th><th>YYDDD</th></tr>${r.days.map((d) => `<tr><td>${esc(d.date)}</td><td>${esc(d.weekday)}</td><td class="ss-mono">${esc(d.jd)}</td><td class="ss-mono">${esc(d.yyddd)}</td></tr>`).join("")}</table><p class="ss-note">Light data is computed (planning-grade, a minute or two), not an almanac; cloud is not included.</p>`;
    add("reference", "reference", "Light data & date tables", "planning-grade", body, false);
  }
  // 14 · Sources
  add("sources", "sources", "Sources", `${c.down} down`, `${i.sources.map((s) => `<div>${dot(s.ok ? "g" : "u")}<b>${esc(s.name)}</b> — ${s.ok ? "answered" : `<span style="color:#fca5a5">did not answer — UNKNOWN, not clear</span>`}${s.note ? ` <span class="ss-note">${esc(s.note)}</span>` : ""}</div>`).join("")}`, false);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DEAD daily snapshot — ${esc(stamp)}</title>
<style>
${SITREP_CSS}
${CSS}
</style>
</head>
<body style="padding:0">
<div class="ss-wrap">
<div class="ss-mast"><div><h1>DEAD daily snapshot</h1><div class="ss-sub">Prepared for ${esc(i.preparedBy)} · JD ${jdOf(i.atISO)} · open sources, unofficial</div>${i.ao.length ? `<div class="ss-ao">${i.ao.map((a) => `<span>▸ ${esc(a)}</span>`).join("")}</div>` : ""}</div><div class="ss-stamp">SNAPSHOT AS OF ${esc(stamp)} — NOT LIVE</div></div>
<nav class="ss-toc">${toc.join("")}</nav>
${sec.join("\n")}
<p class="ss-foot">This file is static and self-contained — no scripts, no network access; it opens offline. Every section is a picture of ${esc(stamp)}; a source that did not answer reads UNKNOWN, never clear. Compiled from open sources by DEAD Dashboard. Advisory planning data, not flight guidance.</p>
</div>
</body>
</html>`;
}

// ── The email body ──────────────────────────────────────────────────────
// Outlook draws HTML mail with Word's engine: tables and inline styles only,
// no grid, no flex, no <details>. The body carries the bottom line, what
// changed and your airfields; everything else is in the attachment.

const MAIL_LED: Record<SnapLed, { bg: string; fg: string; t: string }> = {
  r: { bg: "#fee2e2", fg: "#991b1b", t: "R" }, a: { bg: "#fef3c7", fg: "#92400e", t: "A" },
  g: { bg: "#dcfce7", fg: "#166534", t: "G" }, u: { bg: "#e5e7eb", fg: "#374151", t: "U" },
};
const mailLed = (l: SnapLed) => `<span style="background:${MAIL_LED[l].bg};color:${MAIL_LED[l].fg};font:bold 10px Consolas,monospace;padding:1px 5px">${MAIL_LED[l].t}</span>`;
const H4 = (t: string) => `<p style="margin:14px 0 4px;font:bold 11px Segoe UI,Arial,sans-serif;letter-spacing:1px;text-transform:uppercase;color:#374151;border-bottom:1px solid #e5e7eb">${esc(t)}</p>`;
const mailUl = (xs: string[]) => `<ul style="margin:2px 0;padding-left:18px">${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;

export function snapshotEmailHtml(i: SnapshotInput, filename: string): string {
  const stamp = stampOf(i.atISO);
  const out: string[] = [];
  out.push(`<p style="margin:0"><span style="font:bold 11px Consolas,monospace;color:#991b1b;border:1px solid #fca5a5;background:#fef2f2;padding:2px 8px">SNAPSHOT AS OF ${esc(stamp)} — NOT LIVE</span></p>`);
  out.push(H4("Bottom line"));
  if (i.brief) out.push(`<p style="margin:0"><b>${esc(i.brief.headline)}</b></p>${i.brief.focus.length ? mailUl(i.brief.focus.slice(0, 4)) : ""}`);
  if (i.primer?.items.length) out.push(mailUl(i.primer.items.slice(0, 5).map((p) => `${p.subject} — ${p.text}`)));
  if (!i.primer) out.push(`<p style="margin:0;color:#991b1b">Where to look first — UNAVAILABLE this pass (not clear).</p>`);
  else if (!i.brief && !i.primer.items.length) out.push(`<p style="margin:0;color:#6b7280">No brief, and nothing on the primer this pass.</p>`);
  if (i.changes) {
    out.push(H4("What changed"));
    const all = [...i.changes.worse.map((x) => `▲ ${x}`), ...i.changes.better.map((x) => `▼ ${x}`), ...i.changes.fresh.map((x) => `new · ${x}`)];
    out.push(all.length ? mailUl(all.slice(0, 10)) : `<p style="margin:0;color:#6b7280">${esc(i.changes.line ?? "Nothing moved.")}</p>`);
  }
  if (i.fields?.length) {
    out.push(H4("Your airfields"));
    out.push(`<table cellpadding="3" cellspacing="0" style="border-collapse:collapse;font:12px Segoe UI,Arial,sans-serif;width:100%"><tr style="color:#6b7280;font-size:10px;text-transform:uppercase"><td>Field</td><td>Wx</td><td>Ops</td><td>Threat</td><td>Infra</td><td>Spec</td><td>Driver</td></tr>${i.fields.slice(0, 14).map((f) => {
      const l = f.leds;
      return `<tr style="border-top:1px solid #f1f5f9"><td><b>${esc(f.icao)}</b>${f.role ? ` ${esc(f.role)}` : ""}${f.star ? " ★" : ""}</td><td>${mailLed(l?.wx ?? "u")}</td><td>${mailLed(l?.ops ?? "u")}</td><td>${mailLed(l?.threat ?? "u")}</td><td>${mailLed(l?.infra ?? "u")}</td><td>${mailLed(l?.spectrum ?? "u")}</td><td>${esc(f.driver || (l ? "" : "no SITREP slot"))}</td></tr>`;
    }).join("")}</table>`);
  }
  if (i.weather?.length) {
    out.push(H4("Weather by command (next 24 h)"));
    out.push(mailUl(i.weather.map((w) => `${w.label} — ${w.summary.lead}: ${w.summary.detail}${w.summary.issues.length ? ` · ${w.summary.issues.slice(0, 2).map((x) => x.label).join(" · ")}` : ""}`)));
  }
  if (i.lines?.length) { out.push(H4("Lines (next 4 days)")); out.push(mailUl(i.lines.slice(0, 6))); }
  const down = i.sources.filter((s) => !s.ok);
  if (down.length) { out.push(H4("Not read this pass")); out.push(`<p style="margin:0">${esc(down.map((s) => s.name).join(" · "))} — <i>UNKNOWN, not clear.</i></p>`); }
  out.push(`<p style="margin:14px 0 0;padding-top:8px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:11px">Open the attachment <b>${esc(filename)}</b> for news, OSINT, every SITREP, weather, the map and reference tables — it works offline. Unofficial · open sources · generated by your dashboard.</p>`);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:12px;background:#ffffff;color:#111827;font:13px/1.45 Segoe UI,Calibri,Arial,sans-serif">${out.join("")}</body></html>`;
}

export function snapshotEmailText(i: SnapshotInput, filename: string): string {
  const stamp = stampOf(i.atISO);
  const L: string[] = [`SNAPSHOT AS OF ${stamp} — NOT LIVE`, ""];
  L.push("BOTTOM LINE");
  if (i.brief) { L.push(i.brief.headline); for (const f of i.brief.focus.slice(0, 4)) L.push(`- ${f}`); }
  for (const p of i.primer?.items.slice(0, 5) ?? []) L.push(`- ${p.subject} — ${p.text}`);
  if (!i.primer) L.push("Where to look first — UNAVAILABLE this pass (not clear).");
  if (i.changes) {
    L.push("", "WHAT CHANGED");
    const all = [...i.changes.worse.map((x) => `worse: ${x}`), ...i.changes.better.map((x) => `better: ${x}`), ...i.changes.fresh.map((x) => `new: ${x}`)];
    if (all.length) for (const x of all.slice(0, 10)) L.push(`- ${x}`); else L.push(i.changes.line ?? "Nothing moved.");
  }
  if (i.fields?.length) {
    L.push("", "YOUR AIRFIELDS (wx ops threat infra spectrum)");
    for (const f of i.fields.slice(0, 14)) {
      const l = f.leds;
      const leds = l ? [l.wx, l.ops, l.threat, l.infra, l.spectrum].map((x) => x.toUpperCase()).join(" ") : "U U U U U";
      L.push(`- ${f.icao}${f.role ? ` ${f.role}` : ""}: ${leds} — ${f.driver || (l ? "" : "no SITREP slot")}`);
    }
  }
  if (i.weather?.length) { L.push("", "WEATHER BY COMMAND (24 h)"); for (const w of i.weather) L.push(`- ${w.label} — ${w.summary.lead}: ${w.summary.detail}`); }
  if (i.lines?.length) { L.push("", "LINES"); for (const x of i.lines.slice(0, 6)) L.push(`- ${x}`); }
  const down = i.sources.filter((s) => !s.ok);
  if (down.length) L.push("", `NOT READ THIS PASS: ${down.map((s) => s.name).join(", ")} — UNKNOWN, not clear.`);
  L.push("", `Open the attachment ${filename} for the full snapshot — it works offline.`);
  return L.join("\n");
}

/** The confirmation email for a new work address. PURE. */
export function confirmEmail(code: string, sender: string): { subject: string; html: string; text: string } {
  const text = `DEAD dashboard — confirm this address\n\nYour confirmation code is ${code}\n\nType it into the Daily snapshot panel in the dashboard (Preferences → Connections). It expires in 30 minutes.\n\nIf you did not ask for this, ignore this email — nothing will be sent here unless the code is entered. Requested by ${sender}.`;
  const html = `<!DOCTYPE html><html><body style="font:14px Segoe UI,Arial,sans-serif;color:#111827"><p>DEAD dashboard — confirm this address for the daily snapshot.</p><p style="font:bold 22px Consolas,monospace;letter-spacing:4px">${esc(code)}</p><p>Type it into the <b>Daily snapshot</b> panel in the dashboard (Preferences → Connections). It expires in 30 minutes.</p><p style="color:#6b7280;font-size:12px">If you did not ask for this, ignore this email — nothing will be sent here unless the code is entered. Requested by ${esc(sender)}.</p></body></html>`;
  return { subject: `DEAD dashboard — confirmation code ${code}`, html, text };
}
