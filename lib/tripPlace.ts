// Where a TDY lands — the PURE half (client-safe, tested in
// tests/tripPlace.test.ts). 2026-12-06, "I updated my TDY location. The name
// changed but the actual location didn't seem to change because the weather
// doesn't look right": three things made that possible, and this file holds
// the rules for two of them.
//   1. An airfield typed as a TDY location ("ETAD", "OJMS – Muwaffaq Salti")
//      went to a street-address geocoder, which can match anything that shares
//      the letters. An ICAO the user wrote in CAPITALS is an airfield: it is
//      resolved through the app's own airfield door first (lib/tripLocate).
//   2. Two trips covering the same day: the later-starting one drives weather,
//      zone and brief. Editing the other changes nothing anyone sees.
// The third (Glance's "Where you are" cached per user, not per place) is fixed
// in its route with `hereCacheKey`.

/** The ICAO code a TDY location names, or null. Only when written in capitals
 *  — the whole string ("ETAD") or its lead token before a space, comma, dash
 *  or bracket ("ETAD Spangdahlem", "OJMS – Muwaffaq Salti", "KDOV (Dover)").
 *  "Rome" or "Bonn" are towns, never codes. */
export function icaoToken(location: string): string | null {
  const s = (location ?? "").trim();
  const m = /^([A-Z][A-Z0-9]{3})(?=$|[\s,(/–—-])/.exec(s);
  return m ? m[1] : null;
}

export interface TripSpan { id: string; label: string; startDate: string; endDate: string }

/** Every trip covering `today`, the one that drives the dashboard first (the
 *  latest start — the same rule as `getActiveTrip`; ties by list order). */
export function tripsCovering<T extends TripSpan>(trips: T[], today: string): T[] {
  return trips
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t.startDate <= today && t.endDate >= today)
    .sort((a, b) => (a.t.startDate < b.t.startDate ? 1 : a.t.startDate > b.t.startDate ? -1 : a.i - b.i))
    .map(({ t }) => t);
}

/** "49.97°N 6.69°E" — what a trip's coordinates are, so a person can see
 *  where it landed without trusting the label. */
export function latLonLabel(lat: number | null | undefined, lon: number | null | undefined): string {
  if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon)) return "—";
  return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? "N" : "S"} ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? "E" : "W"}`;
}

/** The "Where you are" cache key: who, which device day, and WHERE — the
 *  trip's id and coordinates and home's coordinates. Keyed by user alone, an
 *  edited trip read the old place for up to ten minutes. */
export function hereCacheKey(
  email: string,
  device: string | null,
  trip: { id: string; lat: number; lon: number; label: string } | null,
  home: { lat: number; lon: number } | null,
): string {
  const pt = (lat: number, lon: number) => `${lat.toFixed(4)},${lon.toFixed(4)}`;
  return [email, device ?? "", trip ? `${trip.id}@${pt(trip.lat, trip.lon)}#${trip.label}` : "-", home ? pt(home.lat, home.lon) : "-"].join("|");
}
