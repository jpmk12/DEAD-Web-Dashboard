// The daily snapshot's map (PURE, tested in tests/snapshotMap.test.ts): a
// static SVG drawn from the Natural Earth borders the Crisis map already
// ships (public/geo/countries-110m.json), so it needs no map tiles and draws
// on a machine with no Internet. Countries in the posture watch are tinted by
// their posture (countryPostures / postureFor — the Crisis map's own rule;
// an unwatched country is plain land, never green); your airfields are
// squares with their ICAO; events are dots coloured by severity.
//
// The view fits the points (with a margin and a minimum span) on an
// equirectangular projection scaled by cos(mid-latitude), so the AO fills
// the picture instead of a world map with a few specks on it. Countries
// whose box misses the view are not drawn — the file stays small.

import { countryPostures, postureFor, type CountryFeatureProps } from "./commandOverlay";
import type { Severity } from "./severity";

export interface MapFeature {
  properties: CountryFeatureProps;
  geometry: { type: "Polygon" | "MultiPolygon"; coordinates: number[][][] | number[][][][] } | null;
}

export interface MapPoint {
  lat: number;
  lon: number;
  label: string;
  kind: "field" | "event";
  tone: "r" | "a" | "g" | "u" | "s";
}

export interface SnapshotMapInput {
  features: MapFeature[];
  postures: { kind?: string; country?: string; label?: string; composite: Severity }[];
  points: MapPoint[];
  width?: number;
}

export interface MapView { lonMin: number; lonMax: number; latMin: number; latMax: number }

const PAD_DEG = 6;
const MIN_LON_SPAN = 40;
const MIN_LAT_SPAN = 24;
const WORLD: MapView = { lonMin: -170, lonMax: 180, latMin: -55, latMax: 75 };

const TONE: Record<MapPoint["tone"], string> = { r: "#ef4444", a: "#f59e0b", g: "#34d399", u: "#94a3b8", s: "#38bdf8" };
const FILL: Record<Severity, { c: string; o: number }> = {
  red: { c: "#ef4444", o: 0.32 }, amber: { c: "#f59e0b", o: 0.26 }, unknown: { c: "#94a3b8", o: 0.18 }, green: { c: "#10b981", o: 0.16 },
};

const escXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const valid = (p: MapPoint) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && !(p.lat === 0 && p.lon === 0);

/** The view that holds every point, padded, never narrower than a theatre. */
export function fitView(points: MapPoint[]): MapView {
  const pts = points.filter(valid);
  if (!pts.length) return WORLD;
  let lonMin = Math.min(...pts.map((p) => p.lon)) - PAD_DEG;
  let lonMax = Math.max(...pts.map((p) => p.lon)) + PAD_DEG;
  let latMin = Math.min(...pts.map((p) => p.lat)) - PAD_DEG;
  let latMax = Math.max(...pts.map((p) => p.lat)) + PAD_DEG;
  if (lonMax - lonMin < MIN_LON_SPAN) { const c = (lonMin + lonMax) / 2; lonMin = c - MIN_LON_SPAN / 2; lonMax = c + MIN_LON_SPAN / 2; }
  if (latMax - latMin < MIN_LAT_SPAN) { const c = (latMin + latMax) / 2; latMin = c - MIN_LAT_SPAN / 2; latMax = c + MIN_LAT_SPAN / 2; }
  return { lonMin: Math.max(-180, lonMin), lonMax: Math.min(180, lonMax), latMin: Math.max(-85, latMin), latMax: Math.min(85, latMax) };
}

type Ring = number[][];
function ringsOf(g: MapFeature["geometry"]): Ring[] {
  if (!g) return [];
  if (g.type === "Polygon") return g.coordinates as Ring[];
  return (g.coordinates as Ring[][]).flat();
}

export function snapshotMapSvg(input: SnapshotMapInput): string {
  const W = input.width ?? 960;
  const view = fitView(input.points);
  const k = Math.cos((((view.latMin + view.latMax) / 2) * Math.PI) / 180);
  const spanX = (view.lonMax - view.lonMin) * k;
  const spanY = view.latMax - view.latMin;
  const scale = W / spanX;
  const H = Math.round(spanY * scale);
  const x = (lon: number) => ((lon - view.lonMin) * k * scale).toFixed(1);
  const y = (lat: number) => ((view.latMax - lat) * scale).toFixed(1);
  const postures = countryPostures(input.postures);

  const paths: string[] = [];
  for (const f of input.features) {
    const rings = ringsOf(f.geometry);
    if (!rings.length) continue;
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const r of rings) for (const [lo, la] of r) { if (lo < a) a = lo; if (lo > b) b = lo; if (la < c) c = la; if (la > d) d = la; }
    if (b < view.lonMin - 2 || a > view.lonMax + 2 || d < view.latMin - 2 || c > view.latMax + 2) continue;
    const dPath = rings.map((r) => r.map(([lo, la], i) => `${i ? "L" : "M"}${x(lo)} ${y(la)}`).join("") + "Z").join("");
    const sev = postureFor(f.properties, postures);
    const fill = sev ? `fill="${FILL[sev].c}" fill-opacity="${FILL[sev].o}"` : `fill="#1e293b" fill-opacity="0.55"`;
    paths.push(`<path d="${dPath}" ${fill} stroke="#475569" stroke-width="0.6"><title>${escXml(f.properties.admin || f.properties.name)}${sev ? ` · posture ${sev.toUpperCase()}` : ""}</title></path>`);
  }

  const marks: string[] = [];
  const inView = (p: MapPoint) => valid(p) && p.lon >= view.lonMin && p.lon <= view.lonMax && p.lat >= view.latMin && p.lat <= view.latMax;
  for (const p of input.points.filter((q) => q.kind === "event" && inView(q))) {
    marks.push(`<circle cx="${x(p.lon)}" cy="${y(p.lat)}" r="4" fill="${TONE[p.tone]}" fill-opacity="0.85" stroke="#020617" stroke-width="1"><title>${escXml(p.label)}</title></circle>`);
  }
  const fields = input.points.filter((q) => q.kind === "field" && inView(q)).slice(0, 30);
  for (const p of fields) {
    const px = Number(x(p.lon)), py = Number(y(p.lat));
    marks.push(`<rect x="${(px - 4).toFixed(1)}" y="${(py - 4).toFixed(1)}" width="8" height="8" fill="${TONE[p.tone]}" stroke="#f8fafc" stroke-width="1.2"><title>${escXml(p.label)}</title></rect>`);
    marks.push(`<text x="${(px + 7).toFixed(1)}" y="${(py + 4).toFixed(1)}" font-size="11" font-family="ui-monospace,Menlo,Consolas,monospace" font-weight="700" fill="#f1f5f9" stroke="#020617" stroke-width="3" paint-order="stroke">${escXml(p.label)}</text>`);
  }
  const outside = input.points.filter((q) => valid(q) && !inView(q)).length;
  const note = outside ? `<text x="8" y="${H - 8}" font-size="10" fill="#94a3b8" font-family="ui-sans-serif,system-ui,sans-serif">${outside} point${outside === 1 ? "" : "s"} outside this view</text>` : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Map of your airfields, posture and events" style="display:block;background:#0b1220;border-radius:10px">`
    + `<g>${paths.join("")}</g><g>${marks.join("")}</g>${note}</svg>`;
}
