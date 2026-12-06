// Where a TDY lands — the server half. One door for every writer of a trip's
// coordinates (the trips route, quick capture, the calendar sync): an ICAO
// typed in capitals is resolved as an AIRFIELD through the app's own resolver
// (curated hubs › gateways › OurAirports); anything else goes to the geocoder.
// The answer carries what it matched (`display`), so the person can see where
// the trip landed instead of trusting the text they typed.

import { geocodePlace } from "./geocode";
import { resolveAirfield } from "./resolveAirfield";
import { icaoToken } from "./tripPlace";

export interface TripPlace {
  lat: number;
  lon: number;
  /** Default label when none is typed. */
  label: string;
  /** What the location resolved to, said in words ("Spangdahlem AB (ETAD)",
   *  "Spangdahlem, Bitburg-Prüm, Rhineland-Palatinate, Germany"). */
  display: string;
  via: "airfield" | "geocode";
}

export async function locateTripPlace(location: string): Promise<TripPlace | null> {
  const icao = icaoToken(location);
  if (icao) {
    const af = await resolveAirfield(icao).catch(() => null);
    if (af) {
      const name = af.label || af.place || icao;
      return { lat: af.lat, lon: af.lon, label: location.trim(), display: `${name} (${icao})${af.country ? `, ${af.country}` : ""}`, via: "airfield" };
    }
  }
  const geo = await geocodePlace(location);
  if (!geo) return null;
  return { lat: geo.lat, lon: geo.lon, label: geo.label, display: geo.display ?? geo.label, via: "geocode" };
}
