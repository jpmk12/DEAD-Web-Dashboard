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
import type { CommandBoard } from "./commandBoard";
import type { PrimerDoor } from "./primer";
import { findCountry, findField, parseRoomParam, type RoomRef } from "./room";

export type PlaceLeafKind = "field" | "board" | "strait";

export interface PlaceLeaf {
  kind: PlaceLeafKind;
  /** ICAO (upper case) · I&W problem id · chokepoint id. */
  id: string;
}

export interface Place {
  aor: Aor | null;
  country: string | null;
  leaf: PlaceLeaf | null;
}

export const WORLD: Place = { aor: null, country: null, leaf: null };

const COMMANDS: Aor[] = ["NORTHCOM", "SOUTHCOM", "EUCOM", "CENTCOM", "AFRICOM", "INDOPACOM"];
const LEAF_KINDS: PlaceLeafKind[] = ["field", "board", "strait"];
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
  if (p.leaf?.kind === "strait") return p.aor ? { aor: p.aor, country: null, leaf: p.leaf } : null;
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

export type PlaceLevel = "world" | "command" | "country" | "airfield" | "area";

export function placeLevel(p: Place): PlaceLevel {
  if (p.leaf) return p.leaf.kind === "field" ? "airfield" : "area";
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
export function placeCrumbs(p: Place, labels: { aor?: (a: Aor) => string; board?: (id: string) => string | undefined; strait?: (id: string) => string | undefined } = {}): Crumb[] {
  const out: Crumb[] = [{ label: "World", place: { ...WORLD }, level: "world" }];
  if (p.aor) out.push({ label: labels.aor ? labels.aor(p.aor) : p.aor, place: { aor: p.aor, country: null, leaf: null }, level: "command" });
  if (p.country) out.push({ label: p.country, place: { aor: p.aor, country: p.country, leaf: null }, level: "country" });
  if (p.leaf) {
    const label = p.leaf.kind === "board" ? labels.board?.(p.leaf.id) ?? p.leaf.id
      : p.leaf.kind === "strait" ? labels.strait?.(p.leaf.id) ?? p.leaf.id
      : p.leaf.id;
    out.push({ label, place: { ...p }, level: placeLevel(p) });
  }
  return out;
}
