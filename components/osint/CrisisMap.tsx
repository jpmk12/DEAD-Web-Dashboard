"use client";

import type { HoverStore } from "@/lib/hoverStore";
import "leaflet/dist/leaflet.css";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { MapContainer, TileLayer, Circle, CircleMarker, GeoJSON, Marker, Pane, Polyline, Polygon, Popup, Rectangle, Tooltip, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "@/lib/leafletGuard";
import { CloseIcon, ExternalLinkIcon } from "@/lib/icons";
import { FLIGHT_CAT_HEX } from "@/lib/levelTokens";
import { SEVERITY_DOT, asSeverity } from "@/lib/severity";
import { cellToBoundary } from "h3-js";
import {
  BASEMAP_STYLES, DARKEN_CLASS, DEFAULT_STYLE, ESRI_REFERENCE_OVERLAY,
  TILE_FAIL_LIMIT, providerFor, styleById, wantsLabels,
  type BasemapStyleId,
} from "@/lib/basemaps";
import { AMC_HUBS } from "@/lib/amcHubs";
import { GATEWAYS } from "@/lib/airfields";
import { countryCentroid } from "@/lib/countryCentroids";
import { aorFromCoords, classifyAor, AOR_LABELS, type Aor } from "@/lib/aor";

/** An event's command: the country its source names decides (the Unified
 *  Command Plan assigns by country — Aleppo at 36.2°N is CENTCOM, not EUCOM by
 *  latitude); coordinates only when no country is named. */
function eventAor(lat: number, lon: number, country?: string | null): Aor | null {
  const a = country ? classifyAor({ lat, lon, name: country }) : aorFromCoords(lat, lon);
  return a === "UNKNOWN" ? null : a;
}
import { ringLevelLabel, APPROACH_FLOOR_FT, type GpsArea } from "@/lib/gpsNotams";
import { FC_MAP_LAYERS, type FunctionalCommand } from "@/lib/functionalCommands";
import { isMobilityType, isTankerType } from "@/lib/aircraftTypes";
import { getForceProtectionData } from "@/lib/forceProtectionClient";
import type { AcledEvent } from "@/lib/acled";
import type { ForceAssessment } from "@/lib/forceProtection";
import type { WeatherThreats, DisasterEvent, TravelAdvisory, FlightCategory } from "@/lib/types";
import { fetchUiState, patchUiState, UI_KEYS } from "@/lib/clientUiState";
import { clientCache } from "@/lib/clientCache";
import { openTrackPicker, type TrackPrefill } from "@/lib/trackClient";
import {
  featureAor, countryPostures, postureFor, countryStyle, commandTags, roughCentroid, COMMAND_HUE, COMMAND_TAG_ANCHOR,
  type CountryFeatureProps, type CommandTag,
} from "@/lib/commandOverlay";
import type { CommandRow } from "@/lib/commandBoard";
import type { CueDetectorRead } from "@/lib/cueLadder";
import { cueMapFeatures } from "@/lib/cueWiring";
import {
  straitTone, straitLabel, STRAIT_COLOR, boardAreas, lineRoutes, LINE_LED_COLOR,
  TIME_WINDOWS, windowHours, inWindow, windowTally, unwrapPath, type BoardAreaIn, type TimeWindowKey, type StraitReadLite,
} from "@/lib/mapLayers";
import { sigmetLine, type Sigmet } from "@/lib/sigmetParse";
import type { NavWarning } from "@/lib/navWarnParse";
import type { ConflictZone } from "@/lib/conflictZones";
import type { LineRead } from "@/lib/lineRead";
import type { RoomRef } from "@/lib/room";
import type { Place } from "@/lib/osintPlace";
import { clusterCellDeg, gridClusters, conflictRowFields, conflictTone, ageLabel, EVENT_LARGE_FATALITIES, type EventRow } from "@/lib/eventGroups";
import type { FpResponse } from "@/lib/forceProtectionClient";
import { normalizeCountryName } from "@/lib/countryNames";
import {
  autoLayers, autoName, mergeLayers, toggleOverride, sanitizeOverrides, levelBounds, geometryBounds,
  WORLD_BOUNDS, type MapLayerKey, type Bounds,
} from "@/lib/mapLevel";

// Crisis / situation map + synced list — the spatial twin of the Global Reach
// Watch. What's happening (disasters, hub weather, tropical, NEO) over the AMC
// node network (en route hubs, Contingency Response stations, tracked
// locations), with each significant crisis tied to its nearest node by a
// great-circle distance + nominal C-17 flight time. Coarse SA, not planning.

const HUBS = AMC_HUBS.flatMap((g) => g.hubs);
const ENROUTE = HUBS.filter((h) => !h.crf);
const CRF = HUBS.filter((h) => h.crf);
const EARTH_NM = 3440.065;
const AORS: Aor[] = ["NORTHCOM", "SOUTHCOM", "EUCOM", "CENTCOM", "AFRICOM", "INDOPACOM"];
/** The event window, per browser. v2 = the 30-day default (2026-12-10). */
const WINDOW_KEY = "crisisMap:window.v2";
const DEFAULT_WINDOW: TimeWindowKey = "30d";
const TOGGLE_KEY = "crisisMap:layers";

// Natural Earth 1:110m countries (public/geo, ~56 KB gzip) — fetched once per
// page, only when the Commands layer is on.
type CountryFc = { type: "FeatureCollection"; features: { type: "Feature"; properties: CountryFeatureProps; geometry: { type: string; coordinates: unknown } }[] };
let countriesPromise: Promise<CountryFc | null> | null = null;
function loadCountries(): Promise<CountryFc | null> {
  if (!countriesPromise) {
    countriesPromise = fetch("/geo/countries-110m.json")
      .then((r) => (r.ok ? (r.json() as Promise<CountryFc>) : null))
      .catch(() => null)
      .then((d) => { if (!d) countriesPromise = null; return d; });
  }
  return countriesPromise;
}
const escHtml = (x: string) => x.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const TAG_BORDER: Record<CommandTag["tone"], string> = { red: "#ef4444", amber: "#f59e0b", unknown: "#94a3b8", slate: "#334155" };
// Below zoom 2.5 (a world view) the tag is the command's name and a tone dot
// only — the three-part line ran the tags into each other and over the
// fields; the hover title carries the detail at every zoom.
function tagIcon(t: CommandTag, dim: boolean, compact = false): L.DivIcon {
  const hue = COMMAND_HUE[t.aor];
  if (compact) {
    const dot = t.tone === "slate" ? "" : `<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${TAG_BORDER[t.tone]};margin-left:5px;vertical-align:1px"></span>`;
    const html = `<div style="opacity:${dim ? 0.45 : 1};transform:translate(-50%,-50%);width:max-content;white-space:nowrap;font:800 10px/1.2 ui-monospace,monospace;letter-spacing:.08em;background:rgba(2,6,23,.82);border:1px solid ${TAG_BORDER[t.tone]};border-left:3px solid ${hue};border-radius:5px;padding:2px 6px;color:${hue};box-shadow:0 2px 8px rgba(0,0,0,.45);cursor:pointer">${t.star ? "★ " : ""}${escHtml(t.label.replace(/^US/, ""))}${dot}</div>`;
    return L.divIcon({ className: "", html, iconSize: [0, 0] });
  }
  const html = `<div style="opacity:${dim ? 0.45 : 1};transform:translate(-50%,-50%);width:max-content;white-space:nowrap;font:600 10px/1.25 ui-monospace,monospace;background:rgba(2,6,23,.82);border:1px solid ${TAG_BORDER[t.tone]};border-left:3px solid ${hue};border-radius:5px;padding:3px 6px;color:#e2e8f0;box-shadow:0 2px 8px rgba(0,0,0,.45);cursor:pointer">`
    + `<div style="font-weight:800;letter-spacing:.08em;color:${hue}">${t.star ? "★ " : ""}${escHtml(t.label)}</div>`
    + `<div style="color:#cbd5e1">${escHtml(t.iw)} · ${escHtml(t.posture)} · ${escHtml(t.demand)}</div></div>`;
  return L.divIcon({ className: "", html, iconSize: [0, 0] });
}

// Your fields (hub / spokes / ★) as diamonds in their worst LED; a blue edge
// marks a hub. One icon per (worst, hub, star) — cached.
const FIELD_FILL: Record<"r" | "a" | "g" | "u", string> = { r: "#ef4444", a: "#f59e0b", g: "#22c55e", u: "#64748b" };
const fieldIcons = new Map<string, L.DivIcon>();
function fieldIcon(worst: "r" | "a" | "g" | "u", hub: boolean, sel: boolean): L.DivIcon {
  const k = `${worst}${hub ? "h" : ""}${sel ? "s" : ""}`;
  let ic = fieldIcons.get(k);
  if (!ic) {
    const size = sel ? 16 : 12;
    const edge = sel ? "#ffffff" : hub ? "#38bdf8" : "#0f172a";
    ic = L.divIcon({ className: "", iconSize: [size + 6, size + 6], iconAnchor: [(size + 6) / 2, (size + 6) / 2],
      html: `<div style="width:${size}px;height:${size}px;margin:3px;transform:rotate(45deg);background:${FIELD_FILL[worst]};border:${hub || sel ? 2.5 : 1.5}px solid ${edge};box-shadow:0 0 0 1px rgba(2,6,23,.7),0 1px 4px rgba(0,0,0,.6);cursor:pointer"></div>` });
    fieldIcons.set(k, ic);
  }
  return ic;
}
/** A place label is a NAME, not a geocoder address: the part before the first comma, ≤ 28 chars. */
const shortPlace = (s: string) => { const h = s.split(",")[0].trim(); return h.length > 28 ? `${h.slice(0, 27)}…` : h; };

function km(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180, dLon = ((bLon - aLon) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
const toNm = (k: number) => k / 1.852;
function legText(node: { name: string }, distKm: number, cruiseKt: number): string {
  return `→ ${node.name.split(",")[0]} · ${Math.round(toNm(distKm)).toLocaleString()} nm · ~${(toNm(distKm) / cruiseKt).toFixed(1)} hr`;
}
function nearest<T extends { lat: number; lon: number; name: string }>(list: T[], lat: number, lon: number) {
  let best: { node: T; distKm: number } | null = null;
  for (const n of list) { const d = km(lat, lon, n.lat, n.lon); if (!best || d < best.distKm) best = { node: n, distKm: d }; }
  return best;
}
function destPoint(lat: number, lon: number, brngDeg: number, distNm: number): [number, number] {
  const d = distNm / EARTH_NM, θ = (brngDeg * Math.PI) / 180, φ1 = (lat * Math.PI) / 180, λ1 = (lon * Math.PI) / 180;
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(d) + Math.cos(φ1) * Math.sin(d) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(d) * Math.cos(φ1), Math.cos(d) - Math.sin(φ1) * Math.sin(φ2));
  return [(φ2 * 180) / Math.PI, (((λ2 * 180) / Math.PI + 540) % 360) - 180];
}
function geodesicRing(lat: number, lon: number, radiusNm: number, n = 72): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) out.push(destPoint(lat, lon, (i / n) * 360, radiusNm));
  return out;
}

// Great-circle interpolation between two points (for curved air-bridge legs).
function gcLine(lat1: number, lon1: number, lat2: number, lon2: number, n = 24): [number, number][] {
  const φ1 = (lat1 * Math.PI) / 180, λ1 = (lon1 * Math.PI) / 180, φ2 = (lat2 * Math.PI) / 180, λ2 = (lon2 * Math.PI) / 180;
  const d = 2 * Math.asin(Math.sqrt(Math.sin((φ2 - φ1) / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin((λ2 - λ1) / 2) ** 2));
  if (!Number.isFinite(d) || d === 0) return [[lat1, lon1], [lat2, lon2]];
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
    const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
    const z = A * Math.sin(φ1) + B * Math.sin(φ2);
    out.push([(Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI, (Math.atan2(y, x) * 180) / Math.PI]);
  }
  return out;
}

// Planning-grade airframe profiles — one-way unrefueled reach at LIGHT load
// (ferry/low payload) vs MAX payload, + cruise speed. Published-ballpark, still
// coarse SA: no wind, no specific cargo/fuel, no AR sequencing, no diplomatic
// routing. The payload toggle picks which radius the rings draw.
const AIRFRAMES = {
  "C-17":   { cruiseKt: 440, reachLightNm: 4700, reachMaxNm: 2400 },
  "C-5M":   { cruiseKt: 450, reachLightNm: 5500, reachMaxNm: 2150 },
  "C-130J": { cruiseKt: 320, reachLightNm: 3000, reachMaxNm: 1800 },
  "KC-46":  { cruiseKt: 450, reachLightNm: 6500, reachMaxNm: 3200 },
} as const;
type AirframeKey = keyof typeof AIRFRAMES;
type PayloadKey = "light" | "max";
const reachOf = (af: (typeof AIRFRAMES)[AirframeKey], pl: PayloadKey) => (pl === "max" ? af.reachMaxNm : af.reachLightNm);
const AR_EXTENSION_NM = 3000; // nominal single-air-refueling extension (illustrative)

// Major AMC en route "air bridges" (ICAO sequences) — the mobility highways.
const AIR_BRIDGES: string[][] = [
  ["KDOV", "LPLA", "ETAR", "OTBH"], // East Coast → Azores → Ramstein → CENTCOM
  ["KCHS", "ETAR"],                  // Charleston → Ramstein
  ["KWRI", "ETAR"],                  // JB MDL → Ramstein
  ["KSUU", "PHIK", "PGUA", "RODN"], // Travis → Hickam → Guam → Kadena
  ["PHIK", "RJTY"],                  // Hickam → Yokota
];
const HUB_BY_ICAO = new Map(HUBS.map((h) => [h.icao, h]));

// Approximate tropical forecast cone: dead-reckon the storm forward along its
// current motion and widen by NHC's published ~5-yr average track-error radii.
// [forecast hour, error radius nm]. Capped at 48 h because DR straight-lines and
// a 5-day cone would mislead on recurving storms. A true cone needs the NHC GIS
// feed — this is labelled "approx".
const NHC_ERR_NM: [number, number][] = [[0, 12], [12, 26], [24, 40], [36, 55], [48, 69]];
function forecastCone(lat: number, lon: number, deg: number, kt: number) {
  const track: [number, number][] = [];
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (const [h, rad] of NHC_ERR_NM) {
    const c = h === 0 ? ([lat, lon] as [number, number]) : destPoint(lat, lon, deg, kt * h);
    track.push(c);
    left.push(destPoint(c[0], c[1], (deg - 90 + 360) % 360, rad));
    right.push(destPoint(c[0], c[1], (deg + 90) % 360, rad));
  }
  return { track, cone: [...left, ...right.reverse()] as [number, number][] };
}

const glyph = (html: string, size = 14) =>
  L.divIcon({ html: `<div style="line-height:1;text-shadow:0 0 3px #020617,0 0 3px #020617">${html}</div>`, className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
// Flight-category ring colours (standard aviation: VFR green, MVFR blue, IFR
// red, LIFR magenta). UNKNOWN gets no ring — never imply a category we lack.
const CAT_COLOR: Record<string, string> = { VFR: FLIGHT_CAT_HEX.VFR, MVFR: FLIGHT_CAT_HEX.MVFR, IFR: FLIGHT_CAT_HEX.IFR, LIFR: FLIGHT_CAT_HEX.LIFR };
const enrouteIcon = glyph(`<span style="color:#34d399;font-size:13px">✈</span>`);
const crfIcon = glyph(`<span style="color:#5eead4;font-size:16px;font-weight:900">★</span>`, 16);
const airfieldIcon = glyph(`<span style="color:#38bdf8;font-size:12px">✈</span>`);
const homeIcon = glyph(`<span style="color:#34d399;font-size:18px;font-weight:900">⌂</span>`, 18);
const trackedIcon = glyph(`<span style="color:#94a3b8;font-size:11px">◇</span>`, 11);
const tropicalIcon = glyph(`<span style="font-size:15px">🌀</span>`, 16);
const neoDepartIcon = glyph(`<span style="color:#fca5a5;font-size:13px">🛫</span>`);
const neoLevel4Icon = glyph(`<span style="color:#fca5a5;font-size:12px">⛔</span>`, 13);
/** A cluster of events in one place at low zoom (lib/eventGroups): the count, ringed in the layer's colour. */
const clusterIcons = new Map<string, L.DivIcon>();
function clusterIcon(count: number, color: string, mark = ""): L.DivIcon {
  const k = `${count}|${color}|${mark}`;
  const hit = clusterIcons.get(k);
  if (hit) return hit;
  const size = count >= 50 ? 30 : count >= 10 ? 26 : 22;
  const icon = L.divIcon({
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;border:2px solid ${color};background:rgba(2,6,23,.82);color:#f8fafc;font:700 10px/1 ui-monospace,monospace;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 3px ${color}33">${mark ? `<span style="color:${color};margin-right:1px">${mark}</span>` : ""}${count}</div>`,
  });
  clusterIcons.set(k, icon);
  return icon;
}
const acledIcon = glyph(`<span style="color:#f87171;font-size:12px;font-weight:900">◆</span>`, 12);
// UKMTO maritime incidents: a reported position is solid; an entry placed at a
// named sea area's centroid is hollow — a dot that is not a fix must not look
// like one.
const ukmtoIcon = glyph(`<span style="color:#fb7185;font-size:13px;font-weight:900">⚓</span>`, 13);
const ukmtoAreaIcon = glyph(`<span style="color:#fb7185;font-size:13px;font-weight:900;opacity:.55">⚓</span>`, 13);

// The layer keys live in lib/mapLevel (the auto-by-level table reads them).
type LayerKey = MapLayerKey;

interface MilAc { hex: string; flight: string; type: string; reg: string; lat: number; lon: number; altFt: number | null; onGround: boolean; gs: number | null; track: number | null; squawk: string; desc: string }
interface Vessel { mmsi: number; name: string; shipType: number; lat: number; lon: number; cog: number; sog: number; heading: number | null }

// Tooltip copy for each layer toggle.
const LAYER_DESC: Record<LayerKey, string> = {
  iwareas: "I&W board areas — each warning problem's declared box, outlined in its level (grey calm · sky watch · amber warning · red alert); dashed while the board is still learning its baseline (its level is held). Click for the board's room.",
  straits: "Chokepoints — the Economy tab's graded read on the map: red = a reported act, amber = a declared threat (MARAD advisories count here), grey = reporting without either, dark = no reporting (absence of signal, not calm). The ring is the radius incidents are read within; the popup carries the lead headline and the AIS transit state. Fetched only while on.",
  cues: "Early cues (OSINT › Feeds) — tanker bridges drawn along the waypoints spotters reported (solid = corroborated or confirmed, dashed = a lead), bomber / fighter / airlift groups at the field they named, else at the command's tag (said so in the popup). Red = confirmed by ADS-B, amber = corroborated, sky = a lead. Routine and returning groups are not drawn. Fetched only while on.",
  routes: "Your declared lines (Glance › Lines, next 4 days) drawn as routes — every leg coloured by the worse of its two fields' reads; a field the app cannot place is named in the popup and its legs left out. A line read never changes a level.",
  sigmets: "SIGMETs — NWS Aviation Weather Center: international SIGMETs for every FIR that issues them plus domestic U.S. SIGMETs (AIRMETs left out). Red = volcanic ash / tropical cyclone / radioactive cloud (they close airspace), amber = convection / severe turbulence / severe icing. A SIGMET with no readable area is counted, never drawn as a guessed box. Off by default; UNKNOWN when AWC does not answer.",
  czones: "Conflict-zone airspace — FAA KICZ NOTAMs / SFARs (binding on U.S. operators: red = prohibited, sky = advisory) and EASA Conflict Zone Information Bulletins (recommendations to EU operators: amber dashed = should not operate). Pinned at the FIR the text names, else the country's centroid — a pin, not the airspace boundary. A restriction whose area cannot be placed is counted, never drawn. Off by default; UNKNOWN when neither the FAA nor EASA answers.",
  navwarn: "NGA navigational warnings at sea (NAVAREA IV / XII, HYDROLANT / HYDROPAC) — the operational classes only: missile & gunnery firings, rocket-launch debris zones, GNSS interference tests, mine danger areas, security warnings. Positions are read from the warning text; one with none is counted, never placed. Routine hazards (wrecks, unlit lights) are not drawn. Off by default; UNKNOWN when NGA does not answer.",
  commands: "Combatant commands — every country washed faintly in its command's colour (assigned BY COUNTRY, the Unified Command Plan rule), a watched country tinted by its worst force posture (red / amber / grey = UNKNOWN / green; an unwatched country has no tint — unwatched is not green), and one tag per command with its I&W level, worst posture and 7-day demand arrow from the command board. Click a country for its room; click a tag to focus the command. Oceans are not drawn — the UCP's maritime seams are not in a country file.",
  disasters: "Disaster & humanitarian events — GDACS (cyclone/quake/flood/drought/volcano), USGS quakes, and ReliefWeb complex-emergency / conflict / epidemic situations (plotted at country centroid). Dot colour = severity, size = HADR-airlift relevance. Click for details.",
  hazards: "Model weather hazards at your hubs/locations, next ~30 h (gusts, IFR/LIFR visibility, thunderstorms, snow/ice, temp extremes).",
  tropical: "Active tropical cyclones / typhoons / hurricanes (NOAA NHC).",
  cone: "~48 h forecast cone — approximate (storm motion × NHC average track error); not the official cone.",
  radar: "Precipitation / convection radar (RainViewer, global) — animated ~2 h loop + ~30 min nowcast. Tactical, short-range weather; most useful zoomed into a theater/airfield to judge weather impeding airlift / field access. Coverage is ground-radar-dependent (sparse over oceans/deserts) and there is NO multi-day forecast — blank ≠ clear, just no radar. Off by default.",
  neo: "U.S. State Dept Level-4 / embassy ordered-or-authorized departure advisories — potential NEO / evacuation airlift.",
  conflict: "Armed-conflict events. With a UCDP API token (UCDP_API_TOKEN): precise georeferenced events from the Uppsala Conflict Data Program — coordinates + fatalities, monthly candidate data (~1-2mo lag). Without a token, falls back to keyless ReliefWeb (UN OCHA) complex-emergency / conflict situations plotted at country level. Top events surface in the crisis list.",
  acled: "Structured conflict events (ACLED, last 14 days) — battles + remote violence (air/drone/missile strikes, shelling) with precise coordinates, sub-event type, named actors, and fatalities. Requires an ACLED account with recent-data access (Preferences → Sources & feeds → ACLED Strikes); empty if not set or the account tier embargoes recent data. Data © ACLED, acleddata.com.",
  maritime: "Maritime security incidents from UKMTO (UK Maritime Trade Operations, Royal Navy) — attacks, boardings, suspicious approaches, advisories and warnings in the Gulf, Red Sea, Gulf of Aden and the wider Indian Ocean, with the UKMTO reference and the reported position. A hollow anchor is an entry with no position, placed at the named sea area's centroid. The same entries feed the Economy tab's chokepoint board and the I&W chokepoint indicator. Source: ukmto.org/recent-incidents (fetched directly, or captured by the browser extension when the host refuses automated access).",
  gps: "GPS interference / EW — degraded navigation-accuracy hexes (GPSJam, ADS-B-derived, daily).",
  gpstests: "Official GPS test / interference areas from the DoD DAIP GPS_WAAS NOTAM list — FAA GPS-test disks with every published ring (the outer ring is the high-altitude footprint; the bold ring is the one that reaches down to 4,000 ft AGL or lower, where GPS approaches are affected) and published jamming polygons. Solid = in effect now; dashed = not in effect now (outside its daily window or not started). Complements GPSJam (observed) with what was announced. Requires the DoD CA bundle; empty when DAIP is unconfigured/unreachable (UNKNOWN, never 'no tests'). Off by default.",
  overflight: "Overflight / airspace NOTAMs by FIR (DoD DAIP, FIR_ARTCC) for your watched countries — enroute closures, TFRs, danger/restricted areas, MOAs. Plotted at FIR centroids; size = NOTAM count, colour = worst alert (red=warning / amber=caution). The #1 mobility-planning gap: 'can I overfly this country'. Requires the DoD CA bundle; empty when unconfigured/unreachable (UNKNOWN, never 'clear').",
  outages: "National internet connectivity outage alerts (IODA, Georgia Tech — BGP / active probing / darknet telescope, last 24 h), plotted at country centroid; red = critical, amber = warning. A national outage is the best open proxy for a state-scale cyber event or a shutdown. Passive measurement; off by default; empty when IODA is unreachable (UNKNOWN, never calm).",
  launches: "Orbital launches in the last 7 / next 14 days (Launch Library 2) at their pads, with T-minus and provider country. A launch window closes airspace and sea lanes like a TFR; China / Russia / Iran / DPRK cadence also feeds the I&W space_activity indicator. Off by default.",
  informRisk: "INFORM Risk — structural country crisis-risk index 0-10 (latest annual release, via World Bank Data360 / DRMKC_INFORM). Anticipatory 'where crises are likely' baseline; larger/redder = higher risk. Country-level, plotted at centroids.",
  forces: "Force posture — your bases/airfields (🛡) and watched countries (🌐, at centroid), coloured by fused threat posture (red/amber/green/grey=unknown). Set them in Preferences → Content sources. Click for the top driver.",
  milair: "Military aircraft currently broadcasting ADS-B (keyless community feed — airplanes.live / adsb.lol). ✈ rotated to heading; click for callsign/type/altitude. Coverage follows the volunteer receiver network (sparse mid-ocean) and many mil aircraft fly dark — 'what's broadcasting', not ground truth. Off by default; filter by AOR. Refreshes ~30 s.",
  ships: "Live maritime vessels (AIS, via AISStream) within ~300 km of your home location. ▲ rotated to heading; click for name/speed/course. Requires AISSTREAM_API_KEY — AIS has no keyless global feed, so unlike Mil air this shows vessels near home, not worldwide. Off by default; refreshes ~30 s.",
  enroute: "AMC en route / mobility hubs.",
  crf: "Contingency Response stations (CRG/CRW/AMOW) — the 'open the airfield' first responders.",
  airfields: "Mobility gateway airfields — major C-17/C-130-capable international fields near crisis-prone regions (AFRICOM/CENTCOM/EUCOM/INDOPACOM/SOUTHCOM), the candidate fields to open/reopen for HADR or evacuation when no US hub is close.",
  tracked: "Your home + tracked locations (from Preferences).",
  lines: "Reach line from each significant crisis to its nearest CRF (great-circle distance + nominal flight time).",
  rings: "Reach rings — the selected airframe + payload's one-way unrefueled radius around CRF nodes. Planning-grade SA only: no wind, specific cargo/fuel, AR sequencing, or diplomatic-overflight routing. Toggle Max/Light payload in the toolbar.",
  ar: "Air-refueling-extended reach ring around CRF nodes (illustrative single AR).",
  bridges: "Major AMC en route air-bridge corridors (great-circle).",
  labels: "Show/hide map labels — CRF + crisis callouts always; hub/tracked labels appear when zoomed in.",
};

// Layer toggles grouped for the collapsible "Layers" panel.
const LAYER_GROUPS: { label: string; keys: { k: LayerKey; label: string; dot?: string }[] }[] = [
  { label: "Commands", keys: [{ k: "commands", label: "Commands", dot: "#818cf8" }, { k: "iwareas", label: "I&W areas", dot: "#38bdf8" }, { k: "straits", label: "Straits", dot: "#f59e0b" }, { k: "routes", label: "My lines", dot: "#10b981" }, { k: "cues", label: "Early cues", dot: "#f97316" }] },
  { label: "Threats", keys: [
    { k: "disasters", label: "Disasters", dot: "#f87171" }, { k: "hazards", label: "Hub wx", dot: "#fbbf24" },
    { k: "tropical", label: "Tropical", dot: "#38bdf8" }, { k: "cone", label: "Cone" },
    { k: "radar", label: "Radar", dot: "#22d3ee" },
    { k: "neo", label: "NEO", dot: "#fca5a5" }, { k: "conflict", label: "Conflict", dot: "#f43f5e" },
    { k: "acled", label: "ACLED", dot: "#f87171" }, { k: "maritime", label: "Maritime", dot: "#fb7185" },
    { k: "gps", label: "GPS", dot: "#c084fc" },
    { k: "gpstests", label: "GPS tests", dot: "#a78bfa" },
    { k: "sigmets", label: "SIGMETs", dot: "#fb7185" },
    { k: "navwarn", label: "Nav warnings", dot: "#fbbf24" },
    { k: "czones", label: "Conflict zones", dot: "#ef4444" },
    { k: "overflight", label: "Overflight", dot: "#fb923c" },
    { k: "outages", label: "Outages", dot: "#f472b6" },
    { k: "launches", label: "Launches", dot: "#fde047" },
    { k: "milair", label: "Mil air", dot: "#a3e635" },
    { k: "ships", label: "Vessels", dot: "#22d3ee" },
  ] },
  { label: "Anticipatory", keys: [
    { k: "informRisk", label: "INFORM Risk", dot: "#f59e0b" },
  ] },
  { label: "Nodes", keys: [
    { k: "enroute", label: "Hubs", dot: "#34d399" }, { k: "crf", label: "CRF", dot: "#5eead4" },
    { k: "airfields", label: "Gateways", dot: "#38bdf8" }, { k: "tracked", label: "Tracked", dot: "#94a3b8" },
    { k: "forces", label: "Forces", dot: "#f87171" },
  ] },
  { label: "Reach", keys: [
    { k: "lines", label: "Reach" }, { k: "rings", label: "Rings" }, { k: "ar", label: "AR" }, { k: "bridges", label: "Bridges" },
  ] },
  { label: "Display", keys: [{ k: "labels", label: "Labels" }] },
];

// One-click view presets — a curated layer set per use case.
const ALL_KEYS: LayerKey[] = LAYER_GROUPS.flatMap((g) => g.keys.map((x) => x.k));
const preset = (onKeys: LayerKey[]): Record<LayerKey, boolean> =>
  Object.fromEntries(ALL_KEYS.map((k) => [k, onKeys.includes(k)])) as Record<LayerKey, boolean>;
const PRESETS: { name: string; desc: string; on: Record<LayerKey, boolean> }[] = [
  { name: "Standard", desc: "Balanced default — disasters, hub weather, tropical+cone, NEO, conflict/kinetic, ACLED strikes, UKMTO maritime incidents, the node network, and reach lines.", on: preset(["commands", "iwareas", "straits", "routes", "disasters", "hazards", "tropical", "cone", "neo", "conflict", "acled", "maritime", "enroute", "crf", "tracked", "lines", "labels"]) },
  { name: "HADR", desc: "Humanitarian focus — disasters, weather, tropical+cone, nodes, gateway airfields, reach lines + rings.", on: preset(["commands", "routes", "disasters", "hazards", "tropical", "cone", "enroute", "crf", "airfields", "tracked", "lines", "rings", "labels"]) },
  { name: "Contested", desc: "Conflict/EW focus — disasters, NEO, conflict density, ACLED strikes, UKMTO maritime incidents, GPS interference, FIR overflight NOTAMs, nodes, reach lines.", on: preset(["commands", "iwareas", "straits", "navwarn", "czones", "disasters", "neo", "conflict", "acled", "maritime", "gps", "gpstests", "overflight", "enroute", "crf", "tracked", "lines", "labels"]) },
  { name: "Mobility", desc: "Network/reach focus — hubs, CRF, gateway airfields, tracked, reach rings + AR + air bridges.", on: preset(["commands", "routes", "straits", "sigmets", "czones", "enroute", "crf", "airfields", "tracked", "rings", "ar", "bridges", "labels"]) },
  { name: "Force", desc: "Force-protection focus — your watched countries/bases foregrounded, with conflict, ACLED strikes, NEO advisories, disasters, and GPS interference; node/reach clutter dimmed.", on: preset(["commands", "iwareas", "straits", "forces", "conflict", "acled", "neo", "disasters", "gps", "tracked", "labels"]) },
];
interface Tracked { label: string; lat: number; lon: number; home?: boolean }
// An event the map knows about — the level panel groups and lists them
// (lib/eventGroups); the map draws them.
type Item = EventRow;
/** Everything the map hands the board's Events section (OSINT phase 4). */
export interface MapEvents {
  rows: EventRow[];
  allDisasters: DisasterEvent[];
  fetchedAt: number | null;
  loading: boolean;
  /** "N older hidden · M undated kept" under the event window, or null. */
  windowNote: string | null;
  /** The window's label ("30 d") and, when it hides anything, the door to show all. */
  windowLabel?: string;
  showAll?: () => void;
}
/** A place the map can open on the board by a click (OSINT phase 4). */
export type MapPick = RoomRef | { kind: "strait"; id: string };
/** How many drawn layers the folded inline legend names before "+N". */
const LEGEND_SHORT = 6;

export interface CrisisMapProps {
  /** The command board pane is shown (polls pause while it is hidden). */
  active?: boolean;
  /** The command of the board's ONE place (lib/osintPlace.ts). The map's
   *  command filter IS this — the map keeps no selection of its own, so it can
   *  never show one command while the board has another open. null = world. */
  boardAor?: Aor | null;
  /** A command chip, a command tag or "My AO" picks a command: the board
   *  moves its place there (null = back to the world). Absent = the chips
   *  and tags do nothing. */
  onPickAor?: (aor: Aor | null) => void;
  /** The functional command the board has open — its domain layers are
   *  turned ON (never off) when it opens (lib/functionalCommands FC_MAP_LAYERS). */
  domain?: FunctionalCommand | null;
  /** ★ commands — always get a chip, quiet or not. */
  starAors?: Aor[];
  /** The operator's own + ★ airfields, for the "near my airfields" lens. */
  myFields?: { icao: string; label: string; lat: number; lon: number; worst?: "r" | "a" | "g" | "u"; role?: "hub" | "spoke" | null; star?: boolean }[];
  /** The user's last look at the tab (ms) — events after it are marked NEW. */
  sinceMs?: number;
  /** The command board's rows — the command tags read them; the map
   *  computes no level of its own. Absent = no tags. */
  commandRows?: CommandRow[];
  /** Open a country / airfield / board page in the room (the command
   *  board's one door). Absent = popups carry no room button. */
  onOpenRoom?: (ref: RoomRef) => void;
  /** The command board's I&W boards with their declared boxes — the I&W
   *  areas layer outlines them. Absent = no areas. */
  iwBoards?: BoardAreaIn[];
  /** Rendered in a column beside the OSINT level panel (option A, phase 2):
   *  the map is a little shorter so the toolbar and the map share one sticky
   *  column. (The posture rail and the events list left the map in phase 4.) */
  column?: boolean;
  /** The board's ONE place (lib/osintPlace). "Auto · by level" draws the
   *  place's layers and the map fits to its extent (lib/mapLevel). Absent =
   *  the world. */
  place?: Place | null;
  /** The open airfield's position, when the board knows it — the extent at
   *  the airfield level. */
  fieldAt?: { lat: number; lon: number } | null;
  /** Bumps when the board's ↻ is pressed — one refresh for the page. */
  refreshTick?: number;
  /** Events go to the board (phase 4): the map keeps no list of its own. */
  onEvents?: (e: MapEvents) => void;
  /** A click on a country, strait, board box or field opens that place —
   *  true when the board took it (no popup then); false keeps the popup. */
  onPick?: (p: MapPick) => boolean;
  /** An event the board's list asks the map to show (flies + rings it). */
  focusEvent?: { id: string; lat: number; lon: number; key: number } | null;
  /** An event row the pointer is on — drawn as a ring on the map. */
  /** Linked hover from the board's lists (lib/hoverStore) — only the overlay subscribes. */
  hover?: HoverStore | null;
  /** A country row the pointer is on — outlined on the map. */
  /** The map's own pick of an event (a marker click) — the board marks the row. */
  onSelectEvent?: (id: string | null) => void;
  /** A search the board can answer by SELECTING a place (an ICAO or a
   *  country on the board) — true when it did; else the map flies to a hub. */
  onSearch?: (q: string) => boolean;
}

const EMPTY: WeatherThreats = {
  threats: [], tropical: [], disasters: [], hazards: [],
  summary: { extreme: 0, severe: 0, lifeThreatening: 0, total: 0, topEvent: null, disasters: 0, disastersRed: 0, hazardLocations: 0 },
};
const isSignificant = (d: DisasterEvent) => d.severity === "red" || d.nearLocations.length > 0 || (d.hadrScore ?? 0) >= 55;

function ZoomWatcher({ onZoom }: { onZoom: (z: number) => void }) {
  useMapEvents({ zoomend: (e) => onZoom(e.target.getZoom()) });
  return null;
}
// Flies to a target when its key changes (selection / search / fit).
function Flyer({ target }: { target: { lat: number; lon: number; zoom: number; key: number } | null }) {
  const map = useMap();
  useEffect(() => { if (target) map.flyTo([target.lat, target.lon], target.zoom, { duration: 0.7 }); }, [target?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
// Fits the place's extent when its key changes (a new place, its geometry
// landing, the Fit button). The column may have just changed width, so the
// map re-measures first.
function BoundsFitter({ target }: { target: { bounds: Bounds; key: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (!target) return;
    const id = requestAnimationFrame(() => { map.invalidateSize(); map.fitBounds(target.bounds, { padding: [12, 12], animate: true }); });
    return () => cancelAnimationFrame(id);
  }, [target?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// Re-measures the map whenever ITS box changes size. Leaflet measures only on
// a window resize, so a column that changed width (the board's layout, the
// phone fold, printing to PDF) left tiles unloaded over part of the map — the
// grey right third of the 2026-12-10 print. Print gets an explicit pass too:
// a print reflow does not always reach the observer before the page is drawn.
// A LARGE change (> 15 % either way — the layout, not a nudge) also refits the
// level's extent: the world was fitted into the map's first, smaller box and
// then sat small in a corner once the map took the full height (2026-12-10).
function SizeWatcher({ bounds }: { bounds: Bounds | null }) {
  const map = useMap();
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  useEffect(() => {
    const el = map.getContainer();
    let raf = 0;
    let last = { w: el.clientWidth, h: el.clientHeight };
    const remeasure = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => {
      map.invalidateSize({ pan: false });
      const w = el.clientWidth, h = el.clientHeight;
      const big = last.w > 0 && last.h > 0 && (Math.abs(w - last.w) / last.w > 0.15 || Math.abs(h - last.h) / last.h > 0.15);
      last = { w, h };
      if (big && boundsRef.current) map.fitBounds(boundsRef.current, { padding: [12, 12], animate: false });
    }); };
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(remeasure) : null;
    ro?.observe(el);
    const onPrint = () => map.invalidateSize({ pan: false });
    window.addEventListener("beforeprint", onPrint);
    return () => { ro?.disconnect(); cancelAnimationFrame(raf); window.removeEventListener("beforeprint", onPrint); };
  }, [map]);
  return null;
}

export default function CrisisMap({ boardAor = null, onPickAor, domain = null, starAors = [], myFields = [], sinceMs = 0, active = true, commandRows = [], onOpenRoom, iwBoards = [], column = false, place = null, fieldAt = null, refreshTick = 0, onSearch, onEvents, onPick, focusEvent = null, hover = null, onSelectEvent }: CrisisMapProps = {}) {
  const [data, setData] = useState<WeatherThreats>(EMPTY);
  const [tracked, setTracked] = useState<Tracked[]>([]);
  const [advisories, setAdvisories] = useState<TravelAdvisory[]>([]);
  const [forces, setForces] = useState<ForceAssessment[]>([]);
  const [fpSources, setFpSources] = useState<FpResponse["sources"] | null>(null);
  const [milair, setMilair] = useState<MilAc[]>([]);
  const [ships, setShips] = useState<Vessel[]>([]);
  const [airfieldCaps, setAirfieldCaps] = useState<Record<string, { lengthFt: number; surface: string; lighted: boolean; cls: string }>>({});
  type Wx = { flightCategory: FlightCategory; windKt: number | null; gustKt: number | null; visMi: number | null; ceilingFt: number | null; observedAt: string };
  const [flightCat, setFlightCat] = useState<Record<string, Wx>>({});
  // Lift at a hub vs its own recorded normal (mob:<icao>, PLAN §5 C2) — rides
  // the airfield-weather call; only fields with a series are present.
  type Lift = { today: number | null; normal: number | null; high: boolean | null; label: string };
  const [nodeLift, setNodeLift] = useState<Record<string, Lift>>({});
  const [conflict, setConflict] = useState<{ lat: number; lon: number; name: string; count: number; title?: string; url?: string; src?: "ucdp" | "reliefweb" | "liveuamap"; date?: string; country?: string }[]>([]);
  const [gpsjam, setGpsjam] = useState<{ h3: string; level: number }[]>([]);
  const [acled, setAcled] = useState<AcledEvent[]>([]);
  type UkmtoPt = { id: string; ref: string; label: string; date: string | null; time: string | null; reportedBy: string | null; lat: number | null; lon: number | null; placement: "reported" | "area" | null; area: string | null; text: string; url: string };
  const [maritime, setMaritime] = useState<UkmtoPt[]>([]);
  type InformPt = { country: string; score: number; lat: number; lon: number };
  const [informRisk, setInformRisk] = useState<InformPt[]>([]);
  type OutagePt = { country: string; level: string; sources: number; latest: number; lat: number; lon: number };
  const [outages, setOutages] = useState<OutagePt[]>([]);
  type LaunchPt = { name: string; net: string; provider: string; country: string; padName: string; lat: number; lon: number; status: string; hoursFromNow: number };
  const [launches, setLaunches] = useState<LaunchPt[]>([]);
  type FirNotam = { id: string; text: string; alert: "Warning" | "Caution" | "Default"; category: string; end?: string };
  type FirGroup = { code: string; name: string; lat: number; lon: number; worst: "Warning" | "Caution" | "Default"; count: number; notams: FirNotam[] };
  const [overflight, setOverflight] = useState<FirGroup[]>([]);
  const [gpsTests, setGpsTests] = useState<GpsArea[]>([]);
  const [countriesFc, setCountriesFc] = useState<CountryFc | null>(null);
  type StraitPt = StraitReadLite & { id: string; name: string; lat: number; lon: number; radiusKm?: number; why: string; lead: { title: string; link?: string; source?: string; pubDate?: string; modality?: string } | null };
  const [straits, setStraits] = useState<StraitPt[]>([]);
  const [straitMeta, setStraitMeta] = useState<{ marad: number | null; ukmto: number | null } | null>(null);
  const [sigmets, setSigmets] = useState<Sigmet[]>([]);
  const [sigmetGaps, setSigmetGaps] = useState(0);
  const [navWarns, setNavWarns] = useState<NavWarning[]>([]);
  const [czones, setCzones] = useState<ConflictZone[]>([]);
  const [cueReads, setCueReads] = useState<CueDetectorRead[]>([]);
  const [czMeta, setCzMeta] = useState<{ unplaced: number; faa: boolean; easa: boolean } | null>(null);
  const [lineReads, setLineReads] = useState<LineRead[] | null>(null);
  // The event time window — strikes, conflict and maritime incidents only;
  // standing conditions (NEO, storms, hazards, disasters) are never hidden.
  const [timeWindow, setTimeWindow] = useState<TimeWindowKey>(() => {
    // v2 (2026-12-10): the default moved from "all" to 30 d — with "all", two-
    // month-old UCDP rows read as today's events. The key changed so a stored
    // "all" that was only ever the old default does not stick.
    try { const v = typeof window !== "undefined" ? localStorage.getItem(WINDOW_KEY) : null; return TIME_WINDOWS.some((w) => w.key === v) ? (v as TimeWindowKey) : DEFAULT_WINDOW; } catch { return DEFAULT_WINDOW; }
  });
  useEffect(() => { try { localStorage.setItem(WINDOW_KEY, timeWindow); } catch { /* per-browser convenience only */ } }, [timeWindow]);
  const [countryPick, setCountryPick] = useState<{ props: CountryFeatureProps; aor: Aor; lat: number; lon: number } | null>(null);
  // Optional precipitation/convection radar (RainViewer) — animated loop.
  type RadarFrame = { time: number; path: string; kind: "past" | "nowcast" };
  const [radarHost, setRadarHost] = useState("");
  const [radarFrames, setRadarFrames] = useState<RadarFrame[]>([]);
  const [radarIdx, setRadarIdx] = useState(0);
  const [radarNowIdx, setRadarNowIdx] = useState(0);
  const [radarPlaying, setRadarPlaying] = useState(true);
  const [radarOpacity, setRadarOpacity] = useState(0.6);
  // Why the radar layer has nothing to draw (null = frames in hand), and the
  // tile-level judgement: RainViewer's free tier changed on 1 Jan 2026 (max
  // zoom 7, one colour scheme, nowcast withdrawn), so an index that answers
  // can still refuse the tiles. Errors are counted only until the first tile
  // loads — coverage gaps produce errors AND loads, a refusal only errors
  // (the basemap's own rule).
  const [radarReason, setRadarReason] = useState<string | null>(null);
  const [radarTilesRefused, setRadarTilesRefused] = useState(false);
  const radarTileOk = useRef(false);
  const radarTileErrors = useRef(0);
  const onRadarTileLoad = useCallback(() => { radarTileOk.current = true; setRadarTilesRefused(false); }, []);
  const onRadarTileError = useCallback(() => {
    if (radarTileOk.current) return;
    radarTileErrors.current += 1;
    if (radarTileErrors.current >= 8) setRadarTilesRefused(true);
  }, []);
  // Sources that reported "upstream down" (ok:false) — rendered as an amber
  // badge so a blank layer reads as "source down", never as "all quiet".
  const [srcDown, setSrcDown] = useState<string[]>([]);
  const markSrc = (name: string, down: boolean) =>
    setSrcDown((prev) => (down ? (prev.includes(name) ? prev : [...prev, name]) : prev.filter((x) => x !== name)));
  // Nearly every layer route gates on the Google access token in the session,
  // so an expired / tokenless session 401s ALL of them at once. Each fetch here
  // swallows a non-ok response (`r.ok ? r.json() : null`), which is right for
  // one flaky upstream and very wrong for this case: the map painted an empty
  // world with no statement that it had been refused. Catch the status and say
  // so — an empty map must never be mistaken for a quiet one.
  const [authFail, setAuthFail] = useState(false);
  const noteStatus = (status: number) => {
    if (status === 401) setAuthFail(true);
  };

  // Basemap health. `tileOk` latches true on the first tile that loads, which is
  // what separates "this provider is refusing us" from "no tiles exist for that
  // corner of the world at this zoom".
  // `styleId` is the user's PICK; `failedCount` is how many providers in that
  // style's chain have been ruled out. Kept apart so a wrong-looking map can be
  // attributed to a setting or to an outage, never ambiguously both.
  const [styleId, setStyleId] = useState<BasemapStyleId>(DEFAULT_STYLE);
  const [failedCount, setFailedCount] = useState(0);
  const tileOkRef = useRef(false);
  const tileErrors = useRef(0);
  const style = styleById(styleId);
  const basemap = providerFor(style, failedCount);
  const showLabels = wantsLabels(style, basemap);
  const onTileLoad = useCallback(() => { tileOkRef.current = true; }, []);
  const onTileError = useCallback(() => {
    if (tileOkRef.current) return; // tiles ARE arriving — coverage gaps, not refusal
    tileErrors.current += 1;
    if (tileErrors.current < TILE_FAIL_LIMIT) return;
    tileErrors.current = 0;
    setFailedCount((n) => (n + 1 < style.providers.length ? n + 1 : n));
  }, [style.providers.length]);
  // Switching style starts the health judgement over — the new chain's first
  // provider has not been tried, and carrying a previous chain's failure count
  // would silently skip it.
  const pickStyle = useCallback((id: BasemapStyleId) => {
    setStyleId(id);
    setFailedCount(0);
    tileOkRef.current = false;
    tileErrors.current = 0;
  }, []);
  const [loading, setLoading] = useState(true);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [zoom, setZoom] = useState(2);
  const [selected, setSelected] = useState<string | null>(null);
  const [flyTo, setFlyTo] = useState<{ lat: number; lon: number; zoom: number; key: number } | null>(null);
  // The command filter IS the board's place (OSINT reorganization phase 1):
  // a chip, a tag or "My AO" moves the board's place, and the board hands the
  // command back as `boardAor`. Before this the map kept its own filter
  // ("follow the board" / a chip override, remembered per user), so it could
  // show EUCOM while the table had CENTCOM open.
  const aorFilter: Aor | "ALL" = boardAor ?? "ALL";
  const pickAor = (a: Aor | "ALL") => onPickAor?.(a === "ALL" ? null : a);
  // Events lens: everything / within reach of my airfields / new since my last look.
  const [search, setSearch] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  // The legend sits inline on the map: what is drawn, always; the full key folds open.
  const [legendFull, setLegendFull] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  // "Auto" = layers by level (the default); any other name is a pinned preset.
  const [viewName, setViewName] = useState("Auto");
  // The pinned view moved to Auto this load — the notice offers it back.
  const [movedFrom, setMovedFrom] = useState<string | null>(null);
  useEffect(() => { if (viewName !== "Auto") setMovedFrom(null); }, [viewName]);
  const [milGearOpen, setMilGearOpen] = useState(false);
  const [ringsGearOpen, setRingsGearOpen] = useState(false);
  const [milMobility, setMilMobility] = useState(true);
  const [airframe, setAirframe] = useState<AirframeKey>("C-17");
  const [payload, setPayload] = useState<PayloadKey>("max");
  const [tankerOnly, setTankerOnly] = useState(false);
  const AF = AIRFRAMES[airframe];
  const reach = reachOf(AF, payload);
  // The PINNED set — what a named preset (and the toggles made on it) draws.
  const [manual, setManual] = useState<Record<LayerKey, boolean>>(() => {
    const base = { commands: true, iwareas: true, straits: true, routes: true, cues: true, sigmets: false, navwarn: false, czones: false, disasters: true, hazards: true, tropical: true, cone: true, radar: false, neo: true, conflict: true, acled: true, maritime: true, gps: false, gpstests: false, overflight: false, outages: false, launches: false, informRisk: false, forces: true, milair: false, ships: false, enroute: true, crf: true, airfields: false, tracked: true, lines: true, rings: false, ar: false, bridges: false, labels: true };
    if (typeof window !== "undefined") { try { return { ...base, ...(JSON.parse(localStorage.getItem(TOGGLE_KEY) || "{}")) }; } catch { /* ignore */ } }
    return base;
  });
  // Auto · by level: the place's layers (lib/mapLevel) with the user's own
  // toggles on top — remembered across devices, cleared by "↺ reset".
  const [autoOver, setAutoOver] = useState<Partial<Record<LayerKey, boolean>>>({});
  const placeKey = place ? `${place.aor ?? ""}|${place.country ?? ""}|${place.leaf?.kind ?? ""}:${place.leaf?.id ?? ""}` : "";
  const autoKeys = useMemo(() => autoLayers(place ?? { aor: null, country: null, leaf: null }), [placeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const isAuto = viewName === "Auto";
  const on = useMemo(() => (isAuto ? mergeLayers(autoKeys, autoOver) : manual), [isAuto, autoKeys, autoOver, manual]);
  // At the world, Auto draws a strait or a board box only once it is elevated —
  // the world view is the commands and what needs a look, not every quiet ring.
  const worldAuto = isAuto && !place?.aor && !place?.leaf;
  // A functional command opening on the board turns its domain layers ON in a
  // pinned preset (never off — the user's other toggles stand). In Auto the
  // domain IS the place, so its layers are already the level's.
  useEffect(() => {
    if (!domain || isAuto) return;
    const keys = (FC_MAP_LAYERS[domain] ?? []).filter((k): k is LayerKey => (ALL_KEYS as string[]).includes(k));
    if (keys.length) setManual((p) => ({ ...p, ...Object.fromEntries(keys.map((k) => [k, true])) }));
  }, [domain]); // eslint-disable-line react-hooks/exhaustive-deps
  // Server-sync the layer toggles so the map config follows the user across
  // devices. `didHydrate` keeps the initial (local-only) render from POSTing
  // before we've read the server copy; localStorage still saves immediately.
  const didHydrate = useRef(false);
  // A layer or preset the user picked BEFORE the server copy arrived wins —
  // the merge below must not revert a click made during a slow /api/ui-state.
  const userTouched = useRef(false);
  useEffect(() => {
    fetchUiState()
      .then((st) => {
        if (userTouched.current) return;
        const sv = st[UI_KEYS.crisisLayers];
        if (sv && typeof sv === "object" && !Array.isArray(sv)) {
          setManual((prev) => ({ ...prev, ...(sv as Partial<Record<LayerKey, boolean>>) }));
        }
        setAutoOver(sanitizeOverrides(st[UI_KEYS.crisisAutoLayers]));
        // The higher-level working state — view preset + AOR filter — used to
        // reset on every reload; restore it alongside the layer booleans.
        // "View" was the old build's unset label — it reads as Auto now.
        const vw = st[UI_KEYS.crisisView];
        // Once, a view pinned before "Auto · by level" existed is moved to Auto
        // (2026-12-10: a Mobility view pinned in the old build kept the world
        // map drawing every hub label and SIGMET). The notice offers it back.
        const migrated = !!st[UI_KEYS.crisisAutoMigrated];
        if (typeof vw === "string" && vw && vw !== "View" && vw !== "Auto") {
          if (migrated) setViewName(vw);
          else setMovedFrom(vw);
        }
        if (!migrated) patchUiState({ [UI_KEYS.crisisAutoMigrated]: true });
        // Basemap style. Validated against the known list rather than cast —
        // a stale id from an older build must fall back to the default, not
        // leave the map with no provider.
        const bm = st[UI_KEYS.crisisBasemap];
        if (typeof bm === "string" && BASEMAP_STYLES.some((s) => s.id === bm)) setStyleId(bm as BasemapStyleId);
      })
      .finally(() => { didHydrate.current = true; });
  }, []);
  useEffect(() => {
    try { localStorage.setItem(TOGGLE_KEY, JSON.stringify(manual)); } catch { /* ignore */ }
    if (didHydrate.current) patchUiState({ [UI_KEYS.crisisLayers]: manual });
  }, [manual]);
  useEffect(() => { if (didHydrate.current) patchUiState({ [UI_KEYS.crisisAutoLayers]: autoOver }); }, [autoOver]);
  // The board's ↻ refreshes the map's feeds too — one refresh for the page.
  useEffect(() => { if (refreshTick) setRefreshKey((k) => k + 1); }, [refreshTick]);
  useEffect(() => { if (didHydrate.current) patchUiState({ [UI_KEYS.crisisBasemap]: styleId }); }, [styleId]);
  useEffect(() => { if (didHydrate.current) patchUiState({ [UI_KEYS.crisisView]: viewName }); }, [viewName]);

  // "My AO" preset target — the Mission Profile's primary theater (first
  // primary AOI's COCOM, else the first declared theater). Null = no profile,
  // the preset button doesn't render.
  const [myAoAor, setMyAoAor] = useState<Aor | null>(null);
  useEffect(() => {
    fetch("/api/mission-profile")
      .then((r) => r.json())
      .then((d: { profile?: { theaters?: Aor[]; aois?: { aor: Aor; intensity: string }[] } }) => {
        const p = d?.profile;
        if (!p) return;
        const primary = (p.aois ?? []).find((a) => a.intensity === "primary")?.aor;
        const pick = primary ?? (p.theaters ?? [])[0] ?? null;
        if (pick && AORS.includes(pick)) setMyAoAor(pick);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setAuthFail(false); // re-earned each refresh cycle, so a re-login clears it
    fetch("/api/weather/threats", { signal: ctrl.signal })
      .then((r) => { noteStatus(r.status); return r.ok ? r.json() : null; })
      .then((d: WeatherThreats | null) => { setData(d && Array.isArray(d.disasters) ? d : EMPTY); setFetchedAt(Date.now()); })
      .catch(() => {})
      .finally(() => setLoading(false));
    fetch("/api/user-prefs", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      // The route answers { prefs } — reading the fields off the envelope
      // left the Tracked layer and the home marker empty for every user.
      .then((d: { prefs?: { localLat?: number; localLon?: number; localCity?: string; trackedLocations?: { label: string; lat: number; lon: number }[] } } | null) => {
        const p = d?.prefs;
        if (!p) return;
        const t: Tracked[] = [];
        if (typeof p.localLat === "number" && typeof p.localLon === "number") t.push({ label: p.localCity || "Home", lat: p.localLat, lon: p.localLon, home: true });
        for (const l of p.trackedLocations ?? []) if (typeof l.lat === "number" && typeof l.lon === "number") t.push({ label: l.label, lat: l.lat, lon: l.lon });
        setTracked(t);
      })
      .catch(() => {});
    fetch("/api/state-advisories", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { advisories?: TravelAdvisory[] } | null) => { if (Array.isArray(d?.advisories)) setAdvisories(d!.advisories); })
      .catch(() => {});
    getForceProtectionData()
      .then((d) => { if (Array.isArray(d.assessments)) setForces(d.assessments); setFpSources(d.sources ?? null); })
      .catch(() => {});
    type ConflictPt = { lat: number; lon: number; name: string; count: number; title?: string; url?: string; src?: "ucdp" | "reliefweb" | "liveuamap"; date?: string; country?: string };
    // Stale-while-revalidate: paint last-known conflict points instantly, then
    // refresh. Pairs with the route's 5-min Cache-Control so a remount/poll is
    // cheap.
    const cachedConflict = clientCache.peek<ConflictPt[]>("osint:conflict");
    if (cachedConflict) setConflict(cachedConflict);
    fetch("/api/osint/conflict", { signal: ctrl.signal })
      .then((r) => { noteStatus(r.status); return r.ok ? r.json() : null; })
      .then((d: { points?: ConflictPt[]; ok?: boolean; source?: string | null } | null) => {
        if (Array.isArray(d?.points)) { setConflict(d!.points); clientCache.set("osint:conflict", d!.points, 5 * 60 * 1000); }
        if (d) markSrc(d.source === "reliefweb" ? "ReliefWeb" : "UCDP", d.ok === false);
      })
      .catch(() => {});
    fetch("/api/osint/acled", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { events?: AcledEvent[] } | null) => { if (Array.isArray(d?.events)) setAcled(d!.events); })
      .catch(() => {});
    // Radar: an empty frame list is a dead index, not a dry sky — say so in
    // the source-down badge and on the map when the layer is on. Before this
    // the layer failed in silence: toggling Radar drew nothing and named
    // nothing (bug report 2026-10-27).
    fetch("/api/osint/radar", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : { ok: false, frames: [], reason: `HTTP ${r.status}` }))
      .then((d: { ok?: boolean; host?: string; frames?: RadarFrame[]; nowIdx?: number; reason?: string | null } | null) => {
        const frames = d?.host && Array.isArray(d.frames) ? d.frames : [];
        if (frames.length) {
          setRadarHost(d!.host!); setRadarFrames(frames);
          setRadarNowIdx(d!.nowIdx ?? 0); setRadarIdx(d!.nowIdx ?? 0);
          setRadarReason(null);
        } else {
          // An empty index drops the old loop — stale frames are not radar.
          setRadarFrames([]);
          setRadarReason(d?.reason || "no frames in the index");
        }
        markSrc("Radar", frames.length === 0);
      })
      .catch((e) => {
        // Our own abort (a refresh or unmount) is not an outage.
        if (e instanceof DOMException && e.name === "AbortError") return;
        setRadarReason("index unreachable"); markSrc("Radar", true);
      });
    return () => ctrl.abort();
  }, [refreshKey]);

  // Auto-refresh every 5 min — only while the pane is shown and the window
  // is visible (~13 feeds + one DAIP query per FIR per cycle; a hidden tab
  // used to keep all of it warm for nobody — code review 2026-10-07).
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    const id = setInterval(() => {
      if (!activeRef.current || document.visibilityState !== "visible") return;
      setRefreshKey((k) => k + 1);
    }, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  // FIR overflight NOTAMs — fetched for the watched countries (from the Forces
  // feed), so it follows the Force posture. Separate effect because it depends
  // on `forces` (loaded async by the main effect). Only the FIRs we have a
  // centroid for come back (server-resolved); empty when DAIP isn't configured.
  useEffect(() => {
    const countries = Array.from(new Set(forces.map((f) => f.country).filter(Boolean)));
    if (countries.length === 0) { setOverflight([]); return; }
    const ctrl = new AbortController();
    fetch(`/api/osint/airspace?layer=fir&countries=${encodeURIComponent(countries.join(","))}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { groups?: FirGroup[]; configured?: boolean; live?: boolean } | null) => {
        if (Array.isArray(d?.groups)) setOverflight(d!.groups);
        if (d) markSrc("DAIP airspace", d.configured === false || d.live === false);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [forces, refreshKey]);

  // Layers that feed nothing but their own drawing are fetched only while
  // they are ON (each on the 5-min cycle). Before this every one of them was
  // fetched every 5 minutes whatever the toggles said. Turning a layer off
  // clears its source-down mark — an unread source is not a down one.
  // When each layer last answered in this refresh cycle (review 2026-12-21):
  // a layer the level turns off and back on (Auto by level) keeps the data it
  // has instead of re-asking on every drill; ↻ and the 5-min cycle still re-read.
  const layerSeen = useRef(new Map<LayerKey, { at: number; tick: number; down: boolean }>());
  const layerFetch = <T,>(key: LayerKey, url: string, src: string | null, take: (d: T) => void, down: (d: T) => boolean) => {
    if (!on[key]) { if (src) markSrc(src, false); return undefined; }
    const seen = layerSeen.current.get(key);
    if (seen && seen.tick === refreshKey && Date.now() - seen.at < 5 * 60_000) { if (src) markSrc(src, seen.down); return undefined; }
    const ctrl = new AbortController();
    const tick = refreshKey;
    fetch(url, { signal: ctrl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<T>) : null))
      .then((d) => {
        if (!d) return;
        take(d);
        const isDown = down(d);
        layerSeen.current.set(key, { at: Date.now(), tick, down: isDown });
        if (src) markSrc(src, isDown);
      })
      .catch(() => {});
    return () => ctrl.abort();
  };
  useEffect(() => layerFetch<{ hexes?: { h3: string; level: number }[]; ok?: boolean }>("gps", "/api/osint/gpsjam", "GPSJam",
    (d) => { if (Array.isArray(d.hexes)) setGpsjam(d.hexes); }, (d) => d.ok === false), [on.gps, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // UKMTO maritime incidents — `ok` is false only when NEITHER door (direct
  // fetch, browser capture) has anything: that is "source down", not a quiet sea.
  useEffect(() => layerFetch<{ incidents?: UkmtoPt[]; ok?: boolean }>("maritime", "/api/osint/ukmto", "UKMTO",
    (d) => { if (Array.isArray(d.incidents)) setMaritime(d.incidents); }, (d) => d.ok === false), [on.maritime, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => layerFetch<{ points?: InformPt[] }>("informRisk", "/api/osint/inform?product=risk", null,
    (d) => { if (Array.isArray(d.points)) setInformRisk(d.points); }, () => false), [on.informRisk, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => layerFetch<{ points?: OutagePt[]; live?: boolean }>("outages", "/api/osint/outages", "IODA",
    (d) => { if (Array.isArray(d.points)) setOutages(d.points); }, (d) => d.live === false), [on.outages, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => layerFetch<{ launches?: LaunchPt[]; live?: boolean }>("launches", "/api/osint/launches", "Launch Library",
    (d) => { if (Array.isArray(d.launches)) setLaunches(d.launches); }, (d) => d.live === false), [on.launches, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => layerFetch<{ signals?: StraitPt[]; marad?: { live: boolean; count: number }; ukmto?: { live: boolean; count: number } }>("straits", "/api/markets/chokepoints", "Chokepoints",
    (d) => { if (Array.isArray(d.signals)) setStraits(d.signals.filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon))); setStraitMeta({ marad: d.marad?.live ? d.marad.count : null, ukmto: d.ukmto ? d.ukmto.count : null }); },
    (d) => !Array.isArray(d.signals)), [on.straits, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => layerFetch<{ live?: boolean; sigmets?: Sigmet[]; noGeometry?: number }>("sigmets", "/api/osint/sigmets", "AWC SIGMETs",
    (d) => { if (Array.isArray(d.sigmets)) setSigmets(d.sigmets); setSigmetGaps(d.noGeometry ?? 0); }, (d) => d.live === false), [on.sigmets, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => layerFetch<{ live?: boolean; warnings?: NavWarning[] }>("navwarn", "/api/osint/navwarnings", "NGA warnings",
    (d) => { if (Array.isArray(d.warnings)) setNavWarns(d.warnings); }, (d) => d.live === false), [on.navwarn, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Conflict zones: "down" only when NEITHER the FAA nor EASA answered; one
  // door down is named in the layer's own note.
  useEffect(() => layerFetch<{ live?: boolean; zones?: ConflictZone[]; unplaced?: number; faa?: { live: boolean }; easa?: { live: boolean } }>("czones", "/api/osint/conflict-zones", "FAA/EASA zones",
    (d) => { if (Array.isArray(d.zones)) setCzones(d.zones); setCzMeta({ unplaced: d.unplaced ?? 0, faa: !!d.faa?.live, easa: !!d.easa?.live }); }, (d) => d.live === false), [on.czones, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Early cues (lib/cueWiring) — the reads without evidence; drawn as
  // bridge lines along reached waypoints and group points at their field.
  useEffect(() => layerFetch<{ detectors?: CueDetectorRead[]; observed?: boolean }>("cues", "/api/osint/cues?map=1", "Early cues",
    (d) => { if (Array.isArray(d.detectors) && d.detectors.length) setCueReads(d.detectors); }, (d) => d.observed === false), [on.cues, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!on.routes) return;
    const ctrl = new AbortController();
    const load = () => fetch("/api/mission-lines?read=1", { signal: ctrl.signal })
      .then((r) => (r.ok || r.status === 503 ? r.json() : null))
      .then((d: { reads?: LineRead[]; lines?: unknown[] | null } | null) => { if (d) setLineReads(d.lines === null ? null : Array.isArray(d.reads) ? d.reads : []); markSrc("Lines", !d || d.lines === null); })
      .catch(() => {});
    load();
    window.addEventListener("lines:changed", load);
    return () => { ctrl.abort(); window.removeEventListener("lines:changed", load); };
  }, [on.routes, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // The country borders for the Commands layer — one fetch per page.
  useEffect(() => {
    if (!on.commands || countriesFc) return;
    let live = true;
    loadCountries().then((d) => { if (live && d) setCountriesFc(d); });
    return () => { live = false; };
  }, [on.commands, countriesFc]);

  // GPS test / interference areas (DAIP GPS_WAAS, the same 10-min-cached query
  // the SITREP reads) — fetched only while the layer is on.
  useEffect(() => {
    if (!on.gpstests) return;
    const ctrl = new AbortController();
    fetch("/api/osint/airspace?layer=gpsareas", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { areas?: GpsArea[]; configured?: boolean; live?: boolean } | null) => {
        if (Array.isArray(d?.areas)) setGpsTests(d!.areas);
        markSrc("DAIP GPS", !d || d.configured === false || d.live === false);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [on.gpstests, refreshKey]);

  // Refetch when the watched countries/bases change (Preferences save) so the
  // Forces layer updates without a full reload.
  useEffect(() => {
    const reload = () => setRefreshKey((k) => k + 1);
    window.addEventListener("force-locations:changed", reload);
    return () => window.removeEventListener("force-locations:changed", reload);
  }, []);

  // Fly to a Force Protection entry when its card is clicked in the side panel.
  useEffect(() => {
    const onFly = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; lat: number; lon: number }>).detail;
      if (d && Number.isFinite(d.lat) && Number.isFinite(d.lon) && !(d.lat === 0 && d.lon === 0)) {
        setSelected(`force-${d.id}`);
        setFlyTo({ lat: d.lat, lon: d.lon, zoom: 5, key: Date.now() });
      }
    };
    window.addEventListener("crisis-map:flyto", onFly);
    return () => window.removeEventListener("crisis-map:flyto", onFly);
  }, []);

  // Military aircraft (ADS-B) — only fetched/polled while the layer is on, since
  // it's a fast-moving global feed. ~30 s cadence matches the server cache.
  useEffect(() => {
    if (!on.milair) return;
    let cancelled = false;
    const load = () => fetch("/api/osint/aircraft-mil")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { aircraft?: MilAc[]; ok?: boolean } | null) => { if (!cancelled && Array.isArray(d?.aircraft)) { setMilair(d!.aircraft); markSrc("Mil ADS-B", d?.ok === false); } })
      .catch(() => {});
    load();
    const id = setInterval(() => { if (activeRef.current && document.visibilityState === "visible") load(); }, 30_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [on.milair]);

  // Gateway runway capability — fetched once when the Gateways layer first turns
  // on (longest open runway + surface → C-17/C-130/light, from OurAirports).
  useEffect(() => {
    if (!on.airfields || Object.keys(airfieldCaps).length > 0) return;
    let cancelled = false;
    fetch(`/api/airfield-capability?icao=${GATEWAYS.map((g) => g.icao).join(",")}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && d?.caps) setAirfieldCaps(d.caps); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [on.airfields, airfieldCaps]);

  // Live flight category (VFR/MVFR/IFR/LIFR) for the node markers (CRF / hubs /
  // gateways) — colours each marker's ring so "is this field flyable now" reads
  // at a glance, pairing with the runway-capability + NOTAM popups. Refetched on
  // the 5-min refresh; only when at least one node layer is on.
  useEffect(() => {
    if (!(on.crf || on.enroute || on.airfields)) return;
    let cancelled = false;
    const ids = Array.from(new Set([...CRF, ...ENROUTE, ...GATEWAYS].map((n) => n.icao)));
    fetch(`/api/airfield-weather?icao=${ids.join(",")}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { byIcao?: Record<string, Wx>; live?: boolean; lift?: Record<string, Lift> } | null) => {
        if (!cancelled && d?.byIcao) { setFlightCat(d.byIcao); markSrc("METAR (flight cat)", d.live === false); }
        if (!cancelled && d?.lift) setNodeLift(d.lift);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [on.crf, on.enroute, on.airfields, refreshKey]);

  // Maritime vessels (AIS) — radius-based around home (AIS has no keyless global
  // feed like ADS-B, so this is local, not worldwide). Polled only while on.
  const home = useMemo(() => tracked.find((t) => t.home) ?? null, [tracked]);
  useEffect(() => {
    if (!on.ships || !home) return;
    let cancelled = false;
    const load = () => fetch(`/api/osint/ships?lat=${home.lat}&lon=${home.lon}&radius=300`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { ships?: Vessel[]; configured?: boolean; error?: string } | null) => {
        if (cancelled) return;
        if (Array.isArray(d?.ships)) setShips(d!.ships);
        markSrc("AIS vessels", d?.configured === false || !!d?.error);
      })
      .catch(() => {});
    load();
    const id = setInterval(() => { if (activeRef.current && document.visibilityState === "visible") load(); }, 30_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [on.ships, home]);

  // Radar time-loop — advance one frame every 600 ms when the layer is on and
  // playing (only the radar tiles re-render; the browser caches frames after the
  // first loop). Pauses when the layer is off so we don't churn tiles unseen.
  useEffect(() => {
    if (!on.radar || !radarPlaying || radarFrames.length < 2) return;
    const id = setInterval(() => setRadarIdx((i) => (i + 1) % radarFrames.length), 600);
    return () => clearInterval(id);
  }, [on.radar, radarPlaying, radarFrames.length]);

  const allDisasters = useMemo(() => (Array.isArray(data.disasters) ? data.disasters : []).filter((d) => d.lat != null && d.lon != null), [data]);
  const hazards = Array.isArray(data.hazards) ? data.hazards : [];
  const tropical = (Array.isArray(data.tropical) ? data.tropical : []).filter((t) => t.lat != null && t.lon != null);
  const neoAll = useMemo(() => advisories.map((a) => ({ a, pos: countryCentroid(a.country) })).filter((x): x is { a: TravelAdvisory; pos: [number, number] } => x.pos !== null), [advisories]);

  // AOR filter (applies to items that carry an AOR).
  const passAor = (aor: Aor | null) => aorFilter === "ALL" || aor === null || aor === aorFilter;
  const myIcaos = useMemo(() => new Set(myFields.map((f) => f.icao.toUpperCase())), [myFields]);

  // The Commands overlay: a command per country (by country, the UCP rule),
  // the worst posture per watched country, and the board's own command rows.
  const postures = useMemo(() => countryPostures(forces), [forces]);
  const featureAors = useMemo(
    () => (countriesFc ? countriesFc.features.map((f) => featureAor(f.properties, roughCentroid(f.geometry))) : []),
    [countriesFc],
  );
  const commandTagList = useMemo(() => commandTags(commandRows), [commandRows]);
  // GeoJSON styles are bound at mount, so the layer is re-keyed whenever a
  // style input changes (it lives in its own pane, so a remount never lifts
  // it above the other layers).
  const overlayKey = useMemo(
    () => `${aorFilter}|${[...postures.entries()].map(([k, v]) => `${k}:${v}`).sort().join(",")}`,
    [aorFilter, postures],
  );
  const disasters = allDisasters.filter((d) => passAor(d.aor === "UNKNOWN" ? null : d.aor));
  const hazShown = hazards.filter((z) => passAor(aorFromCoords(z.lat, z.lon)));
  const neoPins = neoAll.filter((x) => passAor((x.a.aor === "UNKNOWN" ? null : x.a.aor) as Aor | null));
  const tropShown = tropical.filter((t) => passAor(aorFromCoords(t.lat as number, t.lon as number)));

  const significant = useMemo(() => disasters.filter(isSignificant).sort((a, b) => (b.hadrScore ?? 0) - (a.hadrScore ?? 0)).slice(0, 8), [disasters]);

  // Top conflict events from the UCDP feed (AOR-filtered, highest-fatality
  // first). These get promoted out of the density layer into first-class
  // crisis-list / map entries so the most significant armed-conflict
  // activity is actually visible — keyed off the Conflict toggle so it stays
  // the single master switch for kinetic data.
  const kineticId = (c: { lat: number; lon: number }) => `k-${c.lat.toFixed(2)}-${c.lon.toFixed(2)}`;
  const winH = windowHours(timeWindow);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const winNow = useMemo(() => Date.now(), [timeWindow, refreshKey, fetchedAt]);
  const conflictShown = useMemo(() => conflict.filter((c) => inWindow(c.date ?? null, winNow, winH)), [conflict, winNow, winH]);
  const kineticEvents = useMemo(
    () => [...conflictShown]
      .filter((c) => passAor(eventAor(c.lat, c.lon, c.country)))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    [conflictShown, aorFilter], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // ACLED structured strikes (AOR-filtered). Rendered as precise markers and
  // the deadliest/most-recent promoted into the crisis list as kind "strike".
  const acledShown = useMemo(
    () => acled.filter((e) => passAor(eventAor(e.lat, e.lon, e.country)) && inWindow(e.date, winNow, winH)),
    [acled, aorFilter, winNow, winH], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // UKMTO incidents with a place on the map (reported or area-placed), AOR-filtered.
  const gpsTestsShown = useMemo(
    () => gpsTests.filter((a) => passAor(aorFromCoords(a.lat, a.lon))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gpsTests, aorFilter],
  );
  const maritimeShown = useMemo(
    () => maritime.filter((m): m is UkmtoPt & { lat: number; lon: number } => m.lat != null && m.lon != null && passAor(aorFromCoords(m.lat, m.lon)) && inWindow(m.date, winNow, winH)),
    [maritime, aorFilter, winNow, winH], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const windowNote = useMemo(() => {
    if (winH == null) return null;
    const t = windowTally([...conflict.map((c) => c.date ?? null), ...(on.acled ? acled.map((e) => e.date) : []), ...(on.maritime ? maritime.map((m) => m.date) : [])], winNow, winH);
    return t.hidden || t.undated ? `${t.hidden} older hidden${t.hidden ? " (UCDP publishes 1–2 months late)" : ""}${t.undated ? ` · ${t.undated} undated kept` : ""}` : null;
  }, [conflict, acled, maritime, on.acled, on.maritime, winNow, winH]);
  const straitsShown = useMemo(() => straits.filter((x) => passAor(aorFromCoords(x.lat, x.lon)) && (!worldAuto || ["act", "threat"].includes(straitTone(x)))), [straits, aorFilter, worldAuto]); // eslint-disable-line react-hooks/exhaustive-deps
  const areas = useMemo(() => boardAreas(iwBoards).filter((a) => !worldAuto || a.level === "warning" || a.level === "alert"), [iwBoards, worldAuto]);
  const routes = useMemo(() => lineRoutes(lineReads ?? []), [lineReads]);
  const sigmetsShown = useMemo(() => sigmets.filter((x) => x.points.length && passAor(aorFromCoords(x.points[0][0], x.points[0][1]))), [sigmets, aorFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  const cueFeatures = useMemo(() => {
    const fields = new Map<string, [number, number]>();
    for (const h of HUBS) fields.set(h.icao.toUpperCase(), [h.lat, h.lon]);
    for (const g of GATEWAYS) fields.set(g.icao.toUpperCase(), [g.lat, g.lon]);
    for (const f of myFields) if (Number.isFinite(f.lat) && Number.isFinite(f.lon) && !(f.lat === 0 && f.lon === 0)) fields.set(f.icao.toUpperCase(), [f.lat, f.lon]);
    const f = cueMapFeatures(cueReads, (icao) => fields.get(icao.toUpperCase()) ?? null, (aor) => { const a = (COMMAND_TAG_ANCHOR as Record<string, { lat: number; lon: number }>)[aor]; return a ? [a.lat - 3, a.lon + 4] : null; });
    return { ...f, points: f.points.filter((p) => passAor(aorFromCoords(p.lat, p.lon))) };
  }, [cueReads, myFields, aorFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  const czShown = useMemo(() => czones.map((z) => ({ ...z, points: z.points.filter((p) => passAor(aorFromCoords(p.lat, p.lon))) })).filter((z) => z.points.length), [czones, aorFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  const navShown = useMemo(() => navWarns.filter((w) => { const p = w.shapes[0]?.points[0]; return p && passAor(aorFromCoords(p[0], p[1])); }), [navWarns, aorFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  // The events the board lists (OSINT phase 4): grouped by place there.
  // Conflict and ACLED load always and feed this whatever the layer toggles
  // say — the list is the picture, the toggles are what is drawn. UKMTO loads
  // only while its layer is on (it is on by level at a command, a strait and
  // an airfield), so maritime rows appear there.
  const items: Item[] = useMemo(() => {
    const out: Item[] = [];
    const strikes = [...acledShown].sort((a, b) => (b.fatalities - a.fatalities) || b.date.localeCompare(a.date)).slice(0, 40);
    for (const e of strikes) {
      out.push({
        id: `a-${e.id}`, kind: "strike",
        title: e.notes || `${e.subType} — ${e.location || e.country}`,
        sub: `ACLED · ${e.subType}${e.fatalities > 0 ? ` · ${e.fatalities} killed` : ""} · ${[e.location, e.country].filter(Boolean).join(", ")}${e.date ? ` · ${e.date}${ageLabel(e.date, winNow) ? ` · ${ageLabel(e.date, winNow)}` : ""}` : " · undated"}`,
        tone: conflictTone(e.date, winNow, { fatal: e.fatalities > 0, large: e.fatalities >= EVENT_LARGE_FATALITIES }), aor: eventAor(e.lat, e.lon, e.country), lat: e.lat, lon: e.lon,
        score: 130 + Math.min(e.fatalities, 50), // rank at/above NEO ordered-departure
        timeISO: e.date ? `${e.date}T00:00:00Z` : null,
        country: e.country || null, dyad: e.actors || null,
      });
    }
    const kinetic = [...conflictShown].filter((c) => passAor(eventAor(c.lat, c.lon, c.country))).sort((a, b) => b.count - a.count).slice(0, 60);
    for (const c of kinetic) {
      // Title / dyad / colour by age — pure and tested (UCDP's title is the
      // actor pair, its name the place).
      out.push({ id: kineticId(c), kind: "kinetic", aor: eventAor(c.lat, c.lon, c.country), lat: c.lat, lon: c.lon, ...conflictRowFields(c, winNow) });
    }
    for (const d of disasters) {
      if (!isSignificant(d)) continue;
      const near = d.nearLocations.length > 0;
      out.push({ id: `d-${d.id}`, kind: "disaster", title: d.title, sub: near ? `Near ${d.nearLocations.join(", ")}` : (d.country || d.type), tone: d.severity === "red" || (d.hadrScore ?? 0) >= 60 ? "red" : "amber", aor: d.aor === "UNKNOWN" ? null : d.aor, lat: d.lat as number, lon: d.lon as number, score: (d.hadrScore ?? 0) + (near ? 55 : 0), href: d.link, timeISO: d.time || null, country: d.country || null });
    }
    for (const z of hazShown) out.push({ id: `hz-${z.label}`, kind: "hazard", title: z.label, sub: z.flags.join(" · "), tone: z.severity === "severe" ? "red" : "amber", aor: aorFromCoords(z.lat, z.lon), lat: z.lat, lon: z.lon, score: z.severity === "severe" ? 75 : 45, timeISO: null, country: null });
    for (const { a, pos } of neoPins) { const evac = a.orderedDeparture || a.authorizedDeparture; if (!evac) continue; out.push({ id: `neo-${a.country}`, kind: "neo", title: a.country, sub: a.orderedDeparture ? "Ordered departure" : "Authorized departure", tone: a.orderedDeparture ? "red" : "amber", aor: a.aor === "UNKNOWN" ? null : (a.aor as Aor), lat: pos[0], lon: pos[1], score: a.orderedDeparture ? 120 : 85, href: a.link, timeISO: a.pubDate || null, country: a.country }); }
    for (const t of tropShown) out.push({ id: `t-${t.id}`, kind: "tropical", title: `${t.category} ${t.name}`, sub: `${t.intensityKt ?? "?"} kt · ${t.movement || "—"}`, tone: "sky", aor: aorFromCoords(t.lat as number, t.lon as number), lat: t.lat as number, lon: t.lon as number, score: 70, timeISO: t.lastUpdate || null, country: null });
    for (const m of maritimeShown.slice(0, 30)) {
      const act = /attack|hijack|board|seiz|explosi|strike|fired/i.test(m.label);
      out.push({ id: `ukmto-${m.id}`, kind: "maritime", title: `UKMTO ${m.ref} · ${m.label}`, sub: [m.placement === "area" ? `placed at ${m.area ?? "a named area"} — no position in the report` : (m.area ?? "reported position"), m.date ? `${m.date}${ageLabel(m.date, winNow) ? ` · ${ageLabel(m.date, winNow)}` : ""}` : "undated"].join(" · "), tone: conflictTone(m.date, winNow, { fatal: act, large: false }), aor: aorFromCoords(m.lat, m.lon), lat: m.lat, lon: m.lon, score: act ? 110 : 80, href: m.url, timeISO: m.date ? `${m.date}T00:00:00Z` : null, country: null });
    }
    return out.sort((a, b) => b.score - a.score);
  }, [disasters, hazShown, neoPins, tropShown, conflictShown, acledShown, maritimeShown, aorFilter, winNow]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hand the events to the board (its Events section groups them by place).
  const onEventsRef = useRef(onEvents);
  onEventsRef.current = onEvents;
  // The GeoJSON layer binds its click once; read the latest pick through a ref.
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  // A marker click on the map marks the row in the board's Events list.
  const onSelectRef = useRef(onSelectEvent);
  onSelectRef.current = onSelectEvent;
  useEffect(() => { onSelectRef.current?.(selected); }, [selected]);
  // The board's list asks the map to show an event.
  useEffect(() => {
    if (!focusEvent) return;
    setSelected(focusEvent.id);
    setFlyTo({ lat: focusEvent.lat, lon: focusEvent.lon, zoom: 5, key: focusEvent.key });
  }, [focusEvent?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  // Conflict and ACLED points cluster by place at low zoom (lib/eventGroups) —
  // the list groups the same events the same way.
  const cellDeg = clusterCellDeg(zoom);
  const singles = (cl: { count: number; ids: string[] }[] | null) => (cl ? new Set(cl.filter((k) => k.count === 1).map((k) => k.ids[0])) : null);
  const conflictClusters = useMemo(
    () => (cellDeg ? gridClusters(conflictShown.map((c, i) => ({ id: String(i), lat: c.lat, lon: c.lon, weight: c.count })), cellDeg) : null),
    [conflictShown, cellDeg],
  );
  const acledClusters = useMemo(
    () => (cellDeg ? gridClusters(acledShown.map((e) => ({ id: e.id, lat: e.lat, lon: e.lon, weight: e.fatalities })), cellDeg) : null),
    [acledShown, cellDeg],
  );
  const conflictSingle = useMemo(() => singles(conflictClusters), [conflictClusters]); // eslint-disable-line react-hooks/exhaustive-deps
  const acledSingle = useMemo(() => singles(acledClusters), [acledClusters]); // eslint-disable-line react-hooks/exhaustive-deps
  // A cluster's popup: zoom in, or OPEN IN EVENTS — the level panel's list,
  // scrolled to the cluster's first row (the list groups the same events by
  // place, so the row's group is where the rest of the cluster sits).
  const clusterPopup = (k: { bounds: Bounds; count: number }, head: string, sub: string, rowIds: string[]) => (
    <Popup>
      <div className="text-[12px] font-mono leading-tight max-w-[220px]" data-cluster-popup>
        <div className="font-bold text-sm">{head}</div>
        <div className="text-slate-600 mb-1.5">{sub}</div>
        <div className="flex gap-1.5 flex-wrap">
          <button type="button" onClick={() => setFitTarget({ bounds: k.bounds, key: Date.now() })} className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border border-slate-400 text-slate-700">Zoom in</button>
          {onSelectRef.current && (
            <button type="button" data-open-in-events onClick={() => {
              const id = rowIds.find(Boolean) ?? null;
              onSelectRef.current?.(id);
              setTimeout(() => {
                const el = (id && document.getElementById(`ev-row-${id}`)) || document.querySelector<HTMLElement>("[data-events]");
                el?.scrollIntoView({ behavior: "smooth", block: "center" });
              }, 60);
            }} className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border border-sky-600 text-sky-700">Open in Events →</button>
          )}
        </div>
      </div>
    </Popup>
  );
  useEffect(() => {
    onEventsRef.current?.({
      rows: items, allDisasters, fetchedAt, loading, windowNote,
      windowLabel: TIME_WINDOWS.find((w) => w.key === timeWindow)?.label ?? timeWindow,
      showAll: timeWindow !== "all" && windowNote && /^[1-9]/.test(windowNote) ? () => setTimeWindow("all") : undefined,
    });
  }, [items, allDisasters, fetchedAt, loading, windowNote, timeWindow]);

  // Mil aircraft after the AOR + mobility-only filters (shared by markers + count).
  const milShown = useMemo(
    () => milair.filter((m) => (aorFilter === "ALL" || aorFromCoords(m.lat, m.lon) === aorFilter)
      && (tankerOnly ? isTankerType(m.type) : (!milMobility || isMobilityType(m.type)))),
    [milair, aorFilter, milMobility, tankerOnly],
  );
  // Aircraft↔watch correlation: which shown aircraft are within ~400 km of a
  // watched country/base, and how many sit near each watched entry.
  const WATCH_NEAR_KM = 400;
  const milNearWatch = useMemo(() => {
    const s = new Set<string>();
    if (forces.length === 0 || milShown.length === 0) return s;
    for (const a of milShown) {
      if (forces.some((f) => !(f.lat === 0 && f.lon === 0) && km(f.lat, f.lon, a.lat, a.lon) <= WATCH_NEAR_KM)) s.add(a.hex);
    }
    return s;
  }, [forces, milShown]);
  const shipShown = useMemo(
    () => ships.filter((s) => aorFilter === "ALL" || aorFromCoords(s.lat, s.lon) === aorFilter),
    [ships, aorFilter],
  );
  const milNearForce = useMemo(() => {
    const m: Record<string, number> = {};
    if (milShown.length === 0) return m;
    for (const f of forces) {
      if (f.lat === 0 && f.lon === 0) continue;
      m[f.id] = milShown.filter((a) => km(f.lat, f.lon, a.lat, a.lon) <= WATCH_NEAR_KM).length;
    }
    return m;
  }, [forces, milShown]);
  // Scroll the list to the selected row.
  useEffect(() => { if (selected) document.getElementById(`row-${selected}`)?.scrollIntoView({ block: "nearest" }); }, [selected]);

  // The map used to compute its own AOR-level "convergence" here. It is gone:
  // the cross-surface convergence join (lib/convergence) feeds the command
  // board's primer, grouped by SUBJECT across feeds / I&W / disasters /
  // posture / SITREP — strictly more useful than "some combatant command has
  // two signal kinds", and two surfaces computing different things under one
  // word, a few hundred pixels apart, was a cohesion defect (docs/REVIEW.md §4.3).

  // Precompute GPSJam hex boundaries once (cellToBoundary → [lat,lng] verts).
  const gpsPolys = useMemo(
    () => gpsjam.map((g) => { try { return { poly: cellToBoundary(g.h3) as [number, number][], level: g.level }; } catch { return null; } })
      .filter((x): x is { poly: [number, number][]; level: number } => x !== null),
    [gpsjam],
  );

  const toggle = (k: LayerKey) => {
    userTouched.current = true;
    if (isAuto) setAutoOver((o) => toggleOverride(autoKeys, o, k));
    else setManual((p) => ({ ...p, [k]: !p[k] }));
  };
  const applyPreset = (layers: Record<LayerKey, boolean>, name: string) => { userTouched.current = true; setManual(layers); setViewName(name); setViewMenuOpen(false); };
  const applyAuto = (reset = false) => { userTouched.current = true; setViewName("Auto"); if (reset) setAutoOver({}); setViewMenuOpen(false); };
  const overrideCount = Object.keys(autoOver).length;
  const drawnKeys = LAYER_GROUPS.flatMap((g) => g.keys).filter((x) => on[x.k] && x.k !== "labels" && x.k !== "cone");
  const showNodeLabels = on.labels && zoom >= 4;
  const pick = (id: string, lat: number, lon: number, z = 4) => { setSelected(id); setFlyTo({ lat, lon, zoom: z, key: Date.now() }); };

  // Fit to the place (lib/mapLevel): hand-set command extents, a country's
  // own box with a minimum span, ~16° around a field, a strait, a board's box.
  // Re-fits only when the extent CHANGES (a new place, the country's geometry
  // landing) or Fit is pressed — a data refresh never moves a map you panned.
  const countryGeomBounds = useMemo((): Bounds | null => {
    if (!place?.country || !countriesFc) return null;
    const want = normalizeCountryName(place.country).toLowerCase();
    const f = countriesFc.features.find((x) => [x.properties.name, x.properties.admin].some((n) => n && normalizeCountryName(n).toLowerCase() === want));
    return f ? geometryBounds(f.geometry) : null;
  }, [place?.country, countriesFc]);
  const boardBox = place?.leaf?.kind === "board" ? iwBoards.find((b) => b.problemId === place.leaf!.id)?.bbox ?? null : null;
  const extent = useMemo((): Bounds => (place ? levelBounds(place, {
    fieldAt, countryBounds: countryGeomBounds, countryCentroid: place.country ? countryCentroid(place.country) : null, boardBox,
  }) : WORLD_BOUNDS), [placeKey, fieldAt?.lat, fieldAt?.lon, countryGeomBounds, boardBox?.latMin, boardBox?.latMax, boardBox?.lonMin, boardBox?.lonMax]); // eslint-disable-line react-hooks/exhaustive-deps
  const extentKey = JSON.stringify(extent);
  const [fitTarget, setFitTarget] = useState<{ bounds: Bounds; key: number } | null>(null);
  useEffect(() => { setFitTarget({ bounds: extent, key: Date.now() }); }, [extentKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const refit = () => setFitTarget({ bounds: extent, key: Date.now() });

  // Close the toolbar popovers (View / Layers / Legend) on an OUTSIDE click —
  // decided by DOM containment, never by stopPropagation. The first cut put
  // `onMouseDown={e => e.stopPropagation()}` on each wrapper and listened on
  // `document`; under the App Router React hydrates the whole document, so
  // its delegated listener and this one sit on the SAME node and
  // stopPropagation cannot keep the event from the other. Every mousedown
  // inside a menu closed it before the click landed: the View presets and
  // every chip in the Layers popover "did nothing" (bug report 2026-10-27,
  // reproduced in headless Chromium). Same rule as DocList / EmailCard /
  // ZonePin: `ref.contains(target)`.
  const viewWrapRef = useRef<HTMLDivElement>(null);
  const layersWrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!layersOpen && !viewMenuOpen) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (t && [viewWrapRef, layersWrapRef].some((r) => r.current?.contains(t))) return;
      setLayersOpen(false); setViewMenuOpen(false);
    };
    // Esc closes an open popover and stops there — the board's own Esc
    // (up a level) skips a key already handled (defaultPrevented).
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setLayersOpen(false); setViewMenuOpen(false); } };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", onKey, true); };
  }, [layersOpen, viewMenuOpen]);

  const doSearch = () => {
    const raw = search.trim();
    if (!raw) return;
    // A field or country the board holds is SELECTED (the level changes); only
    // a name the board does not hold just flies the map.
    if (onSearch?.(raw)) { setSearch(""); return; }
    const q = raw.toUpperCase();
    const h = HUBS.find((x) => x.icao === q || x.name.toUpperCase().includes(q));
    if (h) setFlyTo({ lat: h.lat, lon: h.lon, zoom: 6, key: Date.now() });
  };

  const layerCount: Partial<Record<LayerKey, number>> = {
    disasters: disasters.length, hazards: hazShown.length, tropical: tropShown.length,
    neo: neoPins.length, conflict: conflictShown.length || undefined, acled: acledShown.length || undefined, maritime: maritimeShown.length || undefined, gps: gpsjam.length || undefined,
    overflight: (on.overflight && overflight.length) || undefined,
    gpstests: (on.gpstests && gpsTestsShown.length) || undefined,
    iwareas: areas.length || undefined, straits: (on.straits && straitsShown.length) || undefined, routes: (on.routes && routes.length) || undefined,
    sigmets: (on.sigmets && sigmetsShown.length) || undefined, navwarn: (on.navwarn && navShown.length) || undefined, czones: (on.czones && czShown.length) || undefined,
    outages: outages.length || undefined, launches: launches.length || undefined,
    forces: forces.length || undefined, milair: (on.milair && milShown.length) || undefined, ships: (on.ships && shipShown.length) || undefined,
    enroute: ENROUTE.length, crf: CRF.length, tracked: tracked.length,
  };
  const activeCount = Object.values(on).filter(Boolean).length;

  const chip = (k: LayerKey, label: string, n?: number, dot?: string) => {
    const zero = typeof n === "number" && n === 0; // dim layers with nothing to show
    return (
      <button onClick={() => toggle(k)} aria-pressed={on[k]} data-layer={k} title={LAYER_DESC[k] + (isAuto ? (k in autoOver ? " — your own toggle (↺ reset in View)" : autoKeys.includes(k) ? " — on by level (Auto)" : "") : "")} className={`flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border transition-all ${on[k] ? "border-sky-500/50 bg-sky-500/15 text-sky-200" : `bg-slate-800/80 text-slate-400 border-slate-700 hover:text-slate-200${zero ? " opacity-45" : ""}`}`}>
        {dot && <span style={{ color: dot }}>●</span>}{label}{typeof n === "number" && n > 0 ? ` ${n}` : ""}
        {isAuto && autoKeys.includes(k) && !(k in autoOver) && <span className="text-[7px] font-mono text-emerald-400/80 normal-case tracking-normal">auto</span>}
        {isAuto && k in autoOver && <span className="text-[7px] font-mono text-violet-300/90 normal-case tracking-normal">yours</span>}
      </button>
    );
  };
  const toneText = (t: Item["tone"]) => (t === "red" ? "text-red-400" : t === "sky" ? "text-sky-400" : "text-amber-400");

  // Flight-category line for a node popup (null when unknown/missing).
  const wxLine = (icao: string) => {
    const w = flightCat[icao];
    if (!w || !CAT_COLOR[w.flightCategory]) return null;
    const bits = [w.visMi != null ? `vis ${w.visMi}mi` : "", w.ceilingFt != null ? `ceil ${w.ceilingFt}ft` : "", w.gustKt != null ? `G${w.gustKt}kt` : ""].filter(Boolean).join(" · ");
    return <div style={{ color: CAT_COLOR[w.flightCategory] }}>Wx: {w.flightCategory}{bits ? ` · ${bits}` : ""}</div>;
  };
  // One Track button for every node/posture popup — opens the shared picker
  // (TabShell mounts it) with the field or country already resolved.
  const trackBtn = (prefill: TrackPrefill | null, label = "Track…") =>
    prefill ? (
      <button type="button" onClick={() => openTrackPicker(prefill)} className="mt-1 text-[9px] font-bold uppercase tracking-wider text-emerald-700 border border-emerald-600/40 rounded px-1.5 py-px hover:bg-emerald-500/10">{label}</button>
    ) : null;
  // The room door for a popup — the same page the command board opens.
  const roomBtn = (ref: RoomRef | null, label = "Open room →") =>
    ref && onOpenRoom ? (
      <button type="button" onClick={() => onOpenRoom(ref)} className="mt-1 mr-1 text-[9px] font-bold uppercase tracking-wider text-sky-700 border border-sky-600/40 rounded px-1.5 py-px hover:bg-sky-500/10">{label}</button>
    ) : null;
  // Lift line for a node popup — today's mobility aircraft within 600 km vs
  // the field's own recorded normal; absent when the field has no series.
  const liftLine = (icao: string) => {
    const l = nodeLift[icao];
    if (!l || l.today == null) return null;
    return <div className={l.high ? "text-amber-700" : "text-slate-600"}>Lift: {l.label}</div>;
  };

  return (
    <div className={fullscreen ? "fixed inset-0 z-[60] bg-slate-950 p-3 flex flex-col gap-2 overflow-auto" : "space-y-2"}>
      {/* Toolbar: view presets + controls (layer toggles collapse into Layers) */}
      <div className="flex flex-wrap items-center gap-1.5 text-[10px] relative z-[20]">
        <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500">View</span>
        {/* View preset dropdown */}
        <div className="relative" ref={viewWrapRef}>
          <button onClick={() => { setViewMenuOpen((v) => !v); setLayersOpen(false); }} aria-expanded={viewMenuOpen} data-view={isAuto ? "auto" : viewName} title={isAuto ? "Auto — the layers follow the level you are looking at; pick a preset to pin a set" : "A pinned preset — pick Auto to let the layers follow the level"} className="px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border border-slate-700 text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300 transition-all">{isAuto ? `Auto · ${autoName(place ?? { aor: null, country: null, leaf: null })}${overrideCount ? ` +${overrideCount}` : ""}` : viewName} ▾</button>
          {viewMenuOpen && (
            <div className="absolute left-0 top-full mt-1 z-[55] w-52 bg-slate-900/95 backdrop-blur border border-slate-700 rounded-lg p-1 shadow-2xl">
              <button onClick={() => applyAuto(false)} title="The layers follow the level: the world, a command, a country, an airfield, a strait, a board" className={`block w-full text-left px-2.5 py-1.5 rounded text-[11px] font-bold uppercase tracking-wider hover:bg-emerald-500/15 hover:text-emerald-100 ${isAuto ? "text-emerald-200" : "text-emerald-300"}`}>
                {isAuto ? "✓ " : ""}Auto · by level<span className="block text-[9px] text-slate-500 normal-case font-normal tracking-normal">the layers follow where you are{overrideCount ? ` · ${overrideCount} of your own toggles` : ""}</span>
              </button>
              {isAuto && overrideCount > 0 && (
                <button onClick={() => applyAuto(true)} title="Drop your own toggles — draw exactly the level's layers" className="block w-full text-left px-2.5 py-1 rounded text-[10px] text-slate-400 hover:bg-slate-800 hover:text-slate-200">↺ reset my toggles ({overrideCount})</button>
              )}
              <div className="my-1 border-t border-slate-800" />
              {myAoAor && (
                <button
                  onClick={() => {
                    // Mission-Profile view: force-protection lens + the access
                    // degraders (overflight/GPS), narrowed to your primary theater.
                    applyPreset(preset(["forces", "conflict", "acled", "neo", "disasters", "gps", "overflight", "enroute", "crf", "tracked", "labels"]), "My AO");
                    pickAor(myAoAor);
                  }}
                  title={`Your primary AOI theater (${myAoAor}) — forces, conflict, NEO, airspace/GPS access degraders`}
                  className="block w-full text-left px-2.5 py-1.5 rounded text-[11px] font-bold uppercase tracking-wider text-emerald-300 hover:bg-emerald-500/15 hover:text-emerald-100"
                >
                  ⌂ My AO<span className="block text-[9px] text-slate-500 normal-case font-normal tracking-normal">Mission Profile · {myAoAor}</span>
                </button>
              )}
              {PRESETS.map((pz) => (
                <button key={pz.name} onClick={() => applyPreset(pz.on, pz.name)} title={pz.desc} className="block w-full text-left px-2.5 py-1.5 rounded text-[11px] font-bold uppercase tracking-wider text-slate-300 hover:bg-violet-500/15 hover:text-violet-100">
                  {pz.name}<span className="block text-[9px] text-slate-500 normal-case font-normal tracking-normal">{pz.desc.split("—")[0].trim()}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {/* Layers popover (overlays the map; contextual ⚙ for Mil air + Rings) */}
        <div className="relative" ref={layersWrapRef}>
          <button onClick={() => { setLayersOpen((v) => !v); setViewMenuOpen(false); }} aria-expanded={layersOpen} title="Map layers" className={`px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border transition-all ${layersOpen ? "border-sky-500/50 bg-sky-500/15 text-sky-200" : "border-slate-700 text-slate-400 hover:text-slate-200"}`}>⚙ Layers <span className="text-slate-500">({activeCount})</span></button>
          {layersOpen && (
            <div className="absolute left-0 top-full mt-1 z-[55] w-[min(580px,calc(100vw-2.5rem))] max-h-[62vh] overflow-auto bg-slate-900/95 backdrop-blur border border-slate-700 rounded-lg p-3 shadow-2xl">
              <div className="flex items-center mb-2">
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-300">Layers</span>
                <span className="text-[9px] text-slate-500 ml-2 font-mono">{activeCount} on</span>
                <button onClick={() => setLayersOpen(false)} aria-label="Close" className="ml-auto w-7 h-7 rounded-md inline-flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800"><CloseIcon size={14} /></button>
              </div>

              {/* Basemap style. Above the data toggles because it is a different
                  kind of choice — what the world looks like, not what is drawn
                  on it. All three are keyless (see lib/basemaps). */}
              <div className="mb-3 pb-3 border-b border-slate-800">
                <div className="flex items-center gap-1.5 mb-1.5">
                  <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500">Basemap</span>
                  {failedCount > 0 && (
                    <span
                      className="text-[9px] font-mono text-sky-300"
                      title={`${style.providers[0].name} would not serve tiles, so this style fell back to ${basemap.name}. Data layers are unaffected.`}
                    >
                      · {basemap.name} (fallback)
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {BASEMAP_STYLES.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => pickStyle(s.id)}
                      title={s.hint}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border transition-all ${
                        s.id === styleId
                          ? "border-sky-500/50 bg-sky-500/15 text-sky-200"
                          : "border-slate-700 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                <p className="text-[9px] text-slate-600 mt-1.5 leading-snug">{style.hint}</p>
              </div>
              {LAYER_GROUPS.map((g) => (
                <div key={g.label} className="mb-2.5">
                  <div className="text-[9px] font-bold uppercase tracking-widest text-slate-500 mb-1">{g.label}</div>
                  <div className="flex flex-wrap gap-1 items-center">
                    {g.keys.map((it) => (
                      <Fragment key={it.k}>
                        {chip(it.k, it.label, layerCount[it.k], it.dot)}
                        {it.k === "milair" && on.milair && (
                          <button onClick={() => setMilGearOpen((v) => !v)} title="Mil-air filters (mobility / tankers)" className={`px-1.5 py-1 rounded-md text-[10px] border transition-all ${milGearOpen ? "border-sky-500/50 bg-sky-500/15 text-sky-200" : "border-slate-700 text-slate-400 hover:text-slate-200"}`}>⚙</button>
                        )}
                        {it.k === "rings" && on.rings && (
                          <button onClick={() => setRingsGearOpen((v) => !v)} title="Reach-ring airframe & payload" className={`px-1.5 py-1 rounded-md text-[10px] border transition-all ${ringsGearOpen ? "border-sky-500/50 bg-sky-500/15 text-sky-200" : "border-slate-700 text-slate-400 hover:text-slate-200"}`}>⚙</button>
                        )}
                      </Fragment>
                    ))}
                  </div>
                  {/* Contextual Mil-air filters (only when Mil air is on) */}
                  {g.label === "Threats" && on.milair && milGearOpen && (
                    <div className="mt-1.5 ml-2 pl-2.5 border-l-2 border-slate-700/70 flex flex-wrap items-center gap-1.5">
                      <span className="text-[8px] uppercase tracking-wider text-slate-500">Mil air</span>
                      <button onClick={() => setMilMobility((v) => !v)} disabled={tankerOnly} title="Show only mobility/tanker airframes vs all military aircraft" className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border transition-all disabled:opacity-40 ${milMobility ? "border-sky-500/50 bg-sky-500/15 text-sky-200" : "border-slate-700 text-slate-400 hover:text-slate-200"}`}>✈ {milMobility ? "Mobility only" : "All mil"}</button>
                      <button onClick={() => setTankerOnly((v) => !v)} title="Show only aerial-refueling tankers — where's the gas for a reach problem" className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border transition-all ${tankerOnly ? "border-sky-500/50 bg-sky-500/15 text-sky-200" : "border-slate-700 text-slate-400 hover:text-slate-200"}`}>⛽ Tankers</button>
                      {!milMobility && zoom < 4 && <span className="text-[9px] text-slate-500 font-mono">zoom in for all-mil</span>}
                    </div>
                  )}
                  {/* Contextual reach-ring airframe + payload (only when Rings is on) */}
                  {g.label === "Reach" && on.rings && ringsGearOpen && (
                    <div className="mt-1.5 ml-2 pl-2.5 border-l-2 border-slate-700/70 flex flex-wrap items-center gap-1.5">
                      <span className="text-[8px] uppercase tracking-wider text-slate-500">Airframe</span>
                      <div className="flex items-center gap-0.5 rounded-md border border-slate-700 p-0.5">
                        {(Object.keys(AIRFRAMES) as AirframeKey[]).map((k) => (
                          <button key={k} onClick={() => setAirframe(k)} title={`${k} reach ring`} className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold transition-all border ${airframe === k ? "border-sky-500/50 bg-sky-500/15 text-sky-200" : "border-transparent text-slate-400 hover:text-slate-200"}`}>{k}</button>
                        ))}
                      </div>
                      <span className="text-[8px] uppercase tracking-wider text-slate-500">Payload</span>
                      <div className="flex items-center gap-0.5 rounded-md border border-slate-700 p-0.5" title="Reach ring at max payload vs light/ferry load">
                        {(["max", "light"] as PayloadKey[]).map((p) => (
                          <button key={p} onClick={() => setPayload(p)} className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold transition-all border ${payload === p ? "border-sky-500/50 bg-sky-500/15 text-sky-200" : "border-transparent text-slate-400 hover:text-slate-200"}`}>{p === "max" ? "Max" : "Light"}</button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
        <label className="flex items-center gap-1 text-[8px] font-bold uppercase tracking-wider text-slate-600" title="Event time window — filters strikes, conflict events and maritime incidents by when they happened. Standing conditions (NEO, storms, hazards, disasters, chokepoint reads) are never hidden, and an undated event is always kept.">
          Events
          <select value={timeWindow} onChange={(e) => setTimeWindow(e.target.value as TimeWindowKey)} className="bg-slate-800/80 border border-slate-700 rounded-md px-1 py-0.5 text-[10px] font-mono text-slate-300 normal-case tracking-normal">
            {TIME_WINDOWS.map((w) => <option key={w.key} value={w.key}>{w.label}</option>)}
          </select>
          {windowNote && <span className="font-mono normal-case tracking-normal text-slate-500">{windowNote}</span>}
        </label>
        <input value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") doSearch(); }} placeholder="ICAO / country…" title="Open a field or country on the board (Enter) — a name the board does not hold flies the map to an AMC hub" className="w-24 bg-slate-800/80 border border-slate-700 rounded-md px-1.5 py-1 text-[10px] text-slate-300 placeholder-slate-600 outline-none focus:border-slate-500" />
        <button onClick={refit} title="Fit the map back to where you are on the board" className="px-2 py-1 rounded-md text-[10px] font-bold uppercase border border-slate-700 text-slate-400 hover:text-slate-200">Fit</button>
        <button onClick={() => setFullscreen((v) => !v)} title="Toggle fullscreen" className="px-2 py-1 rounded-md text-[10px] font-bold uppercase border border-slate-700 text-slate-400 hover:text-slate-200">{fullscreen ? "Exit" : "Full"}</button>
        <span className="flex-1" />
        {failedCount > 0 && (
          <span
            className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border bg-sky-500/10 text-sky-300 border-sky-500/40"
            title={`${style.providers[0].name} would not serve tiles for the "${style.label}" basemap, so it fell back to ${basemap.name}. Only the background imagery changed — every data layer is unaffected.`}
          >
            basemap: {basemap.name}
          </span>
        )}
        {authFail && (
          <a
            href="/login"
            className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border bg-red-500/10 text-red-300 border-red-500/45 hover:bg-red-500/20"
            title="The map's data routes returned 401 — this session has no valid Google token, so every layer is being refused. The map is empty because it was denied, not because the world is quiet."
          >
            ⛔ signed out — sign in again
          </a>
        )}
        {srcDown.length > 0 && (
          <span
            className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border bg-amber-500/10 text-amber-400 border-amber-500/40"
            title={`${srcDown.join(", ")} unreachable — those layers are missing data, not reporting "all quiet"`}
          >
            ⚠ source down: {srcDown.join(", ")}
          </span>
        )}
        <span className="text-slate-500 font-mono">{loading ? "loading…" : fetchedAt ? `updated ${Math.max(0, Math.round((Date.now() - fetchedAt) / 1000))}s ago` : "GDACS·USGS·NWS·NHC"}</span>
      </div>

      {movedFrom && (
        <div className="flex items-center gap-2 flex-wrap rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-[11px] text-sky-100" data-auto-moved>
          <span className="min-w-0">The map now follows the level you are on (<b>Auto</b>). Your <b>{movedFrom}</b> view is under View ▾ whenever you want it.</span>
          <span className="flex-1" />
          <button onClick={() => { userTouched.current = true; setViewName(movedFrom); setMovedFrom(null); }} className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border border-sky-400/60 text-sky-200 hover:bg-sky-500/20 whitespace-nowrap">↶ Back to {movedFrom}</button>
          <button onClick={() => setMovedFrom(null)} aria-label="Dismiss" className="text-slate-400 hover:text-slate-200">✕</button>
        </div>
      )}

      {/* Map + Force Protection side panel. On mobile the panel (2nd child) comes
          FIRST via col-reverse — "what I'm watching" above the map; on desktop
          it's a normal row (map left, panel right). */}
      <div className={`flex gap-2 ${column && !fullscreen ? "flex-col" : "flex-col-reverse lg:flex-row"} ${fullscreen ? "flex-1 min-h-0" : ""}`}>
        <div className={`relative bg-slate-900/60 border border-slate-800 rounded-xl overflow-hidden ${column && !fullscreen ? "flex-none" : "flex-1"} ${fullscreen ? "min-h-0" : column ? "h-[300px] sm:h-[46vh] sm:min-h-[360px] xl:h-[calc(100dvh-12rem)] xl:min-h-[420px]" : "h-[58vh] min-h-[360px] lg:h-[600px]"}`} style={{ isolation: "isolate", zIndex: 0 }}>
          <MapContainer center={[25, 10]} zoom={2} zoomSnap={0.25} zoomDelta={0.5} worldCopyJump style={{ height: "100%", width: "100%", background: "#020617" }} scrollWheelZoom>
            <TileLayer
              key={basemap.id}
              url={basemap.url}
              attribution={basemap.attribution}
              maxZoom={basemap.maxZoom}
              className={basemap.darken ? DARKEN_CLASS : undefined}
              eventHandlers={{ load: onTileLoad, tileerror: onTileError }}
            />
            {/* Imagery carries no place names, which makes a threat map much
                harder to read — lay Esri's reference boundaries/labels over it.
                Not health-checked: if it fails you lose labels, not the map. */}
            {showLabels && (
              <TileLayer
                key={ESRI_REFERENCE_OVERLAY.id}
                url={ESRI_REFERENCE_OVERLAY.url}
                maxZoom={ESRI_REFERENCE_OVERLAY.maxZoom}
                zIndex={3}
              />
            )}
            {/* RainViewer serves radar tiles to zoom 7 on the free tier (since
                2026-01-01); deeper zooms upscale the zoom-7 tile instead of
                requesting one the host refuses. The `path` is used exactly as
                the index returned it, never rebuilt from the timestamp. */}
            {on.radar && radarFrames.map((f, i) => (
              <TileLayer
                key={f.path}
                url={`${radarHost}${f.path}/256/{z}/{x}/{y}/2/1_1.png`}
                opacity={i === radarIdx ? radarOpacity : 0}
                zIndex={5}
                maxNativeZoom={7}
                updateWhenZooming={false}
                attribution={i === 0 ? "radar &copy; RainViewer" : undefined}
                eventHandlers={i === radarNowIdx ? { load: onRadarTileLoad, tileload: onRadarTileLoad, tileerror: onRadarTileError } : undefined}
              />
            ))}
            <ZoomWatcher onZoom={setZoom} />
            <Flyer target={flyTo} />
            <SizeWatcher bounds={fitTarget?.bounds ?? null} />
            <BoundsFitter target={fitTarget} />

            {/* Combatant commands — a pane under every other vector layer
                (overlayPane is 400) so posture tints never cover a marker. */}
            {on.commands && countriesFc && (
              <Pane name="commands" style={{ zIndex: 350 }}>
                <GeoJSON
                  key={overlayKey}
                  data={countriesFc as unknown as GeoJSON.FeatureCollection}
                  style={(feat) => {
                    const i = countriesFc.features.indexOf(feat as unknown as CountryFc["features"][number]);
                    const props = (feat?.properties ?? {}) as CountryFeatureProps;
                    const aor = i >= 0 ? featureAors[i] : featureAor(props);
                    return countryStyle(aor, postureFor(props, postures), aorFilter);
                  }}
                  onEachFeature={(feat, layer) => {
                    layer.on("click", (e: L.LeafletMouseEvent) => {
                      const props = feat.properties as CountryFeatureProps;
                      // Click = pick: a country the board holds opens its page;
                      // anything else keeps the popup (posture + Track).
                      if (onPickRef.current?.({ kind: "country", id: props.admin || props.name })) return;
                      const i = countriesFc.features.indexOf(feat as unknown as CountryFc["features"][number]);
                      setCountryPick({ props, aor: i >= 0 ? featureAors[i] : featureAor(props), lat: e.latlng.lat, lon: e.latlng.lng });
                    });
                  }}
                />
              </Pane>
            )}
            {hover && <HoverMarks store={hover} countriesFc={countriesFc} />}
            {on.commands && countryPick && (() => {
              const posture = postureFor(countryPick.props, postures);
              const name = countryPick.props.admin || countryPick.props.name;
              return (
                <Popup position={[countryPick.lat, countryPick.lon]} eventHandlers={{ remove: () => setCountryPick(null) }}>
                  <div className="text-[12px] font-mono leading-tight max-w-[240px]">
                    <div className="font-bold text-sm">{name}</div>
                    <div className="text-slate-600">{countryPick.aor === "UNKNOWN" ? "no combatant command" : AOR_LABELS[countryPick.aor]}</div>
                    <div style={{ color: posture ? SEVERITY_DOT[posture] : "#64748b" }}>
                      {posture ? `Posture ${posture.toUpperCase()} (worst of the country and its bases)` : "Not in the posture watch — UNKNOWN, not clear"}
                    </div>
                    {roomBtn({ kind: "country", id: name })}
                    {!posture && trackBtn({ kind: "country", country: name })}
                  </div>
                </Popup>
              );
            })()}
            {on.commands && commandTagList.map((t) => (
              <Marker
                key={`tag-${t.aor}`}
                position={[t.lat, t.lon]}
                icon={tagIcon(t, aorFilter !== "ALL" && aorFilter !== t.aor, zoom < 2.5)}
                zIndexOffset={-1000}
                title={`${AOR_LABELS[t.aor]} — ${t.why || `${t.iw} · ${t.posture} · ${t.demand}`}. Click to focus the command.`}
                eventHandlers={{ click: () => pickAor(aorFilter === t.aor ? "ALL" : t.aor) }}
              />
            ))}

            {/* I&W board areas — outline only, so they never hide what is inside. */}
            {on.iwareas && areas.map((a) => (
              <Rectangle key={`iw-${a.problemId}`} bounds={a.bounds} pathOptions={{ color: a.color, weight: a.weight, opacity: 0.8, fillOpacity: a.level === "alert" ? 0.06 : a.level === "warning" ? 0.04 : 0.0, dashArray: a.dash }}
                eventHandlers={onPick ? { click: () => { onPick({ kind: "board", id: a.problemId }); } } : undefined}>
                {onPick ? <Tooltip sticky>I&amp;W · {a.label} — {a.level.toUpperCase()}{a.learning ? " (learning)" : ""} · click to open the board</Tooltip> : <Popup><div className="text-[12px] font-mono leading-tight max-w-[240px]">
                  <div className="font-bold text-sm">I&amp;W · {a.label}</div>
                  <div style={{ color: a.color }}>{a.level.toUpperCase()}{a.learning ? " (learning — level held at watch)" : ""}</div>
                  <div className="text-slate-500">The board&apos;s declared area — its sensors read inside this box.</div>
                  {roomBtn({ kind: "board", id: a.problemId }, "Open board →")}
                </div></Popup>}
              </Rectangle>
            ))}

            {/* Your declared lines as routes — each leg the worse of its two fields. */}
            {on.routes && routes.map((r) => (
              <Fragment key={`ln-${r.id}`}>
                {r.legs.map((l, j) => (
                  <Polyline key={`ln-${r.id}-${j}`} positions={unwrapPath(l.path)} pathOptions={{ color: LINE_LED_COLOR[l.led], weight: 2.5, opacity: r.status === "execution" ? 0.95 : 0.7, dashArray: r.status === "execution" ? undefined : "8 6" }}>
                    <Popup><div className="text-[12px] font-mono leading-tight max-w-[260px]">
                      <div className="font-bold text-sm">{r.label}</div>
                      <div className="text-slate-600">{r.dayLabel} · {r.status}</div>
                      <div style={{ color: LINE_LED_COLOR[l.led] }}>Leg {l.from} → {l.to}: {l.led === "r" ? "RED" : l.led === "a" ? "AMBER" : l.led === "g" ? "GREEN" : "UNKNOWN"} (worse of the two fields)</div>
                      {r.unplaced.length > 0 && <div className="text-amber-700">Not placed (legs left out): {r.unplaced.join(", ")}</div>}
                      <div className="text-slate-500 mt-0.5">Your declaration — a line read never changes a level.</div>
                    </div></Popup>
                  </Polyline>
                ))}
                {r.points.map((pt) => (
                  <CircleMarker key={`lnp-${r.id}-${pt.icao}`} center={pt.at} radius={4} pathOptions={{ color: LINE_LED_COLOR[pt.led], fillColor: LINE_LED_COLOR[pt.led], fillOpacity: 0.9, weight: 1 }}>
                    <Tooltip direction="top" offset={[0, -4]}>{pt.icao}</Tooltip>
                    <Popup><div className="text-[12px] font-mono leading-tight"><div className="font-bold text-sm">{pt.icao}</div><div className="text-slate-600">on {r.label} · {r.dayLabel}</div>{roomBtn({ kind: "field", id: pt.icao })}</div></Popup>
                  </CircleMarker>
                ))}
              </Fragment>
            ))}

            {/* Chokepoints — the graded read: act › threat › reporting › quiet. */}
            {on.straits && straitsShown.map((x) => {
              const tone = straitTone(x);
              const col = STRAIT_COLOR[tone];
              return (
                <Fragment key={`cp-${x.id}`}>
                  {(tone === "act" || tone === "threat") && x.radiusKm ? <Circle center={[x.lat, x.lon]} radius={x.radiusKm * 1000} pathOptions={{ color: col, weight: 1, opacity: 0.5, fillOpacity: 0.04, dashArray: "4 4", interactive: false }} /> : null}
                  <CircleMarker center={[x.lat, x.lon]} radius={tone === "act" ? 9 : tone === "threat" ? 8 : 6} pathOptions={{ color: col, fillColor: col, fillOpacity: tone === "quiet" ? 0.25 : 0.6, weight: 2 }}
                    eventHandlers={onPick ? { click: () => { onPick({ kind: "strait", id: x.id }); } } : undefined}>
                    <Tooltip direction="top" offset={[0, -6]}>{x.name}{onPick ? ` — ${straitLabel(x)} · click to open` : ""}</Tooltip>
                    {!onPick && <Popup><div className="text-[12px] font-mono leading-tight max-w-[280px]">
                      <div className="font-bold text-sm">⚓ {x.name}</div>
                      <div style={{ color: col }}>{straitLabel(x)}</div>
                      {x.lead && <div className="text-slate-700 mt-0.5">{x.lead.link ? <a href={x.lead.link} target="_blank" rel="noopener noreferrer" className="underline">{x.lead.title}</a> : x.lead.title}{x.lead.source ? <span className="text-slate-500"> — {x.lead.source}</span> : null}</div>}
                      {x.transit?.why && <div className="text-slate-500">AIS: {x.transit.why}</div>}
                      <div className="text-slate-500 mt-0.5">{x.why}</div>
                      {straitMeta && <div className="text-slate-400 text-[10px]">MARAD advisories in effect: {straitMeta.marad ?? "UNKNOWN"} · UKMTO entries read: {straitMeta.ukmto ?? "UNKNOWN"}</div>}
                      <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("app:navigate", { detail: "markets" }))} className="mt-1 text-[9px] font-bold uppercase tracking-wider text-sky-700 border border-sky-600/40 rounded px-1.5 py-px hover:bg-sky-500/10">Economy chokepoint board →</button>
                    </div></Popup>}
                  </CircleMarker>
                </Fragment>
              );
            })}

            {/* SIGMETs (AWC) — a hazard area, a line, or a point as published. */}
            {on.sigmets && sigmetsShown.map((x) => {
              const col = x.tone === "red" ? "#ef4444" : x.tone === "amber" ? "#fb7185" : "#94a3b8";
              const popup = (
                <Popup><div className="text-[12px] font-mono leading-tight max-w-[300px]">
                  <div className="font-bold text-sm">SIGMET · {x.fir ?? "?"}{x.series ? ` ${x.series}` : ""}</div>
                  <div style={{ color: col }}>{sigmetLine(x)}</div>
                  <div className="text-slate-600">{x.fromISO ? x.fromISO.slice(5, 16).replace("T", " ") + "Z" : "?"} → {x.toISO ? x.toISO.slice(5, 16).replace("T", " ") + "Z" : "?"} · {x.kind}</div>
                  {x.areaFrom === "text" && <div className="text-slate-500">area read from the SIGMET text (the feed gave one point)</div>}
                  {x.raw && <details className="mt-1"><summary className="cursor-pointer text-slate-500">raw</summary><div className="text-slate-700 whitespace-pre-wrap max-h-[120px] overflow-auto">{x.raw}</div></details>}
                  <div className="text-slate-500 mt-1">NWS Aviation Weather Center — verify with a current briefing</div>
                </div></Popup>
              );
              if (x.points.length >= 3) return <Polygon key={`sg-${x.id}`} positions={unwrapPath(x.points)} pathOptions={{ color: col, weight: 1.2, opacity: 0.85, fillColor: col, fillOpacity: x.tone === "red" ? 0.18 : 0.1 }}>{popup}</Polygon>;
              if (x.points.length === 2) return <Polyline key={`sg-${x.id}`} positions={unwrapPath(x.points)} pathOptions={{ color: col, weight: 3, opacity: 0.8 }}>{popup}</Polyline>;
              return <CircleMarker key={`sg-${x.id}`} center={x.points[0]} radius={7} pathOptions={{ color: col, fillColor: col, fillOpacity: 0.4, weight: 1 }}>{popup}</CircleMarker>;
            })}

            {/* Conflict-zone airspace — FAA KICZ / SFAR (solid) and EASA CZIBs
                (dashed). A pin at the FIR / country centroid, never a boundary. */}
            {/* Early cues — bridges along reached waypoints, groups at their field. */}
            {on.cues && cueFeatures.lines.map((l) => {
              const col = l.state === "confirmed" ? "#ef4444" : l.state === "corroborated" ? "#f59e0b" : "#38bdf8";
              return (
                <Polyline key={`cue-l-${l.key}`} positions={unwrapPath(l.path)} pathOptions={{ color: col, weight: 3, opacity: 0.85, dashArray: l.state === "lead" ? "6 6" : undefined }}>
                  <Popup><div className="text-[12px] font-mono leading-tight max-w-[320px]">
                    <div className="font-bold text-sm">{l.label}</div>
                    <div style={{ color: col }}>{l.state.toUpperCase()}</div>
                    <div className="text-slate-700">{l.why}</div>
                    <div className="text-slate-500 mt-1">Drawn through the waypoint areas tankers were reported at — a schematic, not a flight path.</div>
                  </div></Popup>
                </Polyline>
              );
            })}
            {on.cues && cueFeatures.points.map((p) => {
              const col = p.state === "confirmed" ? "#ef4444" : p.state === "corroborated" ? "#f59e0b" : "#38bdf8";
              return (
                <CircleMarker key={`cue-p-${p.key}`} center={[p.lat, p.lon]} radius={9} pathOptions={{ color: col, weight: 2, fillColor: col, fillOpacity: p.state === "lead" ? 0.1 : 0.35, dashArray: p.placedBy === "command" ? "3 3" : undefined }}>
                  <Popup><div className="text-[12px] font-mono leading-tight max-w-[320px]">
                    <div className="font-bold text-sm">{p.label}</div>
                    <div style={{ color: col }}>{p.state.toUpperCase()}</div>
                    <div className="text-slate-700">{p.why}</div>
                    {p.placedBy === "command" && <div className="text-slate-500 mt-1">Placed at the command — the field it names is not on the map's lists.</div>}
                  </div></Popup>
                </CircleMarker>
              );
            })}

            {on.czones && czShown.map((z) => {
              const col = z.level === "prohibited" ? "#ef4444" : z.level === "avoid" ? "#f59e0b" : z.level === "caution" ? "#38bdf8" : "#94a3b8";
              const word = z.level === "prohibited" ? "PROHIBITED" : z.level === "avoid" ? "SHOULD NOT OPERATE" : z.level === "caution" ? "CAUTION / ADVISORY" : "NOTICE — read the text";
              return z.points.map((pt, j) => (
                <CircleMarker key={`cz-${z.id}-${j}`} center={[pt.lat, pt.lon]} radius={z.source === "faa" ? 11 : 14}
                  pathOptions={{ color: col, weight: z.source === "faa" ? 2 : 1.5, opacity: 0.9, fillColor: col, fillOpacity: z.source === "faa" ? 0.18 : 0.06, dashArray: z.source === "easa" ? "5 4" : undefined }}>
                  <Popup><div className="text-[12px] font-mono leading-tight max-w-[340px]">
                    <div className="font-bold text-sm">{z.id}</div>
                    <div style={{ color: col }}>{word}{z.altitude ? ` · ${z.altitude}` : ""}</div>
                    <div className="text-slate-700">{z.title}</div>
                    <div className="text-slate-500">{z.source === "faa" ? "FAA — binding on U.S. operators" : "EASA CZIB — a recommendation to EU operators"}{z.issued ? ` · issued ${z.issued}` : ""}{z.validTo ? ` · valid to ${z.validTo}` : ""}</div>
                    <div className="text-slate-500">Pinned at {pt.name} ({pt.by === "fir" ? "FIR centroid" : pt.by === "region" ? "middle of the named region" : "country centroid"}) — not the airspace boundary</div>
                    <details className="mt-1"><summary className="cursor-pointer text-slate-500">text as published</summary><div className="text-slate-700 whitespace-pre-wrap max-h-[160px] overflow-auto">{z.text}</div></details>
                    {z.url && <a href={z.url} target="_blank" rel="noopener noreferrer" className="text-sky-700 underline">source document <ExternalLinkIcon size={11} className="inline -mt-px" /></a>}
                  </div></Popup>
                </CircleMarker>
              ));
            })}

            {/* NGA navigational warnings — operational classes only. */}
            {on.navwarn && navShown.map((w) => {
              const col = w.tone === "red" ? "#ef4444" : w.tone === "amber" ? "#fbbf24" : "#94a3b8";
              const popup = (
                <Popup><div className="text-[12px] font-mono leading-tight max-w-[320px]">
                  <div className="font-bold text-sm">{w.area} {w.number}</div>
                  <div style={{ color: col }}>{w.cls.toUpperCase()}{w.issued ? ` · issued ${w.issued}` : ""}</div>
                  <div className="text-slate-700">{w.where}</div>
                  <details className="mt-1"><summary className="cursor-pointer text-slate-500">warning text (times as published)</summary><div className="text-slate-700 whitespace-pre-wrap max-h-[160px] overflow-auto">{w.text}</div></details>
                  <div className="text-slate-500 mt-1">NGA Maritime Safety Information — positions read from the text</div>
                </div></Popup>
              );
              return (
                <Fragment key={`nw-${w.id}`}>
                  {w.shapes.map((sh, j) => sh.kind === "polygon"
                    ? <Polygon key={j} positions={unwrapPath(sh.points)} pathOptions={{ color: col, weight: 1.2, opacity: 0.85, fillColor: col, fillOpacity: 0.12, dashArray: "5 3" }}>{popup}</Polygon>
                    : sh.kind === "circle"
                      ? <Circle key={j} center={sh.points[0]} radius={(sh.radiusNm ?? 1) * 1852} pathOptions={{ color: col, weight: 1.2, opacity: 0.85, fillColor: col, fillOpacity: 0.12, dashArray: "5 3" }}>{popup}</Circle>
                      : sh.points.map((pt, k) => <CircleMarker key={`${j}-${k}`} center={pt} radius={5} pathOptions={{ color: col, fillColor: col, fillOpacity: 0.5, weight: 1 }}>{popup}</CircleMarker>))}
                </Fragment>
              );
            })}

            {/* GPS interference / EW (GPSJam) hexes — drawn first, under everything. */}
            {on.gps && gpsPolys.map((g, i) => (
              <Polygon key={`gps-${i}`} positions={g.poly} pathOptions={{ color: g.level === 2 ? "#a855f7" : "#c084fc", fillColor: g.level === 2 ? "#a855f7" : "#c084fc", fillOpacity: 0.16, weight: 0.5, opacity: 0.4 }}>
                <Popup><div className="text-[12px] font-mono leading-tight"><div className="font-bold text-sm">GPS interference</div><div className="text-purple-600">{g.level === 2 ? "High" : "Moderate"} nav degradation</div><div className="text-slate-500">GPSJam (ADS-B-derived) — coarse SA</div></div></Popup>
              </Polygon>
            ))}

            {/* INFORM Risk anticipatory baseline — drawn first, faint, under everything. */}
            {on.informRisk && informRisk.map((p, i) => {
              const f = Math.min(Math.max(p.score, 0) / 10, 1);
              return (
                <CircleMarker key={`ir-${i}`} center={[p.lat, p.lon]} radius={6 + f * 14} pathOptions={{ color: "#f59e0b", fillColor: "#f59e0b", fillOpacity: 0.08 + f * 0.16, weight: 0.5, opacity: 0.35 }}>
                  <Popup><div className="text-[12px] font-mono leading-tight"><div className="font-bold text-sm">{p.country}</div><div className="text-amber-700">INFORM Risk {p.score.toFixed(1)}/10</div><div className="text-slate-500">Structural crisis-risk baseline (INFORM, via Data360)</div>{roomBtn({ kind: "country", id: p.country })}</div></Popup>
                </CircleMarker>
              );
            })}
            {/* IODA connectivity outage alerts — country centroid, shaded by level. */}
            {on.outages && outages.map((p, i) => {
              const col = p.level === "critical" ? "#f43f5e" : "#f472b6";
              return (
                <CircleMarker key={`out-${i}`} center={[p.lat, p.lon]} radius={p.level === "critical" ? 16 : 11} pathOptions={{ color: col, fillColor: col, fillOpacity: 0.18, weight: 1.2, opacity: 0.7, dashArray: "2 3" }}>
                  <Popup><div className="text-[12px] font-mono leading-tight"><div className="font-bold text-sm">{p.country}</div><div style={{ color: col }}>Connectivity outage — {p.level} ({p.sources} source{p.sources === 1 ? "" : "s"})</div><div className="text-slate-500">IODA (Georgia Tech), last 24 h — national-scale measurement, passive</div>{roomBtn({ kind: "country", id: p.country })}</div></Popup>
                </CircleMarker>
              );
            })}
            {/* Launch pads with a launch in the window (Launch Library 2). */}
            {on.launches && launches.map((l, i) => {
              const upcoming = l.hoursFromNow >= 0;
              const col = upcoming ? "#fde047" : "#a3a3a3";
              const t = Math.abs(l.hoursFromNow);
              const when = upcoming ? `T−${t < 48 ? `${t} h` : `${Math.round(t / 24)} d`}` : `T+${t < 48 ? `${t} h` : `${Math.round(t / 24)} d`}`;
              return (
                <CircleMarker key={`ln-${i}`} center={[l.lat, l.lon]} radius={upcoming ? 7 : 5} pathOptions={{ color: col, fillColor: col, fillOpacity: upcoming ? 0.5 : 0.25, weight: 1, opacity: 0.8 }}>
                  <Popup><div className="text-[12px] font-mono leading-tight max-w-[280px]"><div className="font-bold text-sm">{l.name}</div><div style={{ color: upcoming ? "#a16207" : "#525252" }}>{when} · {l.status || "—"}{l.country ? ` · ${l.country}` : ""}</div><div className="text-slate-700">{l.provider}{l.padName ? ` · ${l.padName}` : ""}</div><div className="text-slate-500 mt-1">{l.net.replace("T", " ").slice(0, 16)}Z — Launch Library 2; a window closes airspace/sea lanes like a TFR</div></div></Popup>
                </CircleMarker>
              );
            })}
            {/* GPS test / interference areas (DAIP GPS_WAAS): every ring of a
                test disk, the approach-level ring bold; solid in effect now,
                dashed otherwise. */}
            {on.gpstests && gpsTestsShown.map((a) => {
              const now = a.timing === "now";
              const col = a.jamming ? "#f472b6" : "#a78bfa";
              const dash = now ? undefined : "6 6";
              const popup = <Popup><GpsAreaPopup a={a} col={col} /></Popup>;
              if (a.kind === "polygon" && a.points) {
                return (
                  <Polygon key={`gpst-${a.id}`} positions={unwrapPath(a.points.map((p) => [p.lat, p.lon] as [number, number]))}
                    pathOptions={{ color: col, fillColor: col, fillOpacity: now ? 0.1 : 0.03, weight: 1.5, opacity: now ? 0.85 : 0.55, dashArray: dash }}>
                    {popup}
                  </Polygon>
                );
              }
              return a.rings.map((r, j) => {
                const approach = a.approachNm != null && r.nm === a.approachNm;
                const outer = j === 0;
                return (
                  <Circle key={`gpst-${a.id}-${j}`} center={[a.lat, a.lon]} radius={r.nm * 1852}
                    pathOptions={{
                      color: col, fillColor: col,
                      fillOpacity: approach ? (now ? 0.08 : 0.03) : outer ? (now ? 0.03 : 0.01) : 0,
                      weight: approach ? 2.2 : 0.8, opacity: approach ? (now ? 0.9 : 0.6) : now ? 0.45 : 0.3, dashArray: dash,
                    }}>
                    {popup}
                  </Circle>
                );
              });
            })}
            {/* FIR overflight / airspace NOTAMs (DoD DAIP) — one marker per FIR
                at its centroid; size = NOTAM count, colour = worst alert. */}
            {on.overflight && overflight.map((g, i) => {
              const col = g.worst === "Warning" ? "#ef4444" : g.worst === "Caution" ? "#f59e0b" : "#fb923c";
              const r = Math.min(7 + Math.log2(g.count + 1) * 2.4, 22);
              return (
                <CircleMarker key={`fir-${g.code}-${i}`} center={[g.lat, g.lon]} radius={r} pathOptions={{ color: col, fillColor: col, fillOpacity: 0.12, weight: 1, opacity: 0.55, dashArray: "3 3" }}>
                  <Popup><div className="text-[12px] font-mono leading-tight max-w-[300px]">
                    <div className="font-bold text-sm">{g.name} <span className="text-slate-400">({g.code})</span></div>
                    <div style={{ color: col }}>{g.count} airspace NOTAM{g.count === 1 ? "" : "s"} · worst: {g.worst}</div>
                    <div className="mt-1 space-y-1 max-h-[180px] overflow-auto">
                      {g.notams.slice(0, 8).map((n, j) => (
                        <div key={j} className="text-slate-700 border-t border-slate-200 pt-0.5">
                          <span className="uppercase text-[9px] font-bold text-slate-500">{n.category}</span> {n.text}
                        </div>
                      ))}
                    </div>
                    <div className="text-slate-500 mt-1">DoD DAIP (FIR_ARTCC) — overflight planning SA, verify with current FLIP</div>
                  </div></Popup>
                </CircleMarker>
              );
            })}
            {/* Conflict events (UCDP GED, most recent available) — drawn first, under the crisis markers. */}
            {on.conflict && conflictClusters && conflictClusters.filter((k) => k.count > 1).map((k) => (
              <Marker key={`cfc-${k.key}`} position={[k.lat, k.lon]} icon={clusterIcon(k.count, "#f43f5e")}
                title={`${k.count} conflict events here (${k.weight} fatalities, best est.)`}>
                {clusterPopup(k, `${k.count} conflict events`, `${k.weight} fatalities, best est.`, k.ids.map((i) => { const c = conflictShown[Number(i)]; return c ? kineticId(c) : ""; }))}
              </Marker>
            ))}
            {on.conflict && conflictShown.map((c, i) => (conflictSingle && !conflictSingle.has(String(i)) ? null :
              <CircleMarker key={`cf-${i}`} center={[c.lat, c.lon]} radius={Math.min(4 + Math.log2(c.count + 1) * 1.6, 16)} pathOptions={{ color: "#f43f5e", fillColor: "#f43f5e", fillOpacity: 0.18, weight: 0.5, opacity: 0.45 }}>
                <Popup><div className="text-[12px] font-mono leading-tight max-w-[240px]"><div className="font-bold text-sm">{c.title || c.name || "Armed conflict"}</div>{c.title && c.name && <div className="text-slate-600">{c.name}</div>}{c.src === "liveuamap" ? (<><div className="text-rose-600">Kinetic event — captured from LiveUAMap (reported position)</div>{c.date && <div className="text-slate-600">{c.date}</div>}{c.url ? <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline">LiveUAMap ↗</a> : null}<div className="text-slate-500">your browser capture — single source, unverified</div></>) : c.src === "reliefweb" ? (<><div className="text-rose-600">Active complex emergency / conflict</div>{c.url ? <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline">ReliefWeb ↗</a> : <div className="text-slate-500">ReliefWeb (UN OCHA) — country-level</div>}</>) : (<><div className="text-rose-600">{c.count > 1 ? `${c.count} fatalities (best est.)` : "armed-conflict event"}</div>{c.date && <div className="text-slate-600">{c.date}</div>}<div className="text-slate-500">UCDP (Uppsala Conflict Data Program) — coarse SA</div></>)}</div></Popup>
              </CircleMarker>
            ))}
            {on.acled && acledClusters && acledClusters.filter((k) => k.count > 1).map((k) => (
              <Marker key={`acc-${k.key}`} position={[k.lat, k.lon]} icon={clusterIcon(k.count, "#f87171", "◆")}
                title={`${k.count} ACLED strikes here (${k.weight} reported killed)`}>
                {clusterPopup(k, `${k.count} ACLED strikes`, `${k.weight} reported killed`, k.ids.map((i) => `a-${i}`))}
              </Marker>
            ))}

            {/* ACLED structured strikes — precise coordinates, sub-event type,
                actors, fatalities. Higher fidelity than the UCDP conflict read. */}
            {on.acled && acledShown.map((e) => (acledSingle && !acledSingle.has(e.id) ? null :
              <Marker key={`acled-${e.id}`} position={[e.lat, e.lon]} icon={acledIcon} eventHandlers={{ click: () => pick(`a-${e.id}`, e.lat, e.lon) }}>
                <Popup><div className="text-[12px] font-mono leading-tight max-w-[260px]">
                  <div className="font-bold text-sm">{e.subType || e.type}</div>
                  <div className="text-slate-600">{[e.location, e.admin1, e.country].filter(Boolean).join(", ")}{e.date ? ` · ${e.date}` : ""}</div>
                  {e.actors && <div className="text-rose-700">{e.actors}</div>}
                  {e.fatalities > 0 && <div className="text-red-700 font-bold">{e.fatalities} reported killed</div>}
                  {e.notes && <div className="text-slate-700 mt-1">{e.notes}</div>}
                  <div className="text-slate-500 mt-1">{e.source ? `${e.source} · ` : ""}via ACLED — acleddata.com</div>
                </div></Popup>
              </Marker>
            ))}

            {/* UKMTO maritime incidents — the primary record for the Gulf /
                Red Sea / Gulf of Aden. Solid anchor = reported position;
                hollow = placed at a named area's centroid. */}
            {on.maritime && maritimeShown.map((m) => (
              <Marker key={`ukmto-${m.id}`} position={[m.lat, m.lon]} icon={m.placement === "area" ? ukmtoAreaIcon : ukmtoIcon} eventHandlers={{ click: () => pick(`ukmto-${m.id}`, m.lat, m.lon) }}>
                <Popup><div className="text-[12px] font-mono leading-tight max-w-[280px]">
                  <div className="font-bold text-sm">UKMTO {m.ref} · {m.label}</div>
                  <div className="text-slate-600">{[m.date ?? "date not stated", m.time && m.time !== "TBC" ? m.time : null, m.reportedBy ? `reported by ${m.reportedBy}` : null].filter(Boolean).join(" · ")}</div>
                  {m.placement === "area"
                    ? <div className="text-amber-700">Placed at {m.area} — no position in the report</div>
                    : <div className="text-slate-600">{m.lat.toFixed(2)}, {m.lon.toFixed(2)}{m.area ? ` · ${m.area}` : ""}</div>}
                  {m.text && <div className="text-slate-700 mt-1">{m.text.length > 360 ? `${m.text.slice(0, 357)}…` : m.text}</div>}
                  <div className="text-slate-500 mt-1"><a href={m.url} target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline">UKMTO — ukmto.org ↗</a></div>
                </div></Popup>
              </Marker>
            ))}

            {/* En route air-bridge corridors (great-circle) */}
            {on.bridges && AIR_BRIDGES.map((seq, bi) => seq.slice(0, -1).map((icao, li) => {
              const a = HUB_BY_ICAO.get(icao), b2 = HUB_BY_ICAO.get(seq[li + 1]);
              return a && b2 ? <Polyline key={`br-${bi}-${li}`} positions={unwrapPath(gcLine(a.lat, a.lon, b2.lat, b2.lon))} pathOptions={{ color: "#64748b", weight: 1, opacity: 0.45, dashArray: "1 5" }} /> : null;
            }))}

            {/* Reach rings — selected airframe's nominal one-way radius around CRF nodes. */}
            {on.rings && CRF.map((h) => <Polyline key={`ring-${h.icao}`} positions={unwrapPath(geodesicRing(h.lat, h.lon, reach))} pathOptions={{ color: "#5eead4", weight: 1, opacity: 0.3, dashArray: "3 6" }} />)}
            {/* AR-extended reach (illustrative single refueling). */}
            {on.ar && CRF.map((h) => <Polyline key={`ar-${h.icao}`} positions={unwrapPath(geodesicRing(h.lat, h.lon, reach + AR_EXTENSION_NM))} pathOptions={{ color: "#38bdf8", weight: 1, opacity: 0.22, dashArray: "1 7" }} />)}

            {on.lines && CRF.length > 0 && significant.map((d) => {
              const near = nearest(CRF, d.lat as number, d.lon as number);
              return near ? (
                <Polyline key={`line-${d.id}`} positions={[[d.lat as number, d.lon as number], [near.node.lat, near.node.lon]]} pathOptions={{ color: "#5eead4", weight: 1, opacity: 0.5, dashArray: "5 4" }}>
                  <Tooltip permanent direction="center" className="cm-label cm-route">{legText(near.node, near.distKm, AF.cruiseKt)}</Tooltip>
                </Polyline>
              ) : null;
            })}

            {(() => { const sd = selected?.startsWith("d-") ? disasters.find((d) => `d-${d.id}` === selected) : null; if (!sd) return null;
              const nh = nearest(ENROUTE, sd.lat as number, sd.lon as number), nc = nearest(CRF, sd.lat as number, sd.lon as number);
              return (<>
                {nh && <Polyline positions={[[sd.lat as number, sd.lon as number], [nh.node.lat, nh.node.lon]]} pathOptions={{ color: "#34d399", weight: 2, opacity: 0.9 }}><Tooltip permanent direction="center" className="cm-label cm-route">hub {legText(nh.node, nh.distKm, AF.cruiseKt)}</Tooltip></Polyline>}
                {nc && <Polyline positions={[[sd.lat as number, sd.lon as number], [nc.node.lat, nc.node.lon]]} pathOptions={{ color: "#5eead4", weight: 2, opacity: 0.9, dashArray: "5 4" }} />}
              </>);
            })()}

            {/* Flight-category rings under the node markers (VFR/MVFR/IFR/LIFR),
                drawn before the icons so the glyph sits on top. De-duped by ICAO. */}
            {Array.from(new Map([...(on.crf ? CRF : []), ...(on.enroute ? ENROUTE : []), ...(on.airfields ? GATEWAYS : [])].map((n) => [n.icao, n])).values()).map((n) => {
              const w = flightCat[n.icao];
              const col = w && CAT_COLOR[w.flightCategory];
              if (!col) return null;
              return <CircleMarker key={`wx-${n.icao}`} center={[n.lat, n.lon]} radius={10} pathOptions={{ color: col, weight: 2, opacity: 0.9, fill: false }} interactive={false} />;
            })}
            {on.enroute && ENROUTE.map((h) => (
              <Marker key={`er-${h.icao}`} position={[h.lat, h.lon]} icon={enrouteIcon}>
                {showNodeLabels && <Tooltip permanent direction="right" offset={[6, 0]} className="cm-label">{h.icao}</Tooltip>}
                <Popup><div className="text-[12px] font-mono leading-tight"><div className="font-bold text-sm">{h.name}</div><div><span className="text-slate-500">ICAO:</span> {h.icao}</div>{wxLine(h.icao)}{liftLine(h.icao)}<div className="text-slate-500">En route / mobility hub</div>{roomBtn({ kind: "field", id: h.icao })}{trackBtn({ kind: "airfield", icao: h.icao })}</div></Popup>
              </Marker>
            ))}
            {on.crf && CRF.map((h) => (
              <Marker key={`crf-${h.icao}`} position={[h.lat, h.lon]} icon={crfIcon}>
                {on.labels && <Tooltip permanent direction="right" offset={[7, 0]} className="cm-label cm-crf">{h.crf} · {h.icao}</Tooltip>}
                <Popup><div className="text-[12px] font-mono leading-tight"><div className="font-bold text-sm">{h.name}</div><div className="text-emerald-700">Contingency Response: {h.crf}</div><div><span className="text-slate-500">ICAO:</span> {h.icao}</div>{wxLine(h.icao)}{liftLine(h.icao)}{roomBtn({ kind: "field", id: h.icao })}{trackBtn({ kind: "airfield", icao: h.icao })}</div></Popup>
              </Marker>
            ))}
            {on.airfields && GATEWAYS.map((g) => {
              const cap = airfieldCaps[g.icao];
              return (
              <Marker key={`af-${g.icao}`} position={[g.lat, g.lon]} icon={airfieldIcon}>
                {showNodeLabels && <Tooltip permanent direction="right" offset={[6, 0]} className="cm-label">{g.icao}</Tooltip>}
                <Popup><div className="text-[12px] font-mono leading-tight"><div className="font-bold text-sm">{g.name}</div><div><span className="text-slate-500">ICAO:</span> {g.icao}</div>{cap ? <div className={cap.cls === "C-17" ? "text-emerald-700" : cap.cls === "C-130" ? "text-amber-700" : "text-slate-500"}>Longest rwy {cap.lengthFt.toLocaleString()}ft{cap.surface ? ` · ${cap.surface}` : ""}{cap.lighted ? " · lit" : ""} — {cap.cls}{cap.cls !== "light" ? " capable" : ""}</div> : <div className="text-sky-700">Mobility gateway · C-17/C-130-capable</div>}{wxLine(g.icao)}{liftLine(g.icao)}<div className="text-slate-500">Candidate open/reopen field for HADR / evac{cap ? " · rwy advisory (OurAirports)" : ""}</div>{roomBtn({ kind: "field", id: g.icao })}{trackBtn({ kind: "airfield", icao: g.icao })}</div></Popup>
              </Marker>
            );})}
            {on.tracked && tracked.map((t, i) => (
              <Marker key={`tr-${i}`} position={[t.lat, t.lon]} icon={t.home ? homeIcon : trackedIcon}>
                {/* Home is a singular anchor — label it whenever the labels layer
                    is on, not only when zoomed in like the other node labels. */}
                {(t.home ? on.labels : showNodeLabels) && (
                  <Tooltip permanent direction="right" offset={[8, 0]} className={t.home ? "cm-label cm-home" : "cm-label"}>{shortPlace(t.label)}</Tooltip>
                )}
                <Popup><div className="text-[12px] font-mono leading-tight"><div className="font-bold text-sm">{t.label}</div><div className="text-slate-500">{t.home ? "Home" : "Tracked location"}</div></div></Popup>
              </Marker>
            ))}
            {on.forces && forces.filter((f) => !(f.lat === 0 && f.lon === 0) && !(f.icao && myIcaos.has(f.icao.toUpperCase()))).map((f) => {
              const color = SEVERITY_DOT[asSeverity(f.composite)];
              const sel = selected === `force-${f.id}`;
              return (
                <CircleMarker key={`force-${f.id}`} center={[f.lat, f.lon]} radius={sel ? 13 : 10} pathOptions={{ color: sel ? "#fff" : color, fillColor: color, fillOpacity: 0.3, weight: 3 }} eventHandlers={{ click: () => pick(`force-${f.id}`, f.lat, f.lon) }}>
                  {on.labels && <Tooltip permanent direction="top" offset={[0, -8]} className="cm-label cm-crisis">{f.kind === "country" ? "🌐" : "🛡"} {f.label}</Tooltip>}
                  <Popup><div className="text-[12px] font-mono leading-tight max-w-[240px]"><div className="font-bold text-sm">{f.kind === "country" ? "🌐" : "🛡"} {f.label}{f.icao ? ` (${f.icao})` : ""}</div><div className="text-slate-500">{f.cocom} · {f.kind === "country" ? "country" : "base"} · <span style={{ color }}>{f.composite.toUpperCase()}</span></div>{f.note && <div className="text-emerald-700 text-[10px]">{f.note}</div>}<div className="text-slate-700 mt-0.5">{f.topDriver}</div>{on.milair && milNearForce[f.id] > 0 && <div className="text-[10px] text-yellow-700 font-bold mt-0.5">✈ {milNearForce[f.id]} mil aircraft within {WATCH_NEAR_KM} km</div>}{roomBtn(f.kind === "country" ? { kind: "country", id: f.country || f.label } : f.icao ? { kind: "field", id: f.icao } : f.country ? { kind: "country", id: f.country } : null)}{trackBtn(f.kind === "country" ? { kind: "country", country: f.country || f.label } : f.icao ? { kind: "airfield", icao: f.icao } : null, "Tracking…")}</div></Popup>
                </CircleMarker>
              );
            })}
            {/* Your fields — diamonds in their worst LED (blue edge = hub). A
                click opens the field's page; the watched base they also are is
                not drawn twice. */}
            {(on.forces || on.commands) && myFields.map((f) => {
              const sel = place?.leaf?.kind === "field" && place.leaf.id.toUpperCase() === f.icao.toUpperCase();
              return (
                <Marker key={`mine-${f.icao}`} position={[f.lat, f.lon]} icon={fieldIcon(f.worst ?? "u", f.role === "hub", sel)} zIndexOffset={500}
                  title={`${f.icao}${f.role ? ` · ${f.role}` : ""}${f.star ? " · ★" : ""} — ${f.label}. Click to open the field.`}
                  eventHandlers={{ click: () => { onPickRef.current?.({ kind: "field", id: f.icao }); } }}>
                  {(zoom >= 4 || sel) && <Tooltip permanent direction="right" offset={[8, 0]} className="cm-label">{f.icao}</Tooltip>}
                </Marker>
              );
            })}
            {/* The airfield level: 50 and 150 nm around the open field — what is
                "around the field" at a glance. Planning distances, not airspace. */}
            {place?.leaf?.kind === "field" && fieldAt && [50, 150].map((nm) => (
              <Circle key={`ring-${nm}`} center={[fieldAt.lat, fieldAt.lon]} radius={nm * 1852} interactive={false}
                pathOptions={{ color: "#38bdf8", weight: 1, opacity: 0.55, fill: false, dashArray: "4 6" }}>
                <Tooltip permanent direction="top" className="cm-label">{nm} nm</Tooltip>
              </Circle>
            ))}
            {on.milair && (milMobility || zoom >= 4) && milShown.map((m) => {
              const nearWatch = milNearWatch.has(m.hex); // over/near a watched AOI → emphasize
              const col = nearWatch ? "#fde047" : "#a3e635";
              const size = nearWatch ? 16 : 13;
              return (
                <Marker
                  key={`mil-${m.hex}`}
                  position={[m.lat, m.lon]}
                  icon={glyph(`<span style="display:inline-block;transform:rotate(${(m.track ?? 0) - 45}deg);color:${col};font-size:${size}px${nearWatch ? ";text-shadow:0 0 4px #fde047" : ""}">✈</span>`, nearWatch ? 18 : 14)}
                  eventHandlers={{ click: () => pick(`mil-${m.hex}`, m.lat, m.lon, 5) }}
                >
                  <Popup><div className="text-[12px] font-mono leading-tight max-w-[220px]"><div className="font-bold text-sm">{m.flight || m.reg || m.hex.toUpperCase()}</div><div className="text-slate-600">{[m.type, m.desc].filter(Boolean).join(" · ") || "Military"}</div><div className="text-slate-500">{m.onGround ? "on ground" : m.altFt != null ? `FL${Math.round(m.altFt / 100)}` : "alt n/a"}{m.gs != null ? ` · ${Math.round(m.gs)} kt` : ""}{m.squawk ? ` · sq ${m.squawk}` : ""}</div>{nearWatch && <div className="text-[10px] text-yellow-600 font-bold">near a watched location</div>}<div className="text-[10px] text-slate-600">{aorFromCoords(m.lat, m.lon)} · ADS-B (broadcasting only)</div></div></Popup>
                </Marker>
              );
            })}
            {on.ships && shipShown.map((s) => (
              <Marker
                key={`ship-${s.mmsi}`}
                position={[s.lat, s.lon]}
                icon={glyph(`<span style="display:inline-block;transform:rotate(${s.heading ?? s.cog ?? 0}deg);color:#22d3ee;font-size:11px">▲</span>`, 12)}
                eventHandlers={{ click: () => pick(`ship-${s.mmsi}`, s.lat, s.lon, 6) }}
              >
                <Popup><div className="text-[12px] font-mono leading-tight max-w-[200px]"><div className="font-bold text-sm">{s.name || `MMSI ${s.mmsi}`}</div><div className="text-slate-500">{s.sog.toFixed(1)} kn · {Math.round(s.cog)}°</div><div className="text-[10px] text-slate-600">MMSI {s.mmsi} · {aorFromCoords(s.lat, s.lon)} · AIS (AISStream)</div></div></Popup>
              </Marker>
            ))}
            {on.neo && neoPins.map(({ a, pos }) => { const evac = a.orderedDeparture || a.authorizedDeparture; return (
              <Marker key={`neo-${a.country}`} position={pos} icon={evac ? neoDepartIcon : neoLevel4Icon} eventHandlers={{ click: () => pick(`neo-${a.country}`, pos[0], pos[1]) }}>
                {on.labels && evac && <Tooltip permanent direction="top" offset={[0, -6]} className="cm-label cm-crisis">{a.country}{a.aor !== "UNKNOWN" ? ` · ${a.aor}` : ""} · {a.orderedDeparture ? "ORDERED DEP" : "AUTH DEP"}</Tooltip>}
                <Popup><div className="text-[12px] font-mono leading-tight max-w-[220px]"><div className="font-bold text-sm">{a.country}</div><div className={evac ? "text-red-700" : "text-amber-700"}>{a.orderedDeparture ? "Ordered departure — evacuation" : a.authorizedDeparture ? "Authorized departure" : "Level 4 — Do Not Travel"}{a.level ? ` · Level ${a.level}` : ""}</div>{a.aor !== "UNKNOWN" && <div className="text-slate-500">{a.aor}</div>}{a.link && <a href={a.link} target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline">State advisory ↗</a>}<div>{roomBtn({ kind: "country", id: a.country })}{trackBtn({ kind: "country", country: a.country })}</div></div></Popup>
              </Marker>
            ); })}
            {on.hazards && hazShown.map((z) => (
              <CircleMarker key={`hz-${z.label}`} center={[z.lat, z.lon]} radius={selected === `hz-${z.label}` ? 13 : 10} pathOptions={{ color: selected === `hz-${z.label}` ? "#fff" : z.severity === "severe" ? "#ef4444" : "#fbbf24", weight: 2, fill: false, opacity: 0.9 }} eventHandlers={{ click: () => pick(`hz-${z.label}`, z.lat, z.lon) }}>
                <Popup><div className="text-[12px] font-mono leading-tight"><div className="font-bold text-sm">{z.label}</div><div className={z.severity === "severe" ? "text-red-600" : "text-amber-600"}>{z.severity === "severe" ? "Severe" : "Elevated"} · next 30 h</div><div className="text-slate-600">{z.flags.join(" · ")}</div></div></Popup>
              </CircleMarker>
            ))}
            {on.disasters && disasters.map((d) => {
              const hadr = d.hadrScore ?? 0, color = d.severity === "red" ? "#ef4444" : d.severity === "orange" ? "#fb923c" : "#64748b";
              const sel = selected === `d-${d.id}`;
              return (
                <CircleMarker key={`d-${d.id}`} center={[d.lat as number, d.lon as number]} radius={(hadr >= 55 ? 9 : d.severity === "red" ? 7 : 5) + (sel ? 3 : 0)} pathOptions={{ color: sel ? "#fff" : color, fillColor: color, fillOpacity: 0.55, weight: sel ? 3 : hadr >= 55 ? 2.5 : 1 }} eventHandlers={{ click: () => pick(`d-${d.id}`, d.lat as number, d.lon as number) }}>
                  {on.labels && significant.includes(d) && <Tooltip permanent direction="top" offset={[0, -6]} className="cm-label cm-crisis">{d.magnitude != null ? `M${d.magnitude.toFixed(1)} ` : ""}{d.type}{d.aor !== "UNKNOWN" ? ` · ${d.aor}` : ""}</Tooltip>}
                  <Popup><div className="text-[12px] font-mono leading-tight max-w-[240px]"><div className="font-bold text-sm mb-0.5">{d.title}</div><div className="text-slate-600">{[d.country, d.type].filter(Boolean).join(" · ")}</div><div className="mt-1 flex flex-wrap gap-1"><span className="px-1 rounded" style={{ background: color, color: "#fff" }}>{d.severity}</span>{d.aor !== "UNKNOWN" && <span className="px-1 rounded bg-sky-100 text-sky-800">{d.aor}</span>}{hadr >= 55 && <span className="px-1 rounded bg-orange-100 text-orange-800">HADR {hadr}</span>}{d.nearLocations.length > 0 && <span className="px-1 rounded bg-red-100 text-red-800">near {d.nearLocations.join(", ")}</span>}</div>{d.link && <a href={d.link} target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline mt-1 inline-block">open ↗</a>}{d.country && <div>{roomBtn({ kind: "country", id: d.country })}</div>}</div></Popup>
                </CircleMarker>
              );
            })}
            {on.tropical && tropShown.map((t) => {
              const lat = t.lat as number, lon = t.lon as number;
              const motion = t.movementDeg != null && t.movementKt != null && t.movementKt > 0;
              const fc = on.cone && motion ? forecastCone(lat, lon, t.movementDeg as number, t.movementKt as number) : null;
              const vec = !fc && motion ? destPoint(lat, lon, t.movementDeg as number, (t.movementKt as number) * 24) : null;
              return (
                <Fragment key={`t-${t.id}`}>
                  {fc && <Polygon positions={unwrapPath(fc.cone)} pathOptions={{ color: "#38bdf8", weight: 1, opacity: 0.4, fillColor: "#38bdf8", fillOpacity: 0.08 }} />}
                  {fc && <Polyline positions={unwrapPath(fc.track)} pathOptions={{ color: "#38bdf8", weight: 1.5, opacity: 0.85 }} />}
                  {vec && <Polyline positions={[[lat, lon], vec]} pathOptions={{ color: "#38bdf8", weight: 1.5, opacity: 0.7, dashArray: "4 4" }} />}
                  <Marker position={[lat, lon]} icon={tropicalIcon} eventHandlers={{ click: () => pick(`t-${t.id}`, lat, lon) }}>
                    {on.labels && <Tooltip permanent direction="top" offset={[0, -6]} className="cm-label cm-crisis">{t.category} {t.name}{t.intensityKt != null ? ` ${t.intensityKt}kt` : ""}</Tooltip>}
                    <Popup><div className="text-[12px] font-mono leading-tight"><div className="font-bold text-sm">{t.category} {t.name}</div>{t.intensityKt != null && <div><span className="text-slate-500">Wind:</span> {t.intensityKt} kt</div>}{t.movement && <div><span className="text-slate-500">Moving:</span> {t.movement}</div>}{fc && <div className="text-sky-600">— ~48 h forecast cone (approx; DR × NHC avg error)</div>}{vec && <div className="text-sky-600">— dashed = ~24 h motion</div>}{t.link && <a href={t.link} target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline">NHC ↗</a>}</div></Popup>
                  </Marker>
                </Fragment>
              );
            })}
          </MapContainer>

          {/* Radar on with nothing to draw — the map must say so (blank ≠ dry). */}
          {on.radar && (radarFrames.length === 0 || radarTilesRefused) && (
            <div
              className="absolute bottom-3 left-1/2 -translate-x-1/2 z-[400] bg-slate-950/85 border border-amber-500/40 rounded-md px-2.5 py-1.5 text-[10px] text-amber-300 font-mono whitespace-nowrap"
              title="RainViewer is keyless and changed its free tier on 2026-01-01 (max zoom 7, one colour scheme, no nowcast). An empty layer is a refused or unreachable source, never a dry sky. The owner-only /api/osint/map-diag probes the index and a tile from production."
            >
              ⚠ radar: {radarFrames.length === 0 ? `no frames — ${radarReason ?? "index unreachable"}` : "tiles refused by RainViewer"} · blank ≠ clear
            </div>
          )}
          {/* Radar time-loop bar — play/scrub + frame time + opacity, only when radar is on. */}
          {on.radar && !radarTilesRefused && radarFrames[radarIdx] && (() => {
            const f = radarFrames[radarIdx];
            const mins = Math.round((f.time * 1000 - Date.now()) / 60000);
            const zulu = new Date(f.time * 1000).toISOString().slice(11, 16) + "Z";
            const rel = mins === 0 ? "now" : mins > 0 ? `+${mins}m${f.kind === "nowcast" ? " nowcast" : ""}` : `${mins}m`;
            return (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-[400] flex items-center gap-2 bg-slate-950/85 border border-slate-700 rounded-md px-2.5 py-1.5 text-[10px] text-slate-300 font-mono">
                <button onClick={() => setRadarPlaying((p) => !p)} title={radarPlaying ? "Pause" : "Play"} className="text-cyan-300 hover:text-cyan-200 w-4 text-center">{radarPlaying ? "⏸" : "▶"}</button>
                <input type="range" min={0} max={radarFrames.length - 1} value={radarIdx} onChange={(e) => { setRadarPlaying(false); setRadarIdx(Number(e.target.value)); }} className="w-28 accent-cyan-400" title="Scrub radar frames" />
                <span className="tabular-nums whitespace-nowrap">{zulu} <span className={mins > 0 ? "text-cyan-400" : "text-slate-500"}>{rel}</span></span>
                <span className="text-slate-700">·</span>
                <span className="text-slate-500">α</span>
                <input type="range" min={0} max={100} value={Math.round(radarOpacity * 100)} onChange={(e) => setRadarOpacity(Number(e.target.value) / 100)} className="w-12 accent-cyan-400" title="Radar opacity" />
              </div>
            );
          })()}

          {/* Inline legend: what is drawn now, always visible; the full glyph key folds open. */}
          <div className="absolute top-3 right-3 z-[400] max-w-[min(26rem,calc(100%-4.5rem))] bg-slate-950/85 border border-slate-700 rounded-md px-2 py-1 text-[9px] text-slate-400 font-mono leading-relaxed" data-legend>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {drawnKeys.length === 0 ? <span className="text-slate-500">no layers drawn</span> : drawnKeys.slice(0, legendFull ? drawnKeys.length : LEGEND_SHORT).map((d) => (
                <span key={d.k} className="whitespace-nowrap">{d.dot && <span style={{ color: d.dot }}>●</span>} {d.label}</span>
              ))}
              <button onClick={() => setLegendFull((v) => !v)} aria-expanded={legendFull} title="The glyph key for every layer" className="text-slate-500 hover:text-slate-200 whitespace-nowrap">{legendFull ? "key ▴" : `${drawnKeys.length > LEGEND_SHORT ? `+${drawnKeys.length - LEGEND_SHORT} · ` : ""}key ▾`}</button>
            </div>
            {legendFull && (
              <div className="mt-1 pt-1 border-t border-slate-800 max-h-[38vh] overflow-auto">
              <div><span className="text-red-400">●</span>/<span className="text-orange-400">●</span> disaster (size=HADR) · <span className="text-amber-400">◯</span> hub wx</div>
              <div><span className="text-sky-400">🌀</span> tropical · <span className="text-sky-400">▱</span> ~48h cone (approx) / <span className="text-sky-400">– –</span> 24h motion · <span className="text-red-300">🛫</span>/<span className="text-red-300">⛔</span> NEO · <span style={{ color: "#f43f5e" }}>●</span> kinetic/conflict (✸ top events) · <span style={{ color: "#f87171" }}>◆</span> ACLED strike · <span style={{ color: "#c084fc" }}>⬡</span> GPS/EW · <span style={{ color: "#a78bfa" }}>◎</span> GPS test (bold = approach level · dashed = not in effect)</div>
              <div><span style={{ color: "#38bdf8" }}>▭</span> I&amp;W board area (dashed = learning) · <span style={{ color: "#f59e0b" }}>⚓</span> strait: red act · amber threat · grey reporting · dark no reporting · <span style={{ color: "#10b981" }}>—</span> your line (dashed = planned) · <span style={{ color: "#fb7185" }}>▱</span> SIGMET · <span style={{ color: "#fbbf24" }}>▱</span> nav warning · <span style={{ color: "#ef4444" }}>◯</span> conflict zone: red FAA prohibited · sky FAA advisory · amber dashed EASA should-not-operate (pin at FIR / country, not the boundary)</div>
              <div><span style={{ color: "#818cf8" }}>▦</span> command wash (faint, dashed = not watched) · tint = worst posture of a watched country · tag = I&W · posture · demand 7 d (from the command board)</div>
              <div><span className="text-emerald-400">✈</span> hub · <span style={{ color: "#5eead4" }}>★</span> CRF · <span style={{ color: "#34d399", fontWeight: 900 }}>⌂</span> home · <span className="text-slate-400">◇</span> tracked</div>
              <div>node ring = flight cat: <span style={{ color: CAT_COLOR.VFR }}>●</span> VFR · <span style={{ color: CAT_COLOR.MVFR }}>●</span> MVFR · <span style={{ color: CAT_COLOR.IFR }}>●</span> IFR · <span style={{ color: CAT_COLOR.LIFR }}>●</span> LIFR <span className="italic text-slate-500">(METAR; no ring = unknown)</span></div>
              <div><span style={{ color: "#5eead4" }}>– –</span> reach (→ nearest CRF) · <span style={{ color: "#5eead4" }}>···</span> {airframe} ring {reach.toLocaleString()} nm ({payload === "max" ? "max payload" : "light"}) · <span className="text-sky-400">···</span> +AR · <span className="text-slate-400">··</span> air bridge · <span className="italic">planning-grade, no wind/clearance</span></div>
              </div>
            )}
          </div>
        </div>

      </div>

      {/* About these sources — the attribution line (ACLED's is mandatory) and
          the posture feeds' health, folded under the map. The events list and
          the posture rail moved to the level panel (OSINT phase 4). */}
      <details className={`text-[9px] text-slate-600 leading-relaxed ${fullscreen ? "hidden" : ""}`} data-sources>
        <summary className="cursor-pointer select-none text-slate-500 hover:text-slate-300 font-bold uppercase tracking-wider">About these sources ▾</summary>
        <div className="mt-1">
          <span className="font-bold uppercase tracking-wider text-slate-500">Sources</span>
          {" · "}Disasters: GDACS / USGS / ReliefWeb{" · "}Hub wx: Open-Meteo (model){" · "}Tropical: NOAA NHC{" · "}NEO: U.S. State Dept{" · "}Conflict events: Uppsala Conflict Data Program (UCDP), ReliefWeb (UN OCHA) fallback{" · "}Structured strikes: Armed Conflict Location &amp; Event Data Project (ACLED) — acleddata.com{" · "}Maritime incidents: UKMTO (UK Maritime Trade Operations) — ukmto.org{" · "}GPS/EW: GPSJam{" · "}GPS tests: DoD DAIP (GPS_WAAS){" · "}SIGMETs: NWS Aviation Weather Center{" · "}Nav warnings: NGA Maritime Safety Information{" · "}Conflict zones: FAA (KICZ / SFAR) and EASA (CZIB){czMeta && on.czones ? ` (${[!czMeta.faa && "FAA UNKNOWN", !czMeta.easa && "EASA UNKNOWN", czMeta.unplaced ? `${czMeta.unplaced} not placed` : null].filter(Boolean).join(", ") || "both live"})` : ""}{" · "}Crisis risk: INFORM Risk (World Bank Data360 / JRC DRMKC){" · "}Radar: RainViewer{" · "}Airfields: AMC hubs + OurAirports{" · "}Command borders: Natural Earth (public domain){" · "}Basemap: Esri / OpenStreetMap{" · "}Nodes, reach rings &amp; airframe figures: internal (illustrative). All open-source, coarse SA — not tasking.
        </div>
        {fpSources && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5" title="The posture feeds behind Forces and the country rows — red is UNKNOWN, never 'all clear'">
            <span className="uppercase tracking-wider text-slate-500 font-bold">Posture feeds</span>
            <FeedDot label={`Conflict${fpSources.conflict !== "none" ? ` (${fpSources.conflict.toUpperCase()})` : ""}`} state={fpSources.conflict === "none" ? "off" : "live"} />
            <FeedDot label="ACLED" state={fpSources.acled ? "live" : "off"} />
            <FeedDot label="Aviation Wx" state={fpSources.aviationWx ? "live" : "off"} />
            <FeedDot label="GPS (GPSJam)" state={fpSources.gps ? "live" : "down"} />
            <FeedDot label="NOTAMs (DAIP)" state={fpSources.notams === "live" ? "live" : fpSources.notams === "down" ? "down" : "off"} />
          </div>
        )}
        <p className="mt-1">Click a country, strait, board box or your airfield to open it on the board; events are listed, grouped by place, in the panel. Distances, flight times, reach rings (incl. AR), air bridges and CR associations are illustrative coarse SA — nominal figures, no payload / wind / clearance modelling; not a planning product or tasking.</p>
      </details>
    </div>
  );
}

function FeedDot({ label, state }: { label: string; state: "live" | "down" | "off" }) {
  const color = state === "live" ? "#10b981" : state === "down" ? "#ef4444" : "#64748b";
  const title = state === "live" ? "live" : state === "down" ? "unavailable — status UNKNOWN, not 'all clear'" : "not configured / no data";
  return <span className="flex items-center gap-0.5 text-slate-500" title={`${label}: ${title}`}><span style={{ color }}>●</span>{label}</span>;
}

const Z_MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function zStamp(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  return `${String(d.getUTCDate()).padStart(2, "0")} ${Z_MON[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, "0")}${String(d.getUTCMinutes()).padStart(2, "0")}Z`;
}

/** Popup for one GPS test / interference area. */
function GpsAreaPopup({ a, col }: { a: GpsArea; col: string }) {
  const title = a.test ? `GPS test ${a.test}` : a.jamming ? "GPS jamming / interference area" : "GPS notice area";
  const when = a.timing === "now"
    ? "IN EFFECT NOW"
    : `not in effect now${a.next ? ` — next ${zStamp(a.next)}` : ""}`;
  return (
    <div className="text-[12px] font-mono leading-tight max-w-[320px]">
      <div className="font-bold text-sm">{title}</div>
      <div className="text-slate-500">{a.id}{a.locs.length ? ` · ${a.locs.join(" ")}` : ""}</div>
      <div className="mt-0.5 font-bold" style={{ color: a.timing === "now" ? "#b45309" : "#64748b" }}>{when}</div>
      <div className="text-slate-600">
        {[a.window, a.start ? `from ${zStamp(a.start)}` : null, a.until ? `until ${zStamp(a.until)}` : "no end published"].filter(Boolean).join(" · ")}
      </div>
      {a.kind === "disk" ? (
        <table className="mt-1 text-[11px]">
          <tbody>
            {a.rings.map((r, i) => (
              <tr key={i} style={a.approachNm === r.nm ? { color: col, fontWeight: 700 } : undefined}>
                <td className="pr-2 text-right tabular-nums">{r.nm} NM</td>
                <td>{ringLevelLabel(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="mt-1 text-slate-700">Published area{a.floorFt != null ? ` — above FL${Math.round(a.floorFt / 100)}` : " — level not stated"}</div>
      )}
      <div className="mt-1 text-slate-600">
        {a.approachNm != null
          ? (() => {
              const low = a.rings.filter((r) => r.floorFt != null && r.floorFt <= APPROACH_FLOOR_FT)
                .reduce((x, y) => (y.floorFt! < x.floorFt! ? y : x));
              const at = ringLevelLabel(a.rings.find((r) => r.nm === a.approachNm)!).replace(/ and above$/, "");
              const tail = low.nm !== a.approachNm ? `, down to ${ringLevelLabel(low).replace(/ and above$/, "")} inside ${low.nm} NM` : "";
              return `GPS may be unreliable within ${a.approachNm} NM at ${at}${tail} — GPS approaches affected while in effect.`;
            })()
          : a.kind === "disk" ? "No ring reaches approach altitude — enroute only."
          : a.floorFt != null && a.floorFt > APPROACH_FLOOR_FT ? "High-altitude area — approaches not affected." : "Floor not stated — read the NOTAM."}
      </div>
      <details className="mt-1"><summary className="cursor-pointer text-slate-500">NOTAM text</summary><div className="text-slate-700 whitespace-pre-wrap max-h-[140px] overflow-auto">{a.text}</div></details>
      <div className="text-slate-500 mt-1">DoD DAIP (GPS_WAAS) — planning SA, verify with current NOTAMs</div>
    </div>
  );
}

const HOVER_RING = { color: "#7dd3fc", weight: 2.5, opacity: 0.95, fillOpacity: 0, dashArray: "4 3" } as const;
const HOVER_FILL = () => ({ color: "#7dd3fc", weight: 2.5, opacity: 0.95, fill: true, fillColor: "#7dd3fc", fillOpacity: 0.08 });

/** The row under the pointer: a ring at an event, an outline on a country.
 *  Subscribes to the board's hover store on its own, so a mouse move over
 *  the lists re-renders this overlay only. */
function HoverMarks({ store, countriesFc }: { store: HoverStore; countriesFc: CountryFc | null }) {
  const h = useSyncExternalStore(store.subscribe, store.get, store.get);
  const feature = useMemo(() => {
    if (!h.country || !countriesFc) return null;
    const want = normalizeCountryName(h.country).toLowerCase();
    return countriesFc.features.find((x) => [x.properties.name, x.properties.admin].some((n) => n && normalizeCountryName(n).toLowerCase() === want)) ?? null;
  }, [h.country, countriesFc]);
  return (
    <>
      {feature && <GeoJSON key={`hover-${h.country}`} data={feature as unknown as GeoJSON.Feature} interactive={false} style={HOVER_FILL} />}
      {h.evt && <CircleMarker center={[h.evt.lat, h.evt.lon]} radius={16} interactive={false} pathOptions={HOVER_RING} />}
    </>
  );
}
