// The OSINT map follows the place (OSINT reorganization option A, phase 3).
// PURE, client-safe, unit-tested in tests/mapLevel.test.ts.
//
// Two answers the Crisis map asks of the board's ONE place:
//   - which layers to draw — "Auto · by level", the default view: the world
//     shows the commands and what is elevated, a command adds its events, a
//     country adds the access degraders, an airfield what is around the field
//     (radar included), a strait the maritime picture, a board its box. A
//     toggle the user makes sits ON TOP of the auto set (`mergeLayers`); a
//     named preset (Standard, HADR, …) pins its own set until Auto is chosen
//     again.
//   - what to fit — `levelBounds`: hand-set command extents (so Russia does
//     not stretch EUCOM and INDOPACOM does not wrap the dateline), a country's
//     own box with a minimum span (Qatar or Lebanon keep context), ±8° around
//     a field, a strait ± a few degrees, a board's declared box.
// Neither one sets a level or hides a source: a layer the user turns on stays
// on, and the off-by-default heavy layers (mil air, vessels, INFORM, reach
// rings) come on only by the user's hand or a preset.

import type { Aor } from "./aor";
import type { FunctionalCommand } from "./functionalCommands";
import { FC_MAP_LAYERS } from "./functionalCommands";
import type { Place, PlaceLevel } from "./osintPlace";
import { CHOKEPOINTS } from "./chokepoints";

export type MapLayerKey =
  | "commands" | "iwareas" | "straits" | "routes" | "cues" | "sigmets" | "navwarn" | "czones"
  | "disasters" | "hazards" | "tropical" | "cone" | "radar" | "neo" | "conflict" | "acled" | "maritime"
  | "gps" | "gpstests" | "overflight" | "outages" | "launches" | "informRisk" | "forces" | "milair" | "ships"
  | "enroute" | "crf" | "airfields" | "tracked" | "lines" | "rings" | "ar" | "bridges" | "labels";

export const MAP_LAYER_KEYS: MapLayerKey[] = [
  "commands", "iwareas", "straits", "routes", "cues", "sigmets", "navwarn", "czones",
  "disasters", "hazards", "tropical", "cone", "radar", "neo", "conflict", "acled", "maritime",
  "gps", "gpstests", "overflight", "outages", "launches", "informRisk", "forces", "milair", "ships",
  "enroute", "crf", "airfields", "tracked", "lines", "rings", "ar", "bridges", "labels",
];

const WORLD: MapLayerKey[] = ["commands", "straits", "iwareas", "cues", "neo", "forces", "labels"];
const COMMAND: MapLayerKey[] = [
  "commands", "forces", "iwareas", "straits", "routes", "cues", "conflict", "acled", "maritime",
  "neo", "disasters", "tropical", "cone", "hazards", "enroute", "labels",
];
const COUNTRY: MapLayerKey[] = [...COMMAND, "gps", "gpstests", "overflight", "czones", "airfields"];
const AIRFIELD: MapLayerKey[] = [
  "commands", "forces", "routes", "sigmets", "czones", "gps", "gpstests", "navwarn", "radar",
  "hazards", "overflight", "conflict", "acled", "maritime", "disasters", "tropical", "cone", "enroute", "labels",
];
const STRAIT: MapLayerKey[] = ["commands", "straits", "maritime", "navwarn", "conflict", "acled", "czones", "labels"];
const BOARD: MapLayerKey[] = ["commands", "iwareas", "conflict", "acled", "gps", "neo", "forces", "labels"];
const DOMAIN_EXTRA: Record<FunctionalCommand, MapLayerKey[]> = {
  TRANSCOM: ["straits", "routes", "forces"],
  SPACECOM: ["gpstests"],
  CYBERCOM: [],
};

const asLayers = (xs: string[]): MapLayerKey[] => xs.filter((k): k is MapLayerKey => (MAP_LAYER_KEYS as string[]).includes(k));

/** The layers "Auto · by level" draws for a place — deduplicated, in catalogue order. */
export function autoLayers(place: Place): MapLayerKey[] {
  const level = levelOf(place);
  let keys: MapLayerKey[];
  if (place.leaf?.kind === "domain") {
    const d = place.leaf.id as FunctionalCommand;
    keys = ["commands", "labels", ...asLayers(FC_MAP_LAYERS[d] ?? []), ...(DOMAIN_EXTRA[d] ?? [])];
  } else if (level === "airfield") keys = AIRFIELD;
  else if (place.leaf?.kind === "strait") keys = STRAIT;
  else if (place.leaf?.kind === "board") keys = BOARD;
  else if (level === "country") keys = COUNTRY;
  else if (level === "command") keys = COMMAND;
  else keys = WORLD;
  const set = new Set(keys);
  return MAP_LAYER_KEYS.filter((k) => set.has(k));
}

function levelOf(p: Place): PlaceLevel {
  if (p.leaf) return p.leaf.kind === "field" ? "airfield" : p.leaf.kind === "domain" ? "domain" : "area";
  if (p.country) return "country";
  if (p.aor) return "command";
  return "world";
}

/** What the View button calls the auto set at this place. */
export function autoName(place: Place): string {
  if (place.leaf?.kind === "domain") return "domain";
  if (place.leaf?.kind === "strait") return "strait";
  if (place.leaf?.kind === "board") return "I&W board";
  return levelOf(place);
}

/**
 * The auto set with the user's own toggles on top: an override wins over the
 * level; an override equal to what the level would draw is no override at all
 * (`cleanOverrides` drops it, so a later level change can move that layer).
 */
export function mergeLayers(auto: MapLayerKey[], overrides: Partial<Record<MapLayerKey, boolean>>): Record<MapLayerKey, boolean> {
  const set = new Set(auto);
  const out = {} as Record<MapLayerKey, boolean>;
  for (const k of MAP_LAYER_KEYS) out[k] = typeof overrides[k] === "boolean" ? !!overrides[k] : set.has(k);
  return out;
}

/** Toggle one layer in auto mode: the new override, or none when it matches the level. */
export function toggleOverride(auto: MapLayerKey[], overrides: Partial<Record<MapLayerKey, boolean>>, k: MapLayerKey): Partial<Record<MapLayerKey, boolean>> {
  const now = mergeLayers(auto, overrides)[k];
  const next = { ...overrides, [k]: !now };
  if (next[k] === auto.includes(k)) delete next[k];
  return next;
}

/** Keep only well-formed overrides (a stored object from an older build). */
export function sanitizeOverrides(raw: unknown): Partial<Record<MapLayerKey, boolean>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Partial<Record<MapLayerKey, boolean>> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if ((MAP_LAYER_KEYS as string[]).includes(k) && typeof v === "boolean") out[k as MapLayerKey] = v;
  }
  return out;
}

// ── Extents ──

/** [[south, west], [north, east]] — Leaflet's LatLngBounds tuple. */
export type Bounds = [[number, number], [number, number]];

/** The inhabited band — the world view, cropped so the poles do not take half the map. */
export const WORLD_BOUNDS: Bounds = [[-50, -165], [70, 175]];

/**
 * Hand-set framing per command — coarse, not the UCP seams: EUCOM stops at
 * 60°E so Russia's Pacific coast does not shrink Europe to a corner, and
 * INDOPACOM stays east of the dateline.
 */
export const COMMAND_BOUNDS: Record<Exclude<Aor, "UNKNOWN">, Bounds> = {
  NORTHCOM: [[12, -170], [70, -52]],
  SOUTHCOM: [[-56, -118], [32, -32]],
  EUCOM: [[33, -25], [71, 60]],
  CENTCOM: [[8, 24], [48, 76]],
  AFRICOM: [[-36, -20], [38, 52]],
  INDOPACOM: [[-48, 66], [55, 179]],
};

/** Minimum box around a country so a small one keeps its neighbours in view. */
export const COUNTRY_MIN_SPAN = 7;
/** Half-widths around an airfield: ~16° wide. */
export const FIELD_HALF_LON = 8;
export const FIELD_HALF_LAT = 5.5;
/** Half-widths around a strait. */
export const STRAIT_HALF_LON = 6;
export const STRAIT_HALF_LAT = 4.5;

const clampLat = (x: number) => Math.max(-85, Math.min(85, x));
const clampLon = (x: number) => Math.max(-180, Math.min(180, x));

export function boxAround(lat: number, lon: number, halfLat: number, halfLon: number): Bounds {
  return [[clampLat(lat - halfLat), clampLon(lon - halfLon)], [clampLat(lat + halfLat), clampLon(lon + halfLon)]];
}

/** Grow a box to at least `span` degrees on each side, about its centre. */
export function withMinSpan(b: Bounds, span: number): Bounds {
  const [[s, w], [n, e]] = b;
  // An axis already wide enough keeps its exact edges.
  const [s2, n2] = n - s >= span ? [s, n] : [(s + n) / 2 - span / 2, (s + n) / 2 + span / 2];
  const [w2, e2] = e - w >= span ? [w, e] : [(w + e) / 2 - span / 2, (w + e) / 2 + span / 2];
  return [[clampLat(s2), clampLon(w2)], [clampLat(n2), clampLon(e2)]];
}

type Ring = number[][]; // [lon, lat][]

function ringsOf(geometry: { type: string; coordinates: unknown } | null | undefined): Ring[] {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return [((geometry.coordinates as Ring[])[0]) ?? []];
  if (geometry.type === "MultiPolygon") return (geometry.coordinates as Ring[][]).map((poly) => poly[0] ?? []);
  return [];
}

function ringBox(rings: Ring[]): Bounds | null {
  let s = 90, n = -90, w = 180, e = -180, any = false;
  for (const r of rings) for (const p of r) {
    const lon = p[0], lat = p[1];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    any = true;
    s = Math.min(s, lat); n = Math.max(n, lat); w = Math.min(w, lon); e = Math.max(e, lon);
  }
  return any ? [[s, w], [n, e]] : null;
}

/**
 * A country's box from its Natural Earth geometry. A country that crosses the
 * dateline (Russia, Fiji, the United States with the Aleutians) spans more
 * than 180° that way — then the box of its LARGEST ring is used (the
 * mainland), never a band round the whole world.
 */
export function geometryBounds(geometry: { type: string; coordinates: unknown } | null | undefined): Bounds | null {
  const rings = ringsOf(geometry);
  const all = ringBox(rings);
  if (!all) return null;
  if (all[1][1] - all[0][1] <= 180) return all;
  const biggest = [...rings].sort((a, b) => b.length - a.length)[0];
  return biggest ? ringBox([biggest]) : null;
}

export interface ExtentContext {
  /** The open airfield's position, when the board knows it. */
  fieldAt?: { lat: number; lon: number } | null;
  /** The open country's box (from the map's geometry), when it is loaded. */
  countryBounds?: Bounds | null;
  /** The country's centroid — the fallback while the geometry is not loaded. */
  countryCentroid?: [number, number] | null;
  /** The open I&W board's declared box. */
  boardBox?: { latMin: number; latMax: number; lonMin: number; lonMax: number } | null;
}

/** What the map fits to for a place. Every level falls back to its command, then the world — never nothing. */
export function levelBounds(place: Place, ctx: ExtentContext = {}): Bounds {
  const cmd = place.aor && place.aor !== "UNKNOWN" ? COMMAND_BOUNDS[place.aor] : null;
  const countryBox = (): Bounds | null =>
    ctx.countryBounds ? withMinSpan(ctx.countryBounds, COUNTRY_MIN_SPAN)
    : ctx.countryCentroid ? boxAround(ctx.countryCentroid[0], ctx.countryCentroid[1], COUNTRY_MIN_SPAN / 2, COUNTRY_MIN_SPAN / 2)
    : null;
  if (place.leaf?.kind === "domain") return WORLD_BOUNDS;
  if (place.leaf?.kind === "field") {
    if (ctx.fieldAt && Number.isFinite(ctx.fieldAt.lat) && Number.isFinite(ctx.fieldAt.lon) && !(ctx.fieldAt.lat === 0 && ctx.fieldAt.lon === 0)) {
      return boxAround(ctx.fieldAt.lat, ctx.fieldAt.lon, FIELD_HALF_LAT, FIELD_HALF_LON);
    }
    return countryBox() ?? cmd ?? WORLD_BOUNDS;
  }
  if (place.leaf?.kind === "strait") {
    const c = CHOKEPOINTS.find((x) => x.id === place.leaf!.id);
    return c ? boxAround(c.lat, c.lon, STRAIT_HALF_LAT, STRAIT_HALF_LON) : cmd ?? WORLD_BOUNDS;
  }
  if (place.leaf?.kind === "board") {
    const b = ctx.boardBox;
    if (b && [b.latMin, b.latMax, b.lonMin, b.lonMax].every(Number.isFinite) && b.latMax > b.latMin && b.lonMax > b.lonMin) {
      return withMinSpan([[b.latMin, b.lonMin], [b.latMax, b.lonMax]], COUNTRY_MIN_SPAN);
    }
    return cmd ?? WORLD_BOUNDS;
  }
  if (place.country) return countryBox() ?? cmd ?? WORLD_BOUNDS;
  return cmd ?? WORLD_BOUNDS;
}
