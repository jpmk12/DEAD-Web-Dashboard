// What an approach / NAVAID NOTAM does to the approach — PURE, dependency-free,
// client-safe (imported by the SITREP signals and the mission-impact layer).
//
// Built from ETAD, 2026-12-13: the board read NMC "no usable precision
// approach" while the ILS was radiating. Three NOTAMs that do NOT take an
// approach away had each matched the outage words:
//   P7950 "RWY 04 ILS FAR FIELD MONITOR OUT OF SERVICE" — the MONITOR is out;
//         the localizer still radiates (CAT II/III normally not authorised).
//   P8966 "OBST LGT OTS ON 32FT AGL TALL RWY 22 ILS GS-MONITOR" — an obstacle
//         light on the glideslope monitor mast; nothing about the approach.
//   V0157 "… NOT AUTHORIZED ILS RWY 22 CATII" — a CAT II restriction; CAT I
//         stays.
// And even a real ILS RWY 04 outage leaves the ILS on RWY 22 — "no usable
// precision approach" needs every end's approach out, which the caller decides.

export type ApproachEffect =
  | "outage"      // the aid / approach is unusable
  | "restricted"  // a category or minimum is withdrawn; the approach remains
  | "advisory"    // a component or lighting note; the approach remains
  | "none";       // not about an approach at all (obstacle, taxiway…)

export interface ApproachRead {
  effect: ApproachEffect;
  /** The aid named ("ILS", "LOC", "TACAN"…), null when none. */
  aid: string | null;
  /** The runway end the text names first ("04", "22L"), null when none. */
  runway: string | null;
  /** One clause saying what it does to the approach. */
  why: string;
}

const OUTAGE_RE = /\bU\/S\b|\bUNSERVICEABLE\b|\bOTS\b|\bOUT OF SERVICE\b|\bOUT OF SVC\b|\bINOP(?:ERATIVE)?\b|\bCLSD\b|\bCLOSED\b|\bNOT\s+AUTH(?:ORIZED)?\b|\bNA\b|\bUNUSABLE\b|\bWITHDRAWN\b|\bSUSPENDED\b|\bDECOMMISSIONED\b/i;
const AID_RE = /\b(ILS|LOC(?:ALIZER)?|GLIDE\s?SLOPE|GS|VOR|TACAN|NDB|DME|PAR|ASR|GCA|RNAV|RNP|GPS|PAPI|VASI|ALS[F]?)\b/i;
const RWY_RE = /\b(?:RWY|RUNWAY)\s*([0-3]?\d[LRC]?)(?:\/[0-3]?\d[LRC]?)?\b/i;
// An ILS monitor (far field, GS / LOC monitor) being out, or the aid running
// unmonitored: the signal is still radiated. Commonly CAT II/III NA.
const MONITOR_RE = /\b(?:FAR\s*FIELD\s+MON(?:ITOR)?|FFM|(?:GS|GP|LOC|LLZ)[\s-]*MON(?:ITOR)?|MONITOR|UNMONITORED|UNMON)\b/i;
// A category or minimum taken away — the approach itself stays (CAT I).
const CAT_RE = /\bCAT\s*(?:II|III|2|3)(?:\s*\/\s*(?:III|3))?[ABC]?\b|\bCATII\b|\bCATIII\b/i;
const CAT_I_ONLY = /\bCAT\s*(?:I|1)\b(?!\s*\/|I)/i;
// The aid named and then said to be out, nothing between but its runway.
const AID_ITSELF_OUT_RE = /\b(?:ILS|LOC|LOCALIZER|GS|GLIDE\s?SLOPE|VOR|TACAN|NDB|DME|PAR)\s+(?:RWY\s*\S+\s+)?(?:U\/S|UNSERVICEABLE|OTS|OUT OF SERVICE|INOP|NOT AVBL|UNAVBL)\b/;
// Lighting and procedure text: a component, never the aid.
const LIGHTING_RE = /\b(?:LGT[A-Z]*|LIGHT[A-Z]*|REIL|RAIL|RAI|PAPI|VASI|ALSF?\d?|MALSR?|SSAL[RF]?|ODALS|RCLL?|TDZL?|HIRL|MIRL|LIRL|THR|THRESHOLD)\b/i;
const CHANGED_RE = /\bPROCEDURE\s+CHANGED\b|\bCHANGED\b.*\bMNM|\bMINIMUMS?\b|\bMNM\b|\bNOTE\b|\bAMDT\b|\bCHART\b/i;
// The NOTAM is about an obstacle (its lighting, its height) — the runway and
// aid it names only place it.
const OBST_LEAD_RE = /^(?:[A-Z]\d{4}\/\d{2}\s+)?(?:NOTAM[NRC]\s+)?(?:E\)\s*)?(?:\[[^\]]*\]\s*)?(?:CAUTION:?\s*)?(?:OBST(?:ACLE)?S?|CRANE|TOWER)\b/i;

function aidName(s: string): string {
  const u = s.toUpperCase().replace(/\s+/g, "");
  if (u.startsWith("LOC")) return "LOC";
  if (u === "GLIDESLOPE" || u === "GS") return "GS";
  return u;
}

/** Read one NOTAM's effect on the approach. */
export function readApproachNotam(text: string): ApproachRead {
  const up = text.toUpperCase();
  const aidM = up.match(AID_RE);
  const aid = aidM ? aidName(aidM[1]) : null;
  const runway = up.match(RWY_RE)?.[1] ?? null;

  if (OBST_LEAD_RE.test(up)) return { effect: "none", aid, runway, why: "an obstacle NOTAM — the aid and runway only place it" };
  if (!OUTAGE_RE.test(up)) {
    return CHANGED_RE.test(up) && aid
      ? { effect: "advisory", aid, runway, why: "procedure or minimums changed — the approach remains" }
      : { effect: aid ? "advisory" : "none", aid, runway, why: aid ? "no outage stated" : "not an approach NOTAM" };
  }
  // The aid ITSELF out ("ILS RWY 22 U/S. CAT II/III NOT AVBL", "ILS U/S DUE
  // MONITOR FAILURE") is an outage whatever else the NOTAM goes on to say —
  // the monitor and CAT readings below are for an aid that still radiates.
  if (aid && AID_ITSELF_OUT_RE.test(up)) return { effect: "outage", aid, runway, why: `${aid}${runway ? ` RWY ${runway}` : ""} unusable` };
  if (MONITOR_RE.test(up)) {
    return { effect: "advisory", aid, runway, why: `${aid ?? "ILS"} monitor out — the aid still radiates; CAT II/III normally not authorised, CAT I usable unless the NOTAM says otherwise` };
  }
  if (CAT_RE.test(up) && !CAT_I_ONLY.test(up)) {
    return { effect: "restricted", aid, runway, why: "CAT II/III not authorised — CAT I approach remains" };
  }
  // A lighting component out (PAPI, approach / threshold lights) raises
  // minimums at most; it does not take the approach away.
  if (LIGHTING_RE.test(up)) {
    return { effect: "advisory", aid, runway, why: "lighting component out — minimums may rise; the approach remains" };
  }
  if (!aid) return { effect: "none", aid, runway, why: "not an approach NOTAM" };
  return { effect: "outage", aid, runway, why: `${aid}${runway ? ` RWY ${runway}` : ""} unusable` };
}

/** True for the approach aids that give a PRECISION approach. */
export const isPrecisionAid = (aid: string | null): boolean => aid === "ILS" || aid === "GS" || aid === "PAR";

/**
 * The runway ends with a precision-approach outage, and whether every known
 * end is covered by one. `ends` = the field's runway-end idents (OurAirports);
 * empty = unknown, and then any precision outage counts as "all" (the
 * conservative read the board has always made — it cannot claim another end).
 */
export function precisionOutageCover(outages: ApproachRead[], ends: string[]): { ends: string[]; all: boolean; others: string[] } {
  const prec = outages.filter((o) => o.effect === "outage" && (isPrecisionAid(o.aid) || o.aid === "LOC"));
  const out = [...new Set(prec.map((o) => o.runway).filter((r): r is string => Boolean(r)).map(norm))];
  if (prec.length === 0) return { ends: [], all: false, others: [] };
  // An outage that names no runway is the field's — every end.
  if (prec.some((o) => !o.runway) || ends.length === 0) return { ends: out, all: true, others: [] };
  const known = [...new Set(ends.map(norm))];
  const others = known.filter((e) => !out.includes(e));
  return { ends: out, all: others.length === 0, others };
}

const norm = (r: string) => r.toUpperCase().replace(/^0(?=\d)/, "");
