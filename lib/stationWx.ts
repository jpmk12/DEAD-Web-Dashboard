// Decoded METAR + TAF for a set of ICAO stations, via the NWS Aviation Weather
// Center JSON API (one batched call each, up to 12 stations per call). Cached
// briefly so multi-station renders don't hammer AWC. Shared by
// /api/weather/metar and the daily snapshot (lib/snapshotAssemble).

import type { StationWx } from "./types";
import { decodeMetar, decodeTaf } from "./metar";
import { fetchWithTimeout } from "./fetchTimeout";
import { airfieldRunways } from "./ourAirports";
import { bestEnd, runwayEnds } from "./crosswind";

const TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { data: Record<string, StationWx>; expires: number }>();

const AWC = "https://aviationweather.gov/api/data";
const HEADERS = { "User-Agent": "DEAD-Dashboard (https://github.com/jpmk12/dead-web-dashboard)", Accept: "application/json" };

export function isValidIcao(s: string): boolean {
  return /^[A-Z0-9]{4}$/.test(s);
}

async function fetchJson(url: string): Promise<unknown[]> {
  const res = await fetchWithTimeout(url, { headers: HEADERS, cache: "no-store" }, 10_000);
  if (!res.ok) throw new Error(`${res.status}`);
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

/** One batch of up to 12 stations. */
async function getBatch(ids: string[], wantXwind: boolean): Promise<{ stations: Record<string, StationWx>; ok: boolean }> {
  const cacheKey = ids.slice().sort().join(",") + (wantXwind ? "|x" : "");
  const hit = cache.get(cacheKey);
  if (hit && hit.expires > Date.now()) return { stations: hit.data, ok: true };

  const idParam = ids.join(",");
  const [metars, tafs] = await Promise.all([
    fetchJson(`${AWC}/metar?ids=${idParam}&format=json`).catch(() => [] as unknown[]),
    fetchJson(`${AWC}/taf?ids=${idParam}&format=json`).catch(() => [] as unknown[]),
  ]);

  // Index source rows by ICAO so we can pair METAR + TAF per station.
  const metarByIcao = new Map<string, unknown>();
  for (const m of metars) {
    const id = (m as { icaoId?: string }).icaoId?.toUpperCase();
    if (id && !metarByIcao.has(id)) metarByIcao.set(id, m); // first = most recent
  }
  const tafByIcao = new Map<string, unknown>();
  for (const t of tafs) {
    const id = (t as { icaoId?: string }).icaoId?.toUpperCase();
    if (id && !tafByIcao.has(id)) tafByIcao.set(id, t);
  }

  const stations: Record<string, StationWx> = {};
  for (const icao of ids) {
    const m = metarByIcao.get(icao);
    const t = tafByIcao.get(icao);
    if (!m && !t) {
      stations[icao] = { icao, metar: null, taf: null, error: "No data reported" };
      continue;
    }
    stations[icao] = {
      icao,
      metar: m ? decodeMetar(m) : null,
      taf: t ? decodeTaf(t) : null,
    };
  }

  if (wantXwind) {
    await Promise.all(ids.map(async (icao) => {
      const m = stations[icao]?.metar;
      if (!m || m.windSpeedKt == null) return;
      const rws = await airfieldRunways(icao).catch(() => []);
      // The BEST end — least crosswind among the ends with a headwind — the
      // SITREP's own rule (lib/crosswind): a field is limited by its better
      // runway, not by whichever end has the most headwind.
      stations[icao].xwind = m.windVariable ? null : bestEnd(runwayEnds(rws), m.windDir, m.windSpeedKt, m.windGustKt);
    }));
  }

  if (metars.length > 0 || tafs.length > 0) cache.set(cacheKey, { data: stations, expires: Date.now() + TTL_MS });
  // Both AWC fetches empty for requested stations = upstream down, not
  // "no weather" — the panel badges it instead of showing a blank strip.
  const ok = metars.length > 0 || tafs.length > 0;
  return { stations, ok };
}

/** Any number of stations, in batches of 12 (AWC's cap). `ok` = at least one batch answered. */
export async function getStationWx(icaosRaw: string[], opts: { xwind?: boolean } = {}): Promise<{ stations: Record<string, StationWx>; ok: boolean }> {
  const ids = Array.from(new Set(icaosRaw.map((s) => s.trim().toUpperCase()).filter(isValidIcao)));
  if (!ids.length) return { stations: {}, ok: true };
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += 12) batches.push(ids.slice(i, i + 12));
  const parts = await Promise.all(batches.map((b) => getBatch(b, !!opts.xwind)));
  return { stations: Object.assign({}, ...parts.map((p) => p.stations)), ok: parts.some((p) => p.ok) };
}
