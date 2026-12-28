// Cue detectors — the sensor legs (PURE, client-safe, tested in
// tests/cueSensors.test.ts).
//
// What a sensor may say about a cue group, and how it is computed from the
// global military ADS-B picture the I&W boards already fetch once a minute:
//
//   adsb:<class>:<side>:<aor>   aircraft of one class (tanker · bomber ·
//                               airlift · fighter · isr) and side in a
//                               command, today's peak against its own normal
//   cuewp:<chain>-<waypoint>    tankers inside a bridge waypoint's area
//   tanker:<icao> / mob:<icao>  the hub series the I&W assessor records
//
// Disciplines (docs/mockups/themes-v2.html, plan tab):
//   • A sensor can RAISE a group to confirmed, never lower it — most bombers
//     and many tankers fly dark; their absence on ADS-B is not evidence.
//   • A dead feed reads UNKNOWN on its leg, never "nothing seen".
//   • Below LEARNING_DAYS observed days of the series the leg says it is
//     learning and agrees with nothing (one count is not a normal).
//   • Routine is shown, never counted: a known rotation (the operator's list)
//     or an official public-affairs release announcing the move marks the
//     matching posts routine.

import { aorFromCoords, type Aor } from "./aor";
import { haversineKm } from "./geoMath";
import { isTankerType, isMobilityType } from "./aircraftTypes";
import type { ActorSide } from "./postureMoves";
import type { CueHit, CueTemplate } from "./cueGrammar";
import type { CueSensorLeg, CueChain } from "./cueLadder";
import type { Baseline } from "./series";
import type { NewsItem } from "./types";

export type MilClass = "tanker" | "bomber" | "airlift" | "fighter" | "isr" | "other";
export const MIL_CLASSES: readonly MilClass[] = ["tanker", "bomber", "airlift", "fighter", "isr"];

/** Days of a series before its normal is trusted. */
export const LEARNING_DAYS = 7;
/** A count agrees when it is ≥ normal × FACTOR and ≥ normal + floor. */
export const SURGE_FACTOR = 1.5;
const SURGE_FLOOR: Record<MilClass, number> = { tanker: 2, bomber: 1, airlift: 2, fighter: 3, isr: 1, other: 3 };

const BOMBER_RX = /^(?:B52|B1B?|B2A?|B21|TU95|T95|TU160|T160|TU22|TU2M|T22M|H6)$/;
const FIGHTER_RX = /^(?:F15|F15E|F15EX|F16|F18|FA18|F18S|F22|F35|F35A|F35B|F35C|EUFI|RFAL|GRIF|JAS39|SU27|SU30|SU33|SU34|SU35|SU57|MIG29|MIG31|J10|J11|J15|J16|J20|F2TH)$/;
const ISR_RX = /^(?:E3TF|E3CF|E3|E6|E6B|E7|E8|RC35|R135|RC135|P8|P8A|U2|RQ4|Q4|MQ9|MQ4C|EP3|E2|E2D|E2C|A50|KJ2000|KJ500|IL20|TU214R|GLF5|G550|CL60|R1|SENT)$/;
const ADV_RX = /^(?:IL76|IL78|IL20|TU|T95|T160|T22M|SU|MIG|Y20|H6|J1|J2|KJ|A50|AN12|AN26|AN124|A124)/;
const ALLY_RX = /^(?:A400|A332|A330|A310|EUFI|RFAL|GRIF|JAS39|C160|C295|CN35|C27J|VOYG)/;

/** The class of an ADS-B type designator (tar1090 `t`). Unknown → other. */
export function milClass(type: string): MilClass {
  const t = (type ?? "").trim().toUpperCase().replace(/-/g, "");
  if (!t) return "other";
  if (BOMBER_RX.test(t)) return "bomber";
  if (isTankerType(t)) return "tanker";
  if (ISR_RX.test(t)) return "isr";
  if (FIGHTER_RX.test(t)) return "fighter";
  if (isMobilityType(t)) return "airlift";
  return "other";
}

/** The side a type most likely flies for (a mil feed carries allies too). */
export function milSide(type: string): ActorSide {
  const t = (type ?? "").trim().toUpperCase().replace(/-/g, "");
  if (ADV_RX.test(t)) return "adversary";
  if (ALLY_RX.test(t)) return "ally";
  return "us";
}

/** The ADS-B class a detector's groups are judged by. */
export const TEMPLATE_CLASS: Partial<Record<CueTemplate, MilClass>> = {
  tanker_bridge: "tanker", bomber: "bomber", fighter_drag: "fighter", airlift: "airlift", isr: "isr",
};

export interface MilAircraft { type: string; lat: number; lon: number }

export function adsbKey(cls: MilClass, side: ActorSide, aor: Aor): string {
  const s = side === "adversary" || side === "other" ? "adv" : side;
  return `adsb:${cls}:${s}:${aor.toLowerCase()}`;
}

/** Today's counts per adsb key (class × side × command). */
export function adsbCounts(list: MilAircraft[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of list) {
    if (!Number.isFinite(a.lat) || !Number.isFinite(a.lon) || (a.lat === 0 && a.lon === 0)) continue;
    const cls = milClass(a.type);
    if (cls === "other") continue;
    const aor = aorFromCoords(a.lat, a.lon);
    if (aor === "UNKNOWN") continue;
    const k = adsbKey(cls, milSide(a.type), aor);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

// ── Bridge waypoint areas (centre + radius; the chain is in cueLadder) ──

export interface WaypointArea { lat: number; lon: number; km: number }
export const WAYPOINT_AREAS: Record<string, WaypointArea> = {
  "conus-east": { lat: 40.5, lon: -74.5, km: 700 },
  "mid-atlantic": { lat: 45, lon: -25, km: 1600 },
  "europe": { lat: 47, lon: 3, km: 1100 },
  "med": { lat: 36.5, lon: 22, km: 900 },
  "gulf": { lat: 26.5, lon: 51.5, km: 900 },
  "conus-west": { lat: 39, lon: -121, km: 800 },
  "hawaii": { lat: 21.3, lon: -157.9, km: 500 },
  "central-pacific": { lat: 15, lon: 150, km: 900 },
  "west-pacific": { lat: 30, lon: 130, km: 1500 },
  "io-med": { lat: 37, lon: 10, km: 1300 },
  "io-gulf": { lat: 20, lon: 48, km: 1300 },
  "io-dg": { lat: -7.3, lon: 72.4, km: 600 },
  "eu-west": { lat: 51, lon: 4, km: 700 },
  "eu-east": { lat: 51, lon: 23, km: 800 },
};

export function waypointKey(chainId: string, wpId: string): string { return `cuewp:${chainId}-${wpId}`; }

/** Tankers inside each waypoint area of each chain (one aircraft can sit in
 *  two overlapping areas — the areas are wide on purpose). */
export function waypointCounts(list: MilAircraft[], chains: CueChain[]): Record<string, number> {
  const tankers = list.filter((a) => milClass(a.type) === "tanker" && Number.isFinite(a.lat) && Number.isFinite(a.lon));
  const out: Record<string, number> = {};
  for (const c of chains) for (const w of c.waypoints) {
    const area = WAYPOINT_AREAS[w.id];
    if (!area) continue;
    out[waypointKey(c.id, w.id)] = tankers.filter((a) => haversineKm(a.lat, a.lon, area.lat, area.lon) <= area.km).length;
  }
  return out;
}

// ── Judging a count against its normal ──────────────────────────────────

export interface CountRead { count: number; mean: number | null; samples: number; kind: Baseline["kind"]; elevated: boolean; learning: boolean }

export function judgeCount(count: number, base: Baseline, cls: MilClass): CountRead {
  const learning = base.mean == null || base.samples < LEARNING_DAYS;
  const mean = base.mean;
  // Rounded so a bomber where the normal is 0.2 (threshold 1.2) counts at 1.
  const elevated = !learning && mean != null && count > mean && count >= Math.round(Math.max(mean * SURGE_FACTOR, mean + SURGE_FLOOR[cls]));
  return { count, mean, samples: base.samples, kind: base.kind, elevated, learning };
}

const r1 = (n: number) => (Math.round(n * 10) / 10).toString();
function countPhrase(cls: string, where: string, r: CountRead): string {
  const normal = r.mean == null ? "" : ` vs ${r.kind === "weekday" ? "a same-weekday normal" : "a normal"} of ${r1(r.mean)}`;
  return `${r.count} ${cls} on ADS-B ${where}${normal}`;
}

export interface CueSensorInputs {
  /** null = the ADS-B feed did not answer this pass. */
  adsb: Record<string, number> | null;
  waypoints: Record<string, number> | null;
  /** Baselines per key (adsb:, cuewp:, tanker:, mob:). */
  baselines: Record<string, Baseline>;
  /** Today's hub peaks already recorded by the I&W assessor (tanker:<icao>, mob:<icao>). */
  hubs: Record<string, number>;
}

/** The leg for one class/side/command — null when there is nothing to say. */
export function adsbLeg(cls: MilClass, side: ActorSide, aor: Aor, inp: CueSensorInputs): CueSensorLeg | null {
  const key = adsbKey(cls, side, aor);
  if (inp.adsb == null) return { key, agree: false, text: "ADS-B did not answer this pass — UNKNOWN, not quiet" };
  const r = judgeCount(inp.adsb[key] ?? 0, inp.baselines[key] ?? { mean: null, samples: 0, kind: "none" }, cls);
  const where = `in ${aor}`;
  if (r.learning) return { key, agree: false, text: `${countPhrase(cls === "airlift" ? "airlifters" : `${cls}s`, where, r)} — learning (${r.samples} of ${LEARNING_DAYS} days)` };
  if (r.elevated) return { key, agree: true, text: `ADS-B agrees: ${countPhrase(`${cls === "airlift" ? "airlifters" : `${cls}s`}`, where, r)}` };
  return { key, agree: false, text: `${countPhrase(cls === "airlift" ? "airlifters" : `${cls}s`, where, r)} — not above normal (many fly dark; this does not lower the cue)` };
}

/** The leg for a hub the group named (its ICAO), from the hub series. */
export function hubLeg(icao: string, cls: MilClass, inp: CueSensorInputs): CueSensorLeg | null {
  const key = `${cls === "tanker" ? "tanker" : "mob"}:${icao.toLowerCase()}`;
  if (!(key in inp.hubs)) return null;
  const r = judgeCount(inp.hubs[key], inp.baselines[key] ?? { mean: null, samples: 0, kind: "none" }, cls === "tanker" ? "tanker" : "airlift");
  if (r.learning || !r.elevated) return null;
  return { key, agree: true, text: `ADS-B agrees at ${icao}: ${countPhrase(cls === "tanker" ? "tankers" : "mobility aircraft", "within the hub radius", r)}` };
}

/** The bridge leg: tankers above their own normal at ≥ 2 waypoints of the chain. */
export function bridgeLeg(chain: CueChain, inp: CueSensorInputs): CueSensorLeg {
  const key = `bridge:${chain.id}`;
  if (inp.waypoints == null) return { key, agree: false, text: "ADS-B did not answer this pass — UNKNOWN, not quiet" };
  const reads = chain.waypoints
    .filter((w) => WAYPOINT_AREAS[w.id])
    .map((w) => { const k = waypointKey(chain.id, w.id); return { w, r: judgeCount(inp.waypoints![k] ?? 0, inp.baselines[k] ?? { mean: null, samples: 0, kind: "none" }, "tanker") }; });
  const learning = reads.filter((x) => x.r.learning).length;
  const up = reads.filter((x) => x.r.elevated);
  if (up.length >= 2) return { key, agree: true, text: `ADS-B agrees: tankers above normal at ${up.map((x) => `${x.w.name} (${x.r.count} vs ${r1(x.r.mean ?? 0)})`).join(" and ")}` };
  if (learning === reads.length) return { key, agree: false, text: `ADS-B tanker counts along the ${chain.name} are learning (${reads[0]?.r.samples ?? 0} of ${LEARNING_DAYS} days)` };
  const now = reads.map((x) => `${x.w.name} ${x.r.count}`).join(" · ");
  return { key, agree: false, text: `ADS-B tankers along the chain: ${now}${up.length === 1 ? ` — above normal at ${up[0].w.name} only` : " — none above normal"} (does not lower the cue)` };
}

const LEG_AORS: Aor[] = ["CENTCOM", "EUCOM", "INDOPACOM", "AFRICOM", "NORTHCOM", "SOUTHCOM"];
const LEG_SIDES: ActorSide[] = ["us", "ally", "adversary"];
/** Every adsb: key a leg reads (class × side × command). */
export function allAdsbKeys(): string[] {
  return MIL_CLASSES.flatMap((c) => LEG_SIDES.flatMap((s) => LEG_AORS.map((a) => adsbKey(c, s, a))));
}

/** Every leg the ladder can look up, keyed the way readCueDetector asks:
 *  `adsb:<class>:<side>:<aor>`, `bridge:<chain>`, `hub:<class>:<ICAO>`. */
export function buildSensorLegs(inp: CueSensorInputs, chains: CueChain[], icaos: string[] = []): Record<string, CueSensorLeg> {
  const out: Record<string, CueSensorLeg> = {};
  for (const cls of MIL_CLASSES) for (const side of LEG_SIDES) for (const aor of LEG_AORS) {
    const leg = adsbLeg(cls, side, aor, inp);
    if (leg) out[leg.key] = leg;
  }
  for (const c of chains) out[`bridge:${c.id}`] = bridgeLeg(c, inp);
  for (const icao of icaos) for (const cls of ["tanker", "airlift"] as MilClass[]) {
    const leg = hubLeg(icao, cls, inp);
    if (leg) out[`hub:${cls}:${icao.toUpperCase()}`] = leg;
  }
  return out;
}

/** The leg a placed group reads: its hub first (a named field), then the command. */
export function legForGroup(legs: Record<string, CueSensorLeg>, g: { template: CueTemplate; side: ActorSide; aor: Aor; icao: string | null }): CueSensorLeg | null {
  if (g.aor === "UNKNOWN") return null;
  const cls = TEMPLATE_CLASS[g.template];
  // Templates with no ADS-B class read a record leg keyed by template + command.
  if (!cls) return legs[`${g.template}:${g.aor.toLowerCase()}`] ?? null;
  if (g.icao) { const h = legs[`hub:${cls}:${g.icao.toUpperCase()}`]; if (h) return h; }
  return legs[adsbKey(cls, g.side, g.aor)] ?? null;
}

// ── Routine: known rotations and official releases ──────────────────────

export interface KnownRotation {
  id: string;
  /** Short label ("BTF 25-1 at Fairford"). */
  label: string;
  /** The place the rotation is at, matched against the hit's destination / text. */
  place: string;
  /** Asset words that must also appear ("B-52", "bomber"); empty = any. */
  assets: string[];
  /** Last day the rotation runs (yyyy-mm-dd); null = open. */
  until: string | null;
  source: "yours" | "official";
}

export const ROTATION_MAX = 40;

export function sanitizeRotation(raw: unknown): Omit<KnownRotation, "id" | "source"> | string {
  if (!raw || typeof raw !== "object") return "A rotation needs a label and a place.";
  const r = raw as Record<string, unknown>;
  const label = typeof r.label === "string" ? r.label.trim().slice(0, 60) : "";
  const place = typeof r.place === "string" ? r.place.trim().slice(0, 40) : "";
  if (label.length < 3) return "Give the rotation a label of at least 3 characters.";
  if (place.length < 3) return "Name the place the rotation is at (a base or field).";
  const assets = Array.isArray(r.assets) ? r.assets.filter((a): a is string => typeof a === "string").map((a) => a.trim().slice(0, 30)).filter((a) => a.length >= 2).slice(0, 6) : [];
  const until = typeof r.until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.until) ? r.until : null;
  return { label, place, assets, until };
}

const OFFICIAL_HOSTS = /(?:^|\.)(?:af\.mil|army\.mil|navy\.mil|defense\.gov|war\.gov|dvidshub\.net|usafe\.af\.mil|pacaf\.af\.mil|afgsc\.af\.mil|amc\.af\.mil|eucom\.mil|centcom\.mil|indopacom\.mil|gov\.uk|mod\.uk)$/i;
const ANNOUNCE_RX = /\b(?:bomber task force|btf\s*\d|arriv(?:e|es|ed) (?:at|in)|deploy(?:s|ed)? to|forward[- ]deploy(?:s|ed)?|rotation (?:to|at)|in support of)\b/i;
const RELEASE_DESIG_RX = /\b(?:B-?52H?|B-?1B?|B-?2A?|KC-?135R?|KC-?46A?|KC-?10A?|C-?17A?|C-?5M?|F-?15E?X?|F-?16C?|F-?22A?|F-?35A?)(?=s?\b)/gi;
const RELEASE_GENERIC_RX = /\b(?:bombers?|tankers?|airlifters?)\b/gi;
const GENERIC_CLASS: Record<string, string> = { bomber: "bomber", bombers: "bomber", tanker: "tanker", tankers: "tanker", airlifter: "airlift", airlifters: "airlift" };

function hostOf(link: string): string { try { return new URL(link).hostname; } catch { return ""; } }

/** Rotations announced by an official public-affairs source in the pool:
 *  an item from a .mil / DVIDS / MoD host that announces an arrival or
 *  deployment and names an asset and a known place. Kept 21 days. */
export function officialRotations(items: NewsItem[], places: { name: string; rx: RegExp }[], nowMs: number): KnownRotation[] {
  const out: KnownRotation[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    const t = Date.parse(it.pubDate);
    if (!Number.isFinite(t) || nowMs - t > 21 * 86_400_000) continue;
    if (!OFFICIAL_HOSTS.test(hostOf(it.link))) continue;
    const text = `${it.title} ${it.summary ?? ""}`;
    if (!ANNOUNCE_RX.test(text)) continue;
    const desig = [...new Set([...text.matchAll(RELEASE_DESIG_RX)].map((m) => m[0].toUpperCase()))];
    const assets = desig.length ? desig : [...new Set([...text.matchAll(RELEASE_GENERIC_RX)].map((m) => m[0].toLowerCase()))];
    if (!assets.length) continue;
    const place = places.find((p) => p.rx.test(text));
    if (!place) continue;
    const key = `${place.name}|${assets.join(",").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const until = new Date(t + 21 * 86_400_000).toISOString().slice(0, 10);
    out.push({ id: `official:${it.id}`, label: `announced by ${hostOf(it.link)}: “${it.title.slice(0, 80)}”`, place: place.name, assets, until, source: "official" });
  }
  return out;
}

/** Mark the hits a rotation covers as routine (a copy, never mutates). */
export function applyRotations(hits: CueHit[], rotations: KnownRotation[], nowMs: number): CueHit[] {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const live = rotations.filter((r) => !r.until || r.until >= today);
  if (!live.length) return hits;
  return hits.map((h) => {
    if (h.routine) return h;
    const r = live.find((x) => {
      const placeRx = new RegExp(`\\b${x.place.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      const atPlace = (h.place != null && placeRx.test(h.place)) || placeRx.test(h.text);
      if (!atPlace) return false;
      if (!x.assets.length) return true;
      const assetHay = `${h.assets.join(" ")} ${h.text}`.toLowerCase().replace(/-/g, "");
      return x.assets.some((a) => {
        const cls = GENERIC_CLASS[a.toLowerCase()];
        if (cls) return (h.classes as string[]).includes(cls);
        return assetHay.includes(a.toLowerCase().replace(/-/g, ""));
      });
    });
    return r ? { ...h, routine: r.source === "official" ? r.label : `known rotation: ${r.label}` } : h;
  });
}


// ── Record legs (no ADS-B class): conflict zones, State Dept departures ──

export const RECORD_RECENT_DAYS = { airspace: 7, drawdown: 14 } as const;

/** A new FAA / EASA conflict-zone notice placed in a command agrees with an
 *  airspace cue there (issued inside RECORD_RECENT_DAYS.airspace). `live`
 *  false → every command reads UNKNOWN. */
export function airspaceLegs(zones: { id: string; issued: string | null; points: { lat: number; lon: number }[] }[] | null, nowMs: number): Record<string, CueSensorLeg> {
  const out: Record<string, CueSensorLeg> = {};
  for (const aor of LEG_AORS) {
    const key = `airspace:${aor.toLowerCase()}`;
    if (zones == null) { out[key] = { key, agree: false, text: "FAA / EASA conflict-zone feeds did not answer — UNKNOWN, not quiet" }; continue; }
    const fresh = zones.filter((z) => {
      const t = z.issued ? Date.parse(z.issued) : NaN;
      return Number.isFinite(t) && nowMs - t <= RECORD_RECENT_DAYS.airspace * 86_400_000 && z.points.some((p) => aorFromCoords(p.lat, p.lon) === aor);
    });
    out[key] = fresh.length
      ? { key, agree: true, text: `Record agrees: new conflict-zone notice${fresh.length === 1 ? "" : "s"} in ${aor} (${fresh.slice(0, 3).map((z) => z.id).join(", ")})` }
      : { key, agree: false, text: `No new FAA / EASA conflict-zone notice in ${aor} this week (does not lower the cue)` };
  }
  return out;
}

/** An ordered / authorized departure issued inside RECORD_RECENT_DAYS.drawdown
 *  in a command agrees with a drawdown cue there. */
export function drawdownLegs(adv: { country: string; aor: string; orderedDeparture: boolean; authorizedDeparture: boolean; pubDate: string }[] | null, nowMs: number): Record<string, CueSensorLeg> {
  const out: Record<string, CueSensorLeg> = {};
  for (const aor of LEG_AORS) {
    const key = `drawdown:${aor.toLowerCase()}`;
    if (adv == null) { out[key] = { key, agree: false, text: "State Department advisories did not answer — UNKNOWN, not quiet" }; continue; }
    const fresh = adv.filter((a) => {
      const t = Date.parse(a.pubDate);
      return (a.orderedDeparture || a.authorizedDeparture) && Number.isFinite(t) && nowMs - t <= RECORD_RECENT_DAYS.drawdown * 86_400_000 && String(a.aor).toUpperCase().includes(aor);
    });
    out[key] = fresh.length
      ? { key, agree: true, text: `Record agrees: ${fresh.slice(0, 3).map((a) => `${a.orderedDeparture ? "ordered" : "authorized"} departure, ${a.country}`).join("; ")}` }
      : { key, agree: false, text: `No new ordered or authorized departure in ${aor} in ${RECORD_RECENT_DAYS.drawdown} d (does not lower the cue)` };
  }
  return out;
}
