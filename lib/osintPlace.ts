// The OSINT page's ONE selection — the place (OSINT reorganization, option A,
// phase 1). PURE, client-safe, unit-tested in tests/osintPlace.test.ts.
//
// The page reads big to small: world → combatant command → country →
// airfield or area. Before this, three things each held a piece of "where am
// I": the command row that was drilled open, the room drawer, and the map's
// own command chips — so the map could show EUCOM while the table had
// CENTCOM open. A Place is the whole address, and everything (the rows, the
// room, the map, the URL) reads it.
//
//   { aor: null }                                   the world
//   { aor: "CENTCOM" }                              a command
//   { aor: "CENTCOM", country: "Jordan" }           a country
//   { aor: "CENTCOM", country: "Jordan", leaf: field OJAQ }   an airfield
//   { aor: "CENTCOM", leaf: board mp-iran }         an area: an I&W board
//   { aor: "CENTCOM", leaf: strait hormuz }         an area: a strait
//
// The URL form is `?at=CENTCOM/Jordan/OJAQ` (`?at=CENTCOM/board:mp-iran`,
// `?at=CENTCOM/strait:hormuz`). Reading is forgiving — any case, the US
// prefix, a bare ICAO after a country — and the old `?room=country:Germany`
// still opens the same place. A place read from a URL is PARTIAL until the
// board resolves it (`resolvePlace`): a field's command and country come
// from the board, never from a guess.

import type { Aor } from "./aor";
import type { CommandBoard, FieldRow } from "./commandBoard";
import type { PrimerDoor } from "./primer";
import type { FunctionalCommand } from "./functionalCommands";
import { aorFromCoords } from "./aor";
import { CHOKEPOINTS } from "./chokepoints";
import { sameCountry } from "./countryNames";
import { fieldWorst, findCountry, findField, parseRoomParam, type RoomRef } from "./room";

export type PlaceLeafKind = "field" | "board" | "strait" | "domain";

export interface PlaceLeaf {
  kind: PlaceLeafKind;
  /** ICAO (upper case) · I&W problem id · chokepoint id · functional command (TRANSCOM…). */
  id: string;
}

export interface Place {
  aor: Aor | null;
  country: string | null;
  leaf: PlaceLeaf | null;
}

export const WORLD: Place = { aor: null, country: null, leaf: null };

const COMMANDS: Aor[] = ["NORTHCOM", "SOUTHCOM", "EUCOM", "CENTCOM", "AFRICOM", "INDOPACOM"];
const LEAF_KINDS: PlaceLeafKind[] = ["field", "board", "strait", "domain"];
const DOMAINS: FunctionalCommand[] = ["TRANSCOM", "SPACECOM", "CYBERCOM"];

/** "transcom", "USTRANSCOM" → TRANSCOM; anything else → null. A domain is a
 *  WHAT, not a where — it sits beside the commands, never under one. */
export function asDomain(raw: string | null | undefined): FunctionalCommand | null {
  const s = (raw ?? "").trim().toUpperCase().replace(/^US/, "");
  return (DOMAINS as string[]).includes(s) ? (s as FunctionalCommand) : null;
}

/** A domain as a place: no command, no country. */
export function domainPlace(d: FunctionalCommand): Place {
  return { aor: null, country: null, leaf: { kind: "domain", id: d } };
}

/**
 * The command a strait belongs to — DECLARED by the country that holds it
 * (the UCP rule), not by its coordinates: Bab-el-Mandeb sits between Yemen
 * (CENTCOM) and Djibouti (AFRICOM) and the coordinate rule would split the
 * difference. An id not in the list falls back to the coordinates.
 */
const STRAIT_AOR: Record<string, Aor> = {
  hormuz: "CENTCOM", babelmandeb: "CENTCOM", suez: "CENTCOM", bosphorus: "EUCOM",
  malacca: "INDOPACOM", taiwan: "INDOPACOM", panama: "SOUTHCOM", "russia-ovf": "EUCOM",
};
export function straitAor(id: string): Aor | null {
  if (STRAIT_AOR[id]) return STRAIT_AOR[id];
  const c = CHOKEPOINTS.find((x) => x.id === id);
  return c ? aorFromCoords(c.lat, c.lon) : null;
}
/** The straits (and the overflight pseudo-chokepoint) in a command, in catalogue order. */
export function straitsIn(aor: Aor): { id: string; name: string }[] {
  return CHOKEPOINTS.filter((c) => straitAor(c.id) === aor).map((c) => ({ id: c.id, name: c.name }));
}
export function straitName(id: string): string | undefined {
  return CHOKEPOINTS.find((c) => c.id === id)?.name;
}
const ICAO_RX = /^[A-Za-z0-9]{4}$/;
const lc = (s: string) => s.trim().toLowerCase();
const clip = (s: string) => s.trim().slice(0, 120);

/** "centcom", "USCENTCOM", "CentCom" → CENTCOM; anything else → null. */
export function asCommand(raw: string | null | undefined): Aor | null {
  const s = (raw ?? "").trim().toUpperCase().replace(/^US/, "");
  return (COMMANDS as string[]).includes(s) ? (s as Aor) : null;
}

function leafOf(kind: PlaceLeafKind, id: string): PlaceLeaf | null {
  const v = clip(id);
  if (!v) return null;
  if (kind === "domain") { const d = asDomain(v); return d ? { kind, id: d } : null; }
  return { kind, id: kind === "field" ? v.toUpperCase() : v };
}

/** "field:OJAQ" · "board:mp-iran" · "strait:hormuz" → a leaf, else null. */
function typedLeaf(seg: string): PlaceLeaf | null {
  const ix = seg.indexOf(":");
  if (ix <= 0) return null;
  const kind = seg.slice(0, ix).trim().toLowerCase() as PlaceLeafKind;
  if (!LEAF_KINDS.includes(kind)) return null;
  return leafOf(kind, seg.slice(ix + 1));
}

/**
 * `?at=` → a (possibly partial) place, or null when it names nothing.
 *
 *   CENTCOM                    a command
 *   CENTCOM/Jordan             a country
 *   CENTCOM/Jordan/OJAQ        an airfield (a bare 4-letter code after a country)
 *   CENTCOM/field:OJAQ         an airfield, country left to the board
 *   CENTCOM/board:mp-iran      an I&W board
 *   CENTCOM/strait:hormuz      a strait
 *   field:OJAQ                 an airfield, command and country left to the board
 *
 * Segments may be URI-encoded ("United%20States"). A first segment that is
 * not a command is read as a typed leaf; an unreadable segment ends the read
 * (what was read before it stands).
 */
export function parseAtParam(raw: string | null | undefined): Place | null {
  const segs = (raw ?? "").split("/").map((s) => { try { return decodeURIComponent(s).trim(); } catch { return s.trim(); } }).filter(Boolean);
  if (!segs.length) return null;
  const place: Place = { aor: null, country: null, leaf: null };
  let i = 0;
  const dom = asDomain(segs[0]);
  if (dom) return domainPlace(dom);
  const cmd = asCommand(segs[0]);
  if (cmd) { place.aor = cmd; i = 1; }
  for (; i < segs.length; i++) {
    const seg = segs[i];
    const typed = typedLeaf(seg);
    if (typed) { place.leaf = typed; break; }
    if (place.country && ICAO_RX.test(seg)) { place.leaf = leafOf("field", seg); break; }
    if (!place.country && !seg.includes(":")) { place.country = clip(seg); continue; }
    break;
  }
  return place.aor || place.country || place.leaf ? place : null;
}

/** A place → the `?at=` value; the world → "" (the param is removed). */
export function atParam(p: Place): string {
  if (p.leaf?.kind === "domain") return p.leaf.id;
  const segs: string[] = [];
  if (p.aor && p.aor !== "UNKNOWN") segs.push(p.aor);
  if (p.country) segs.push(p.country);
  if (p.leaf) segs.push(p.leaf.kind === "field" && p.country ? p.leaf.id : `${p.leaf.kind}:${p.leaf.id}`);
  return segs.map((s) => encodeURIComponent(s).replace(/%3A/gi, ":")).join("/");
}

/** The old `?room=country:Germany` link → a partial place. */
export function placeFromRoomParam(raw: string | null | undefined): Place | null {
  const ref = parseRoomParam(raw);
  return ref ? placeFromRoom(ref) : null;
}

/** A room ref → a partial place (no command yet; `resolvePlace` adds it). */
export function placeFromRoom(ref: RoomRef): Place {
  if (ref.kind === "country") return { aor: null, country: ref.id, leaf: null };
  return { aor: null, country: null, leaf: { kind: ref.kind, id: ref.kind === "field" ? ref.id.toUpperCase() : ref.id } };
}

/**
 * The room the drawer shows for a place: the leaf when it has a room (a
 * field, a board), else the country, else none. A strait has no room yet —
 * the place is still a strait and the drawer stays closed.
 */
export function placeRoom(p: Place): RoomRef | null {
  if (p.leaf?.kind === "field") return { kind: "field", id: p.leaf.id };
  if (p.leaf?.kind === "board") return { kind: "board", id: p.leaf.id };
  if (p.country) return { kind: "country", id: p.country };
  return null;
}

/** A primer door names its deepest level: field › board › country › the command. */
export function placeFromDoor(door: PrimerDoor): Place {
  const aor = door.aor && door.aor !== "UNKNOWN" ? door.aor : null;
  if (door.icao) return { aor, country: door.country ?? null, leaf: { kind: "field", id: door.icao.toUpperCase() } };
  if (door.problemId) return { aor, country: null, leaf: { kind: "board", id: door.problemId } };
  if (door.country) return { aor, country: door.country, leaf: null };
  return { aor, country: null, leaf: null };
}

/**
 * Fill in what a partial place leaves to the board, or null when the board
 * does not hold what it names:
 *   - a field takes its command and country from the board's own row (a field
 *     the board places nowhere — command UNKNOWN — keeps the command it was
 *     given, if any, and its country);
 *   - a board takes the command whose details list it;
 *   - a country takes its command and the board's spelling;
 *   - a strait keeps what it was given (the board does not list straits).
 * A command alone resolves to itself; a place naming a command the board has
 * no row for still resolves (a quiet command is a place).
 */
export function resolvePlace(board: CommandBoard, p: Place): Place | null {
  if (p.leaf?.kind === "field") {
    const f = findField(board, p.leaf.id);
    if (!f) return null;
    const aor = f.aor !== "UNKNOWN" ? f.aor : p.aor;
    return { aor, country: f.country || p.country || null, leaf: { kind: "field", id: f.icao } };
  }
  if (p.leaf?.kind === "board") {
    for (const d of Object.values(board.details)) {
      if (d.boards.some((b) => b.problemId === p.leaf!.id)) return { aor: d.aor, country: null, leaf: p.leaf };
    }
    return null;
  }
  if (p.leaf?.kind === "strait") {
    if (!straitName(p.leaf.id)) return null;
    const aor = p.aor ?? straitAor(p.leaf.id);
    return aor ? { aor, country: null, leaf: p.leaf } : null;
  }
  if (p.leaf?.kind === "domain") return asDomain(p.leaf.id) ? domainPlace(asDomain(p.leaf.id)!) : null;
  if (p.country) {
    const c = findCountry(board, p.country);
    if (!c) return null;
    return { aor: c.aor, country: c.country, leaf: null };
  }
  return p.aor ? { aor: p.aor, country: null, leaf: null } : { ...WORLD };
}

/** One level up: airfield → its country (or its command), area / country → command, command → world. */
export function upPlace(p: Place): Place {
  if (p.leaf) return p.leaf.kind === "field" && p.country ? { aor: p.aor, country: p.country, leaf: null } : { aor: p.aor, country: null, leaf: null };
  if (p.country) return { aor: p.aor, country: null, leaf: null };
  return { ...WORLD };
}

export type PlaceLevel = "world" | "command" | "country" | "airfield" | "area" | "domain";

export function placeLevel(p: Place): PlaceLevel {
  if (p.leaf) return p.leaf.kind === "field" ? "airfield" : p.leaf.kind === "domain" ? "domain" : "area";
  if (p.country) return "country";
  if (p.aor) return "command";
  return "world";
}

export function samePlace(a: Place, b: Place): boolean {
  return (a.aor ?? null) === (b.aor ?? null)
    && lc(a.country ?? "") === lc(b.country ?? "")
    && (a.leaf?.kind ?? "") === (b.leaf?.kind ?? "")
    && (a.leaf?.id ?? "") === (b.leaf?.id ?? "");
}

export interface Crumb {
  label: string;
  place: Place;
  level: PlaceLevel;
}

/**
 * The breadcrumb, world first. `labels` names what the place does not carry
 * (a command's display name, a board's label, a strait's name); a missing
 * label falls back to the id.
 */
export function placeCrumbs(p: Place, labels: { aor?: (a: Aor) => string; board?: (id: string) => string | undefined; strait?: (id: string) => string | undefined; domain?: (id: string) => string | undefined } = {}): Crumb[] {
  const out: Crumb[] = [{ label: "World", place: { ...WORLD }, level: "world" }];
  if (p.aor) out.push({ label: labels.aor ? labels.aor(p.aor) : p.aor, place: { aor: p.aor, country: null, leaf: null }, level: "command" });
  if (p.country) out.push({ label: p.country, place: { aor: p.aor, country: p.country, leaf: null }, level: "country" });
  if (p.leaf) {
    const label = p.leaf.kind === "board" ? labels.board?.(p.leaf.id) ?? p.leaf.id
      : p.leaf.kind === "strait" ? labels.strait?.(p.leaf.id) ?? straitName(p.leaf.id) ?? p.leaf.id
      : p.leaf.kind === "domain" ? labels.domain?.(p.leaf.id) ?? `US${p.leaf.id}`
      : p.leaf.id;
    out.push({ label, place: { ...p }, level: placeLevel(p) });
  }
  return out;
}

// ── The "Your airfields" shortcut strip ──
// Own-force and ★ fields only (the board's myFields). It must hold as more
// fields are added: worst first (red › amber › UNKNOWN › green), then hub ›
// ★ › spoke › the rest, then ICAO; the first `cap` are shown, the overflow is
// grouped by command (worst group first) behind "+N ▾".

const WORST_ORDER: Record<string, number> = { r: 0, a: 1, u: 2, g: 3 };
const roleRank = (f: FieldRow) => (f.role === "hub" ? 0 : f.star ? 1 : f.role === "spoke" ? 2 : 3);

export function shortcutOrder(fields: FieldRow[]): FieldRow[] {
  return [...fields].sort((a, b) =>
    WORST_ORDER[fieldWorst(a)] - WORST_ORDER[fieldWorst(b)]
    || roleRank(a) - roleRank(b)
    || a.icao.localeCompare(b.icao));
}

export interface ShortcutStrip {
  shown: FieldRow[];
  more: { aor: Aor; fields: FieldRow[] }[];
  moreCount: number;
}

export function shortcutStrip(fields: FieldRow[], cap = 8): ShortcutStrip {
  const ordered = shortcutOrder(fields);
  const n = Math.max(1, cap);
  const shown = ordered.slice(0, n);
  const rest = ordered.slice(n);
  const groups = new Map<Aor, FieldRow[]>();
  for (const f of rest) { const g = groups.get(f.aor) ?? []; g.push(f); groups.set(f.aor, g); }
  return { shown, more: [...groups.entries()].map(([aor, fs]) => ({ aor, fields: fs })), moreCount: rest.length };
}


// ── The levels above, one line each (phase 5, the phone) ──
// On a phone the breadcrumb truncates and the panel shows one level, so each
// level ABOVE the current one is a folded line that says what it is doing and
// is a door back to it. The words come from the board's own rows; this adds
// no judgement. A level the board does not hold says so, never "quiet".

export type BandTone = "r" | "a" | "u" | "g" | null;

export interface LevelBand {
  level: PlaceLevel;
  label: string;
  text: string;
  tone: BandTone;
  place: Place;
}

const SEV_TONE: Record<string, BandTone> = { red: "r", amber: "a", unknown: "u", green: "g" };

export function levelBands(
  crumbs: Crumb[],
  board: CommandBoard | null,
  primer: { items: { subject: string; text: string }[] } | null = null,
): LevelBand[] {
  const out: LevelBand[] = [];
  for (const c of crumbs.slice(0, -1)) {
    if (c.level === "world") {
      const n = primer?.items.length ?? null;
      out.push({
        level: "world", label: c.label, place: c.place, tone: null,
        text: n === null ? "assembling the board" : n === 0 ? "nothing to drill into first"
          : `${n} to look at — ${primer!.items[0].subject} ${primer!.items[0].text}`,
      });
    } else if (c.level === "command") {
      const row = board?.rows.find((r) => r.aor === c.place.aor) ?? null;
      out.push({
        level: "command", label: c.label, place: c.place,
        tone: row?.posture.worst ? SEV_TONE[row.posture.worst] ?? null : null,
        text: row ? row.why : board ? "not on the board" : "assembling",
      });
    } else if (c.level === "country") {
      const cr = board && c.place.country ? findCountry(board, c.place.country) : null;
      out.push({
        level: "country", label: c.label, place: c.place,
        tone: cr?.worst ? SEV_TONE[cr.worst] ?? null : cr ? "u" : null,
        text: !cr ? (board ? "not on the board" : "assembling")
          : cr.unwatched ? "not in the posture watch — UNKNOWN, not clear"
          : [cr.worst ? cr.worst.toUpperCase() : "UNKNOWN", cr.chronicity, cr.topDriver].filter(Boolean).join(" · "),
      });
    }
  }
  return out;
}

// ── The world's own summary (gap step 3) — deterministic, from the rows and
// the primer the board already computed; no model call. ──

/** A command row as the world summary reads it (structural). */
export interface SummaryRow {
  aor: Aor;
  label: string;
  quiet: boolean;
  star: boolean;
  why: string;
  posture: { worst: "green" | "unknown" | "amber" | "red" | null; red: number; amber: number; unknown: number };
  iw: { level: "calm" | "watch" | "warning" | "alert" } | null;
  bases: { worst: "g" | "u" | "a" | "r" | null };
  delta: { worse: number; better: number };
}
export interface WorldSummary {
  /** One sentence: what needs a look and where, the quiet ones counted. */
  sentence: string;
  /** "since your last look: …" — null when no row moved. */
  delta: string | null;
  /** Commands that need a look (red / amber), worst first. */
  hot: Aor[];
}
const short = (a: Aor) => a.replace(/^US/, "");
function summaryTone(r: SummaryRow): 2 | 1 | 0 {
  if (r.posture.worst === "red" || r.iw?.level === "alert" || r.bases.worst === "r") return 2;
  if (r.posture.worst === "amber" || r.iw?.level === "warning" || r.iw?.level === "watch" || r.bases.worst === "a") return 1;
  return 0;
}
/**
 * The world in one sentence: how many commands need a look and the lead
 * (the primer's first item — the board's own ranking, never re-ranked here),
 * the rest named, the quiet ones counted ("absence of signal, not calm").
 * A board with nothing watched says so; UNKNOWN is never folded into calm.
 */
export function worldSummary(rows: SummaryRow[], lead: { subject: string; text: string } | null): WorldSummary {
  const hot = rows.filter((r) => summaryTone(r) > 0).sort((a, b) => summaryTone(b) - summaryTone(a) || Number(b.star) - Number(a.star));
  const unknownOnly = rows.filter((r) => summaryTone(r) === 0 && !r.quiet && r.posture.unknown > 0);
  const quiet = rows.length - hot.length;
  let sentence: string;
  if (rows.length === 0) sentence = "Nothing on the board yet.";
  else if (hot.length === 0) {
    sentence = rows.every((r) => r.quiet)
      ? `Nothing is watched yet across ${rows.length} commands — declare a hub, spokes or an AOI and the picture fills in.`
      : `No command needs a look right now — ${rows.length} read quiet${unknownOnly.length ? `, ${unknownOnly.length} with UNKNOWN posture (not clear)` : ""}.`;
  } else {
    const names = hot.map((r) => short(r.aor));
    const list = names.length <= 3 ? names.join(", ") : `${names.slice(0, 3).join(", ")} +${names.length - 3}`;
    const leadTxt = lead ? ` Lead: ${lead.subject} ${lead.text.replace(/\.$/, "")}.` : "";
    sentence = `${hot.length} of ${rows.length} command${rows.length === 1 ? "" : "s"} need${hot.length === 1 ? "s" : ""} a look — ${list}.${leadTxt}${quiet ? ` ${quiet} quiet — absence of signal, not calm.` : ""}`;
  }
  const moved = rows.filter((r) => r.delta.worse > 0 || r.delta.better > 0);
  const worse = rows.reduce((s, r) => s + r.delta.worse, 0);
  const better = rows.reduce((s, r) => s + r.delta.better, 0);
  const delta = moved.length
    ? `${worse} worse · ${better} better across ${moved.length} command${moved.length === 1 ? "" : "s"} (${moved.map((r) => short(r.aor)).join(", ")})`
    : null;
  return { sentence, delta, hot: hot.map((r) => r.aor) };
}

/** The level a primer item opens — the tag the "Where to look first" row carries. */
export function primerLevelTag(door: PrimerDoor): "Airfield" | "Area" | "Country" | "Command" {
  if (door.icao) return "Airfield";
  if (door.problemId) return "Area";
  if (door.country) return "Country";
  return "Command";
}

/** How many primer items show before "N more ▾". */
export const PRIMER_SHOWN = 4;

// ── Related places (gap step 4): what a page touches, as doors ──

/** The countries whose coast or airspace a strait (or the overflight
 *  pseudo-chokepoint) is — geography, stated once. */
export const STRAIT_COUNTRIES: Record<string, string[]> = {
  hormuz: ["Iran", "Oman", "United Arab Emirates"],
  babelmandeb: ["Yemen", "Djibouti", "Eritrea"],
  suez: ["Egypt"],
  bosphorus: ["Turkey"],
  malacca: ["Malaysia", "Indonesia", "Singapore"],
  taiwan: ["Taiwan", "China"],
  panama: ["Panama"],
  "russia-ovf": ["Russia", "Belarus"],
};
export interface RelatedItem { label: string; place: Place | null; note: string; tone: "r" | "a" | "u" | "g" | null }
export interface RelatedPlaces { title: string; items: RelatedItem[]; empty: string }
const IW_TONE = { alert: "r", warning: "a", watch: "a", calm: "g" } as const;
const inBox = (b: { latMin: number; latMax: number; lonMin: number; lonMax: number }, lat: number, lon: number) =>
  lat >= b.latMin && lat <= b.latMax && (b.lonMin <= b.lonMax ? lon >= b.lonMin && lon <= b.lonMax : lon >= b.lonMin || lon <= b.lonMax);

/**
 * What the page touches, as doors: a COUNTRY → the I&W boards whose area
 * holds its centre and the straits it borders; a BOARD → the countries on the
 * board whose centre lies in its box; a STRAIT → the countries it touches
 * (a door only when the board holds the country — otherwise named "not on the
 * board", never a guessed place). Other levels → null. A country with no
 * centroid joins no box (never guessed).
 */
export function relatedPlaces(place: Place, board: CommandBoard, centroid: (c: string) => [number, number] | null): RelatedPlaces | null {
  const lf = place.leaf;
  const allCountries = Object.values(board.details).flatMap((d) => d.countries);
  if (place.country && !lf) {
    const c = centroid(place.country);
    const items: RelatedItem[] = [];
    if (c) for (const [aor, d] of Object.entries(board.details)) for (const b of d.boards) {
      if (b.bbox && inBox(b.bbox, c[0], c[1])) items.push({ label: `I&W · ${b.label}`, place: { aor: aor as Aor, country: null, leaf: { kind: "board", id: b.problemId } }, note: `${b.level}${b.learning ? " · learning" : ""}`, tone: IW_TONE[b.level] ?? null });
    }
    for (const [id, cs] of Object.entries(STRAIT_COUNTRIES)) {
      if (!cs.some((x) => sameCountry(x, place.country))) continue;
      const a = straitAor(id); if (!a) continue;
      items.push({ label: straitName(id) ?? id, place: { aor: a, country: null, leaf: { kind: "strait", id } }, note: "a strait it borders", tone: null });
    }
    return { title: "Areas touching it", items, empty: c ? "No I&W board area or strait touches it." : "No centre known for this country — it joins no board area (never guessed)." };
  }
  if (lf?.kind === "board") {
    const b = Object.values(board.details).flatMap((d) => d.boards).find((x) => x.problemId === lf.id);
    if (!b?.bbox) return { title: "Countries in the box", items: [], empty: "This board declares no area." };
    const items: RelatedItem[] = allCountries.flatMap((r) => {
      const c = centroid(r.country);
      return c && inBox(b.bbox!, c[0], c[1]) ? [{ label: r.country, place: { aor: r.aor, country: r.country, leaf: null }, note: r.worst ? `posture ${r.worst}` : "not in the posture watch — UNKNOWN", tone: r.worst ? (SEV_TONE[r.worst] as RelatedItem["tone"]) : "u" } as RelatedItem] : [];
    });
    return { title: "Countries in the box", items, empty: "No country on the board lies inside this board's area." };
  }
  if (lf?.kind === "strait") {
    const items: RelatedItem[] = (STRAIT_COUNTRIES[lf.id] ?? []).map((name) => {
      const r = allCountries.find((x) => sameCountry(x.country, name));
      return r ? { label: r.country, place: { aor: r.aor, country: r.country, leaf: null }, note: r.worst ? `posture ${r.worst}` : "not in the posture watch — UNKNOWN", tone: r.worst ? (SEV_TONE[r.worst] as RelatedItem["tone"]) : "u" }
        : { label: name, place: null, note: "not on the board — track it to get a page", tone: null };
    });
    return { title: "Touches", items, empty: "No country listed for this strait." };
  }
  return null;
}
