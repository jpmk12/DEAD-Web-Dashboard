// The sensor_daily key namespace — PURE. Every numeric daily series the app
// records is named here, with its DAY POLICY, so a key cannot be invented at
// a call site and the list IS the documentation (the lib/icons.tsx rule:
// one home, one meaning).
//
// Policies (docs/PLAN-TREND-LEARNING.md §2.4):
//   peak — counts and severities keep the day's highest value (the
//          mobility_count rule: a surge at 0900Z that recedes by 1500Z is
//          still that day's fact).
//   last — states and prices keep the latest value (crew availability at
//          0900 that changes by 1500 is not "the day's peak availability").

//   min  — closest ranges keep the day's lowest value (an inspector that
//          closed to 500 m at 0300Z and withdrew by noon still closed to
//          500 m that day).
export type DayPolicy = "peak" | "last" | "min";

export interface SensorKeyDef { prefix: string; policy: DayPolicy; what: string }

export const SENSOR_KEYS: readonly SensorKeyDef[] = [
  // I&W spectrum sensors (cyber/space build)
  { prefix: "pnt",      policy: "peak", what: "GPSJam cells inside an AOI bbox, per problem id" },
  { prefix: "pntcov",   policy: "peak", what: "GPSJam REPORTING cells (any level) inside an AOI bbox — the coverage denominator, per problem id" },
  { prefix: "osky",     policy: "peak", what: "OpenSky military-by-ICAO/callsign aircraft within hub radius (the ADS-B fallback's own series), per problem id" },
  { prefix: "ransom",   policy: "peak", what: "ransomware victims relevant to an AOI, per problem id" },
  // Phase C — per-hub lift and chokepoint acts
  { prefix: "mob",      policy: "peak", what: "mobility aircraft within hub radius, per ICAO" },
  { prefix: "tanker",   policy: "peak", what: "tanker aircraft within hub radius, per ICAO" },
  { prefix: "cpact",    policy: "peak", what: "1 on a day the chokepoint read holds a reported act, per chokepoint id" },
  { prefix: "chatter",  policy: "peak", what: "distinct own-source handles reporting U.S. tanker / airlift lift TOWARD a command in the trailing 72 h (lib/mobilityChatter), per AOR" },
  { prefix: "theme",    policy: "peak", what: "own-source items naming a declared theme in the trailing 24 h (lib/themes), per theme id — the theme's own normal; nothing written when the pool did not answer" },
  // Cue detectors (lib/cueSensors, lib/cuesAssemble)
  { prefix: "adsb",     policy: "peak", what: "military ADS-B aircraft of one class × side inside a command (adsb:<class>:<us|ally|adv>:<aor>) — the cue detectors' sensor leg" },
  { prefix: "cuewp",    policy: "peak", what: "tankers on ADS-B inside a tanker-bridge waypoint area, per chain-waypoint" },
  { prefix: "cue",      policy: "peak", what: "a cue detector's best state rank in a command (0 quiet · 1 routine · 2 lead · 3 corroborated · 4 confirmed), per detector:aor — written only when the pool answered" },
  // Phase B/D — base tempo
  { prefix: "fc",       policy: "peak", what: "observed METAR flight category ordinal (VFR 0 … LIFR 3), per ICAO" },
  { prefix: "taf",      policy: "peak", what: "worst TAF category ordinal forecast for the day, per ICAO" },
  { prefix: "notam",    policy: "peak", what: "active NOTAM count, per ICAO" },
  { prefix: "rwyclose", policy: "peak", what: "1 on a day with a runway-closure window, per ICAO" },
  { prefix: "xwind",    policy: "peak", what: "max crosswind component kt, per ICAO" },
  { prefix: "limfac",   policy: "peak", what: "1 on a day a function read PMC/NMC, per ICAO:function" },
  // Phase E — spectrum environment and markets
  { prefix: "swx",      policy: "peak", what: "NOAA scale ordinal observed that day, G | R | S" },
  { prefix: "kev",      policy: "peak", what: "KEVs added that day naming a declared vendor, per vendor slug" },
  { prefix: "outage",   policy: "peak", what: "max IODA alert level ordinal, per tracked country slug" },
  { prefix: "cfout",    policy: "peak", what: "Cloudflare Radar outage level ordinal (3 red · 2 amber · 1 ended note · 0 nothing), per tracked country ISO2" },
  { prefix: "bgp",      policy: "peak", what: "Cloudflare Radar BGP routing level ordinal (3 red high-confidence hijack · 2 amber · 1 note · 0 nothing), per tracked country ISO2" },
  { prefix: "nflow",    policy: "last", what: "Cloudflare Radar NetFlows hour-matched traffic ratio ×100 (100 = normal), per tracked country ISO2 — nothing written while learning / stale / dead" },
  { prefix: "nflowdrop", policy: "last", what: "Cloudflare Radar NetFlows drop below the hour-matched normal ×100 in RANGE units (MIN0_MAX series; 0 = normal, 70+ = collapsed), per tracked country ISO2" },
  { prefix: "px",       policy: "last", what: "daily close, per symbol" },
  // Counterspace posture (docs/PLAN-SPACE-CYBER-ASK.md §2)
  { prefix: "rpo",      policy: "peak", what: "inspector-fleet manoeuvres detected that day, per actor ISO3" },
  { prefix: "prox",     policy: "min",  what: "closest range (km) from any inspector to a declared asset that day, per actor ISO3" },
];

const BY_PREFIX = new Map(SENSOR_KEYS.map((k) => [k.prefix, k]));

/** Build a registered key. Parts are lower-cased and slugged (`:`-safe). */
export function sensorKey(prefix: string, ...parts: string[]): string {
  return [prefix, ...parts.map(slug)].join(":");
}

export function slug(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z0-9=.+-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "x";
}

/** The registered definition for a key, or null when its prefix is unknown. */
export function sensorKeyDef(key: string): SensorKeyDef | null {
  const prefix = key.split(":")[0];
  return BY_PREFIX.get(prefix) ?? null;
}

export function isRegisteredSensorKey(key: string): boolean {
  return sensorKeyDef(key) != null;
}
