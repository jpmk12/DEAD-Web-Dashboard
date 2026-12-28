// Cue detectors — the grammar (PURE, client-safe, tested in tests/cueGrammar.test.ts).
//
// A theme counts words; a first cue is ONE specific sentence: "4x KC-46
// departed Pease, heading east, filed for Lajes". A detector reads a post as
// WHAT (an aircraft, a callsign family) + DOING (a movement phrase within
// 150 characters of it) + WHERE (the place decides the command), minus NOT
// (history, contracts, airshows, crashes…), and files announced rotations
// and exercises as ROUTINE — listed, never counted. The judgement of how sure
// (lead → corroborated → confirmed) lives in lib/cueLadder.ts.
//
// The vocabulary is the lift-chatter grammar's (lib/mobilityChatter.ts):
// airframes, movement phrases, the oil-tanker / aviation context gates, the
// place catalogue and the destination-first command placement are imported,
// never copied, so a fix there is a fix here. This module adds bombers,
// fighters, callsign families, exclusions and the four templates.

import type { NewsItem } from "./types";
import { aorFromName, type Aor } from "./aor";
import type { ActorSide } from "./postureMoves";
import {
  AIRFRAMES, AVIATION_CONTEXT, STRONG_AVIATION, VESSEL_CONTEXT, MARITIME_CONTEXT, MOVEMENT, MOVEMENT_NEAR_CHARS,
  EXERCISE, COMBAT_TYPE, AWAY, placesIn, placesWithOwn, resolveChatterAor, statedCount, makePlace, escapeRx,
  type OwnPlace, type PlaceDef,
} from "./mobilityChatter";

export type CueTemplate = "tanker_bridge" | "bomber" | "fighter_drag" | "airlift" | "isr" | "airspace" | "carrier" | "drawdown";
export const CUE_TEMPLATES: readonly CueTemplate[] = ["tanker_bridge", "bomber", "fighter_drag", "airlift", "isr", "airspace", "carrier", "drawdown"];
export const CUE_TEMPLATE_LABEL: Record<CueTemplate, string> = {
  tanker_bridge: "Tanker bridge", bomber: "Bomber movement", fighter_drag: "Fighter drag", airlift: "Airlift flow",
  isr: "ISR orbit", airspace: "Airspace / NOTAM", carrier: "Carrier / ARG move", drawdown: "Drawdown",
};

/** What would change the call, per template — shown on the detector page
 *  and carried as the falsifier of the I&W indicator (phase 4). */
export const CUE_FALSIFIER: Record<CueTemplate, { dismiss: string; strengthen: string }> = {
  tanker_bridge: {
    dismiss: "the tankers are named in a published exercise, reported returning within 48 h, or ADS-B tanker counts at the waypoints fall back under normal for 24 h",
    strengthen: "tankers reported or seen at the next waypoints toward the end of the chain; fighter drags or airlift flow on the same chain; an airspace change at the end of the chain",
  },
  bomber: {
    dismiss: "the move matches an announced Bomber Task Force or exercise, or the bombers are reported departing home within 72 h",
    strengthen: "a field with no announced rotation, a type change (B-2s where B-52s usually go), or bombers arriving while another cue is lit in the same command",
  },
  fighter_drag: {
    dismiss: "the fighters are named in a published exercise or a delivery / ferry flight, or turn back",
    strengthen: "the drag rides a lit tanker bridge, or several cells cross toward the same command inside 72 h",
  },
  airlift: {
    dismiss: "the flow is a scheduled channel mission or an announced exercise, or ADS-B mobility counts stay at normal",
    strengthen: "C-17 / C-5 flow into the command on consecutive days, with tankers or fighters arriving there too",
  },
  isr: {
    dismiss: "the orbit is a standing, routine track (the same area on most days), or the aircraft is named in an exercise",
    strengthen: "a NEW orbit area, several ISR types over the same country inside 72 h, or ISR alongside a tanker bridge into the command",
  },
  airspace: {
    dismiss: "the closure is weather, a labour action or a scheduled event, or it lifts inside 24 h",
    strengthen: "a conflict-zone notice for the same area, airlines rerouting around it, or GPS interference new there",
  },
  carrier: {
    dismiss: "a scheduled deployment, a port visit or a homecoming; or the group is reported turning back",
    strengthen: "an early departure, a transit toward the command (Suez, Gibraltar, Malacca, Hormuz), or two groups in the same command",
  },
  drawdown: {
    dismiss: "a routine staffing change or a holiday closure, or the advisory is lifted",
    strengthen: "an ordered departure in effect (State Department), several embassies drawing down, or airlines suspending flights to the country",
  },
};

/** Posts older than this are not read at all (the pool's own window). */
export const CUE_HISTORY_DAYS = 14;
const DAY = 86_400_000;

export type AssetClass = "tanker" | "airlift" | "bomber" | "fighter" | "isr" | "airspace" | "naval" | "drawdown";
export interface CueAsset { id: string; cls: AssetClass; side: ActorSide; actor: string; rx: RegExp; generic?: boolean; callsign?: boolean }

const US = { side: "us" as ActorSide, actor: "United States" };

// ── Assets ──────────────────────────────────────────────────────────────

/** Tankers and airlifters: the lift-chatter grammar's own airframe list. */
const LIFT_ASSETS: CueAsset[] = AIRFRAMES.map((a) => ({ id: a.id, cls: a.cls, side: a.side, actor: a.actor, rx: a.rx, generic: a.generic, callsign: a.id === "REACH" }));

/** Bombers. Nicknames only where they cannot be anything else: "BONE" and
 *  "BUFF" are matched in capitals; "Bear" only as "Bear bomber(s)" / "Bear-H";
 *  "Spirit" and "Lancer" are never read alone (a B-2 / B-1B designator is). */
export const BOMBER_ASSETS: CueAsset[] = [
  { id: "B-52", cls: "bomber", ...US, rx: /\bB-?52[HJ]?s?\b|\bStratofortress(?:es)?\b/i },
  { id: "B-52", cls: "bomber", ...US, rx: /\bBUFFs?\b/ },
  { id: "B-1B", cls: "bomber", ...US, rx: /\bB-1B?s?\b|\bB1Bs?\b/i },
  { id: "B-1B", cls: "bomber", ...US, rx: /\bBONEs?\b/ },
  { id: "B-2", cls: "bomber", ...US, rx: /\bB-2A?s?\b|\bB2 (?:bombers?|spirits?)\b/i },
  { id: "B-21", cls: "bomber", ...US, rx: /\bB-21s?\b/i },
  { id: "Tu-95", cls: "bomber", side: "adversary", actor: "Russia", rx: /\bTu-?95(?:MSM?|MS)?s?\b|\bBear(?:-H)? bombers?\b|\bBear-H\b/i },
  { id: "Tu-160", cls: "bomber", side: "adversary", actor: "Russia", rx: /\bTu-?160M?s?\b/i },
  { id: "Tu-22M", cls: "bomber", side: "adversary", actor: "Russia", rx: /\bTu-?22M3?s?\b/i },
  { id: "H-6", cls: "bomber", side: "adversary", actor: "China", rx: /\bH-6[KNJ]?s?\b/ },
  { id: "bomber", cls: "bomber", ...US, generic: true, rx: /\b(?:strategic |heavy )?bombers?\b/i },
];
/** "bomber" alone is a suicide bomber far more often than a B-52. */
const NOT_AIR_BOMBER = /\b(?:suicide|car|truck|would-be|alleged|marathon|bomber jackets?)\s+bombers?\b|\bbomber jackets?\b|\bsuicide\b/i;

/** U.S. fighters (fighter drags and fighter moves). The generic is a phrase
 *  ("fighter jets"), never "fighters" — "Hezbollah fighters" is not aviation. */
export const FIGHTER_ASSETS: CueAsset[] = [
  { id: "F-15E", cls: "fighter", ...US, rx: /\bF-?15E[XS]?s?\b|\bStrike Eagles?\b/i },
  { id: "F-15", cls: "fighter", ...US, rx: /\bF-?15(?:C|D|EX)?s?\b/i },
  { id: "F-16", cls: "fighter", ...US, rx: /\bF-?16(?:C|CJ|CM|D|V)?s?\b|\bViper(?:s)? jets?\b/i },
  { id: "F-22", cls: "fighter", ...US, rx: /\bF-?22A?s?\b|\bRaptors?\b(?=[^.]{0,40}\b(?:jets?|fighters?|aircraft|squadron|USAF|deploy|arriv|land))/i },
  { id: "F-35", cls: "fighter", ...US, rx: /\bF-?35[ABC]?s?\b/i },
  { id: "A-10", cls: "fighter", ...US, rx: /\bA-?10C?s?\b|\bWarthogs?\b/i },
  { id: "F/A-18", cls: "fighter", ...US, rx: /\bF\/A-?18[EF]?s?\b|\bSuper Hornets?\b|\bEA-?18Gs?\b|\bGrowlers?\b(?=[^.]{0,40}\b(?:jets?|aircraft|squadron|deploy|arriv|land))/i },
  { id: "fighter jets", cls: "fighter", ...US, generic: true, rx: /\bfighter (?:jets?|aircraft|squadrons?)\b|\bstrike fighters?\b/i },
];

/** ISR aircraft — U.S., allied and adversary. Nicknames only with a type
 *  word nearby; the Global Hawk callsign FORTE and RC-135 HOMER / JAKE in
 *  capitals. */
export const ISR_ASSETS: CueAsset[] = [
  { id: "RC-135", cls: "isr", ...US, rx: /\bRC-?135[VWSU]?s?\b|\bRivet Joints?\b|\bCobra Ball\b|\bCombat Sent\b/i },
  { id: "RC-135", cls: "isr", ...US, rx: /\b(?:HOMER|JAKE)\s?\d{2}\b/ },
  { id: "E-3", cls: "isr", ...US, rx: /\bE-?3[ABCDFG]?s?\b(?=[^.]{0,60}\b(?:AWACS|Sentry|orbit|station|airborne|over|off|near))|\bAWACS\b|\bE-?3 Sentry\b/i },
  { id: "E-7", cls: "isr", ...US, rx: /\bE-?7A?s?\b(?=[^.]{0,40}\b(?:Wedgetail|AEW|orbit|station|airborne|over|off|near))|\bWedgetails?\b/i },
  { id: "P-8", cls: "isr", ...US, rx: /\bP-?8[AI]?s?\b|\bPoseidons?\b(?=[^.]{0,40}\b(?:aircraft|patrol|orbit|station|over|off|near))/i },
  { id: "RQ-4", cls: "isr", ...US, rx: /\bRQ-?4[AB]?s?\b|\bGlobal Hawks?\b|\bFORTE\s?\d{2}\b/i },
  { id: "MQ-4C", cls: "isr", ...US, rx: /\bMQ-?4C?s?\b|\bTritons?\b(?=[^.]{0,40}\b(?:drone|UAV|orbit|station|over|off))/i },
  { id: "MQ-9", cls: "isr", ...US, rx: /\bMQ-?9[AB]?s?\b|\bReapers?\b(?=[^.]{0,40}\b(?:drone|UAV|orbit|over|shot|lost|station))/i },
  { id: "U-2", cls: "isr", ...US, rx: /\bU-?2S?\b(?=[^.]{0,40}\b(?:Dragon Lady|spy plane|orbit|over|airborne|recon))|\bDragon Lady\b/i },
  { id: "EP-3", cls: "isr", ...US, rx: /\bEP-?3E?s?\b/i },
  { id: "E-8", cls: "isr", ...US, rx: /\bE-?8C?s?\b(?=[^.]{0,40}\bJSTARS\b)|\bJSTARS\b/i },
  { id: "Il-20", cls: "isr", side: "adversary", actor: "Russia", rx: /\bIl-?20M?s?\b/i },
  { id: "A-50", cls: "isr", side: "adversary", actor: "Russia", rx: /\bA-?50U?s?\b(?=[^.]{0,60}\b(?:AWACS|Beriev|radar|aircraft|shot|orbit))|\bBeriev A-?50\b/i },
  { id: "KJ-500", cls: "isr", side: "adversary", actor: "China", rx: /\bKJ-?(?:500|2000|200)s?\b|\bY-?[89] ?(?:ELINT|ASW)\b/i },
  { id: "spy plane", cls: "isr", ...US, generic: true, rx: /\b(?:spy|reconnaissance|surveillance|recon|ISR) (?:planes?|aircraft|flights?|drones?)\b/i },
];

/** Airspace — not an aircraft: the thing that closes or reroutes. */
export const AIRSPACE_ASSETS: CueAsset[] = [
  { id: "airspace", cls: "airspace", side: "other", actor: "Airspace", rx: /\bairspace\b/i },
  { id: "NOTAM", cls: "airspace", side: "other", actor: "Airspace", rx: /\bNOTAMs?\b/ },
  { id: "FIR", cls: "airspace", side: "other", actor: "Airspace", rx: /\b(?:FIR|flight information region)\b/ },
  { id: "flights", cls: "airspace", side: "other", actor: "Airspace", generic: true, rx: /\b(?:commercial |civil(?:ian)? |passenger )?(?:flights|airlines|air traffic|carriers)\b/i },
];
const AIRSPACE_MOVES: RegExp[] = [
  /\bclos(?:ed|es|ing|ure|ures)\b/i, /\bshut(?:s| down)?\b/i, /\brestrict(?:ed|ion|ions|s)\b/i, /\bsuspend(?:ed|s|ing)?\b/i, /\bsuspension\b/i,
  /\breroute(?:d|s)?\b|\brerouting\b/i, /\bdivert(?:ed|ing|s)?\b/i, /\bavoid(?:ing|ed|s)?\b/i, /\bno-?fly\b/i, /\bhalt(?:ed|s)?\b/i, /\bgrounded\b/i, /\bcancell?ed\b/i,
];
const AIRSPACE_NOT: LabeledRx[] = [
  { label: "weather", rx: /\b(?:storm|snow|fog|hurricane|typhoon|blizzard|volcan(?:o|ic)|ash cloud|weather)\b/i },
  { label: "labour action", rx: /\b(?:walkout|industrial action|controllers'? strike|pilots'? strike|staff strike|strike action|union)\b/i },
  { label: "scheduled event", rx: /\b(?:air ?show|parade|summit|olympics|world cup|state visit|inauguration|rocket launch|space launch)\b/i },
];

/** Naval groups — carriers, amphibious groups, named U.S. hulls. */
export const NAVAL_ASSETS: CueAsset[] = [
  { id: "carrier", cls: "naval", ...US, rx: /\b(?:aircraft )?carrier strike group\b|\bCSG(?:-| )?\d{1,2}\b|\bCVN-?\d{2}\b|\b(?:supercarrier|aircraft carrier)s?\b/i },
  { id: "ARG / MEU", cls: "naval", ...US, rx: /\bamphibious ready group\b|\bARG\b|\b\d{2}(?:st|nd|rd|th) MEU\b|\bMEU\b|\bLH[AD]-?\d{1,2}\b/ },
  { id: "USS", cls: "naval", ...US, rx: /\bUSS [A-Z][A-Za-z.]+(?: [A-Z][A-Za-z.]+){0,2}/ },
  { id: "PLAN carrier", cls: "naval", side: "adversary", actor: "China", rx: /\b(?:Liaoning|Shandong|Fujian)\b(?=[^.]{0,60}\b(?:carrier|group|strait|sailed|transit))/ },
  { id: "Kuznetsov", cls: "naval", side: "adversary", actor: "Russia", rx: /\bAdmiral Kuznetsov\b/ },
];
const NAVAL_MOVES: RegExp[] = [
  /\btransit(?:ed|ing|s)?\b/i, /\bpassed through\b/i, /\bentered\b/i, /\bsail(?:ed|s|ing)\b/i, /\bsteam(?:ed|ing|s)\b/i, /\bunderway\b/i,
  /\bdepart(?:ed|ing|s)\b/i, /\barriv(?:ed|es|ing)\b/i, /\bdeploy(?:ed|ing|s)?\b/i, /\bheading (?:to|for|toward|towards|east|west|north|south)\b/i, /\bmoved? (?:to|into)\b/i,
  /\bleft (?:port|Norfolk|San Diego|Yokosuka|Rota|Bremerton|Mayport|Pearl Harbor)\b/i, /\bearly\b(?=[^.]{0,30}\b(?:departure|deploy))/i, /\breposition(?:ed|ing|s)?\b/i, /\bsurge[sd]?\b/i,
];
const NAVAL_ROUTINE: LabeledRx[] = [
  { label: "port visit", rx: /\bport (?:visit|call)\b|\bliberty\b/i },
  { label: "homecoming", rx: /\bhomecoming\b|\breturn(?:s|ed)? home\b|\bback (?:in|to) (?:Norfolk|San Diego|homeport)\b/i },
  { label: "scheduled deployment", rx: /\bscheduled (?:deployment|deploy)\b|\bregularly scheduled\b|\bplanned deployment\b/i },
];
const NAVAL_PLACES: PlaceDef[] = [
  makePlace("Suez Canal", "CENTCOM", ["Suez", "Suez Canal"]), makePlace("Strait of Gibraltar", "EUCOM", ["Gibraltar"]),
  makePlace("Strait of Malacca", "INDOPACOM", ["Malacca"]), makePlace("Strait of Hormuz", "CENTCOM", ["Hormuz"]),
  makePlace("Bab-el-Mandeb", "CENTCOM", ["Bab el Mandeb", "Bab-el-Mandeb", "Bab al-Mandab"]), makePlace("Red Sea", "CENTCOM", ["Red Sea"]),
  makePlace("Arabian Sea", "CENTCOM", ["Arabian Sea", "North Arabian Sea"]), makePlace("Eastern Mediterranean", "EUCOM", ["Eastern Mediterranean", "East Med"]),
  makePlace("South China Sea", "INDOPACOM", ["South China Sea"]), makePlace("Taiwan Strait", "INDOPACOM", ["Taiwan Strait"]),
  makePlace("Philippine Sea", "INDOPACOM", ["Philippine Sea"]), makePlace("Norfolk", "NORTHCOM", ["Norfolk"]), makePlace("San Diego", "NORTHCOM", ["San Diego"]),
  makePlace("Yokosuka", "INDOPACOM", ["Yokosuka"]), makePlace("Souda Bay", "EUCOM", ["Souda Bay"]), makePlace("Bahrain", "CENTCOM", ["Bahrain", "Manama"]),
];

/** Drawdown — staff, embassies, nationals, airlines leaving a country. */
export const DRAWDOWN_ASSETS: CueAsset[] = [
  { id: "ordered departure", cls: "drawdown", side: "other", actor: "Diplomatic", rx: /\b(?:ordered|authori[sz]ed) departure\b/i },
  { id: "embassy", cls: "drawdown", side: "other", actor: "Diplomatic", rx: /\bembass(?:y|ies)\b|\bconsulates?\b/i },
  { id: "staff", cls: "drawdown", side: "other", actor: "Diplomatic", rx: /\bnon-?(?:emergency|essential) (?:personnel|staff|employees|government employees)\b|\bdiplomats?\b|\bdependents?\b|\bfamily members\b/i },
  { id: "nationals", cls: "drawdown", side: "other", actor: "Diplomatic", rx: /\b(?:citizens|nationals|expats|expatriates)\b/i },
  { id: "airlines", cls: "drawdown", side: "other", actor: "Diplomatic", generic: true, rx: /\bairlines?\b|\bflights to\b/i },
];
const DRAWDOWN_MOVES: RegExp[] = [
  /\bdepart(?:ure|ed|ing)?\b/i, /\bleav(?:e|ing)\b/i, /\bevacuat(?:e|ed|es|ing|ion)\b/i, /\bwithdr(?:aw|ew|awn|awal)\b/i, /\bpull(?:ed|s|ing)? out\b/i,
  /\bsuspend(?:ed|s|ing)?\b/i, /\bclos(?:e|ed|es|ing|ure)\b/i, /\brelocat(?:e|ed|ing|ion)\b/i, /\b(?:told|urged|advised|ordered) to (?:leave|depart|shelter)\b/i, /\breduc(?:e|ed|ing) (?:staff|presence)\b/i,
];
const DRAWDOWN_NOT: LabeledRx[] = [
  { label: "holiday / routine closure", rx: /\b(?:holiday|weekend|public holiday|for the day|until (?:monday|tuesday|wednesday|thursday|friday)|routine)\b/i },
  { label: "visa / consular service", rx: /\bvisa (?:services?|appointments?)\b|\bpassport services?\b/i },
];

/** Every non-generic asset any template reads — the author-tier specificity test. */
export const ALL_SPECIFIC_ASSETS: CueAsset[] = [...LIFT_ASSETS, ...BOMBER_ASSETS, ...FIGHTER_ASSETS, ...ISR_ASSETS, ...NAVAL_ASSETS.filter((a) => a.id !== "USS")].filter((a) => !a.generic);

// ── Phrases ─────────────────────────────────────────────────────────────

export interface LabeledRx { label: string; rx: RegExp }

/** Never a movement cue, whatever else the post says. */
const COMMON_NOT: LabeledRx[] = [
  { label: "history", rx: /\bon this day\b|\banniversary\b|\bmuseum\b|\bfirst flight\b|\bhistoric(?:al)? photo\b|\bthrowback\b|\b#?tbt\b|\byears ago\b/i },
  { label: "airshow / flyover", rx: /\bair ?show\b|\bfly-?over\b|\bfly-?past\b|\bflypast\b|\bsuper bowl\b|\bopen house\b/i },
  { label: "contract / budget", rx: /\bcontract(?:s|ed|or)?\b|\bawarded\b|\bbudget\b|\bprocurement\b|\bupgrades?\b|\bmoderniz(?:e|ed|ation)\b|\bmodernis(?:e|ed|ation)\b|\bacquisition\b/i },
  { label: "crash / mishap", rx: /\bcrash(?:ed|es)?\b|\bmishap\b|\bejected\b|\bemergency landing\b/i },
  { label: "retirement", rx: /\bretire(?:d|s|ment)?\b|\bboneyard\b|\bdivest(?:ed|iture)?\b/i },
];
/** Shown, never counted: a published rotation or exercise. */
const COMMON_ROUTINE: LabeledRx[] = [
  { label: "exercise", rx: EXERCISE },
  { label: "named exercise", rx: /\b(?:Global Thunder|Red Flag|Cope (?:North|Thunder|India|Tiger)|BALTOPS|Arctic Challenge|Northern Edge|Valiant Shield|RIMPAC|Talisman Sabre|Steadfast (?:Noon|Defender)|Agile Spirit|Juniper Oak|Freedom Flag|Pitch Black|Ramstein Flag)\b/i },
];
const BOMBER_ROUTINE: LabeledRx[] = [
  { label: "announced Bomber Task Force", rx: /\bBomber Task Force\b|\bBTF\b|\bBTF ?\d{2}-\d\b/i },
  { label: "scheduled rotation", rx: /\b(?:scheduled|routine|planned) (?:rotation|deployment)\b|\brotational deployment\b/i },
];
const FIGHTER_ROUTINE: LabeledRx[] = [
  { label: "delivery / sale", rx: /\bdeliver(?:y|ies|ed)\b|\bforeign military sales?\b|\bFMS\b|\bhanded over\b/i },
];
const BRIDGE_PHRASE = /\b(?:air|tanker)[- ]bridge\b|\btanker drag\b|\bcoronet\b/i;
const DRAG_WORDS = /\b(?:drag(?:ged|ging)?|coronet|oceanic|trans-?atlantic|trans-?pacific|ferry(?:ing)? flight|across the (?:atlantic|pacific|pond))\b/i;
/** Bomber posture moves the shared list lacks: a dispersal or a relocation
 *  to another airfield is the classic pre-strike bomber cue. */
const BOMBER_MOVES: RegExp[] = [/\bredeploy(?:ed|ing|s|ment)?\b/i, /\brelocat(?:ed|ing|ion)\b/i, /\bdispers(?:ed|al|ing)\b/i, /\brebas(?:ed|ing)\b/i];
const FIGHTER_MOVES: RegExp[] = [/\bdrag(?:ged|ging)?\b/i, /\boceanic\b/i, /\b(?:east|west)bound\b/i, /\bferry(?:ing)?\b/i, /\bcrossing\b/i];

// ── Places ──────────────────────────────────────────────────────────────

/** Bomber bases and forward locations the catalogue does not carry. */
const CUE_EXTRA_PLACES: PlaceDef[] = [
  makePlace("Ørland", "EUCOM", ["Orland", "Ørland", "ENOL"]), makePlace("Luleå", "EUCOM", ["Lulea", "Luleå", "ESPA"]),
  makePlace("Andersen", "INDOPACOM", ["Andersen", "PGUA"]), makePlace("Lajes", "EUCOM", ["Lajes", "Azores", "LPLA"]),
  makePlace("Shannon", "EUCOM", ["Shannon", "EINN"]), makePlace("Gander", "NORTHCOM", ["Gander", "CYQX"]),
  makePlace("Mihail Kogălniceanu", "EUCOM", ["Kogalniceanu", "Kogălniceanu", "LRCK"]),
  makePlace("Ali Al Salem", "CENTCOM", ["Ali Al Salem", "OKAS"]), makePlace("Incirlik", "EUCOM", ["Incirlik", "LTAG"]),
  makePlace("Barksdale", "NORTHCOM", ["Barksdale", "KBAD"]), makePlace("Dyess", "NORTHCOM", ["Dyess", "KDYS"]),
  makePlace("Ellsworth", "NORTHCOM", ["Ellsworth", "KRCA"]), makePlace("Whiteman", "NORTHCOM", ["Whiteman", "KSZL"]),
  makePlace("Olenya", "EUCOM", ["Olenya", "Olenegorsk"]), makePlace("Engels", "EUCOM", ["Engels"]),
  makePlace("Shaykovka", "EUCOM", ["Shaykovka", "Shaikovka"]), makePlace("Ukrainka", "EUCOM", ["Ukrainka"]),
  makePlace("Anadyr", "EUCOM", ["Anadyr"]), makePlace("Mozdok", "EUCOM", ["Mozdok"]),
  makePlace("Diego Garcia", "INDOPACOM", ["DG"], "FJDG"),
];

// ── The detector spec ───────────────────────────────────────────────────

export interface CueSpec {
  id: string;
  template: CueTemplate;
  name: string;
  assets: CueAsset[];
  moves: RegExp[];
  near: number;
  /** At least one must match the text (fighter drag: tankers or drag words). */
  requireAny: RegExp[];
  not: LabeledRx[];
  routine: LabeledRx[];
  sides: readonly ActorSide[];
  /** "place": one group per side + destination (bombers); "aor": per side +
   *  command (airlift, fighters); "chain": waypoint chains (tanker bridge). */
  groupBy: "place" | "aor" | "chain";
}

/** What a detector's register row may add to its template — phase 1 holds
 *  no slot of its own beyond these (the editor in phase 3 writes them). */
export interface CueConfig {
  callsigns: string[];
  assets: string[];
  moves: string[];
  not: string[];
  routine: string[];
}
export const EMPTY_CUE_CONFIG: CueConfig = { callsigns: [], assets: [], moves: [], not: [], routine: [] };
export const CUE_CONFIG_MAX = 20;

/** A stored config made safe: strings only, trimmed, 2–60 characters, ≤ 20
 *  each, deduped; callsign families are 3–8 capital letters. Malformed → dropped. */
export function sanitizeCueConfig(raw: unknown): CueConfig {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = (v: unknown, ok: (s: string) => boolean, norm: (s: string) => string = (s) => s) => {
    if (!Array.isArray(v)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const x of v) {
      if (typeof x !== "string") continue;
      const s = norm(x.replace(/\s+/g, " ").trim());
      if (!ok(s) || seen.has(s.toLowerCase())) continue;
      seen.add(s.toLowerCase());
      out.push(s);
      if (out.length >= CUE_CONFIG_MAX) break;
    }
    return out;
  };
  const phrase = (s: string) => s.length >= 2 && s.length <= 60;
  return {
    callsigns: list(o.callsigns, (s) => /^[A-Z]{3,8}$/.test(s), (s) => s.toUpperCase()),
    assets: list(o.assets, phrase), moves: list(o.moves, phrase), not: list(o.not, phrase), routine: list(o.routine, phrase),
  };
}

/** A typed phrase as a word-bounded, case-insensitive pattern ("air base" =
 *  "air-base" = "airbase"). */
export function phraseRx(phrase: string): RegExp {
  const parts = phrase.trim().split(/[\s\u2010-\u2015-]+/).filter(Boolean).map(escapeRx);
  return new RegExp(`(?<![\\p{L}\\p{N}])${parts.join("[-\\s\\u2010-\\u2015]?")}(?![\\p{L}\\p{N}])`, "iu");
}
/** A callsign family: "GOLD" reads "GOLD 51", "GOLD51", "GOLD 51-54" (capitals only). */
export function callsignRx(family: string): RegExp {
  return new RegExp(`\\b${escapeRx(family)}\\s?\\d{2}(?:\\s?[-–]\\s?\\d{2})?\\b`);
}

const MAIN_CLASS: Record<CueTemplate, AssetClass> = { tanker_bridge: "tanker", bomber: "bomber", fighter_drag: "fighter", airlift: "airlift", isr: "isr", airspace: "airspace", carrier: "naval", drawdown: "drawdown" };

/** A template plus a register row's additions → the spec the reader runs. */
export function buildCueSpec(template: CueTemplate, cfg: CueConfig = EMPTY_CUE_CONFIG, id: string = template, name?: string): CueSpec {
  const main = MAIN_CLASS[template];
  const own: CueAsset[] = [
    ...cfg.callsigns.map((c) => ({ id: `${c} nn`, cls: main, ...US, rx: callsignRx(c), callsign: true })),
    ...cfg.assets.map((a) => ({ id: a, cls: main, ...US, rx: phraseRx(a) })),
  ];
  const userNot = cfg.not.map((p) => ({ label: `“${p}”`, rx: phraseRx(p) }));
  const userRoutine = cfg.routine.map((p) => ({ label: `“${p}”`, rx: phraseRx(p) }));
  const moves = [...MOVEMENT, ...cfg.moves.map(phraseRx)];
  const base = { id, template, name: name || CUE_TEMPLATE_LABEL[template], near: MOVEMENT_NEAR_CHARS, requireAny: [] as RegExp[] };
  switch (template) {
    case "tanker_bridge":
      return { ...base, assets: [...LIFT_ASSETS.filter((a) => a.cls === "tanker"), ...own], moves, not: [...COMMON_NOT, ...userNot], routine: [...COMMON_ROUTINE, ...userRoutine], sides: ["us", "ally"], groupBy: "chain" };
    case "bomber":
      return { ...base, assets: [...BOMBER_ASSETS, ...own], moves: [...moves, ...BOMBER_MOVES], not: [...COMMON_NOT, ...userNot], routine: [...BOMBER_ROUTINE, ...COMMON_ROUTINE, ...userRoutine], sides: ["us", "adversary", "ally"], groupBy: "place" };
    case "fighter_drag":
      return { ...base, assets: [...FIGHTER_ASSETS, ...own], moves: [...moves, ...FIGHTER_MOVES], requireAny: [DRAG_WORDS, ...LIFT_ASSETS.filter((a) => a.cls === "tanker" && !a.generic).map((a) => a.rx), /\btankers?\b/i],
        not: [...COMMON_NOT, ...userNot], routine: [...FIGHTER_ROUTINE, ...COMMON_ROUTINE, ...userRoutine], sides: ["us", "ally"], groupBy: "aor" };
    case "airlift":
      return { ...base, assets: [...LIFT_ASSETS.filter((a) => a.cls === "airlift"), ...own], moves, not: [...COMMON_NOT, ...userNot], routine: [...COMMON_ROUTINE, ...userRoutine], sides: ["us"], groupBy: "aor" };
    case "isr":
      return { ...base, assets: [...ISR_ASSETS, ...own], moves, not: [...COMMON_NOT, ...userNot], routine: [...COMMON_ROUTINE, ...userRoutine], sides: ["us", "ally", "adversary"], groupBy: "aor" };
    case "airspace": {
      const ownA = own.map((a) => ({ ...a, side: "other" as ActorSide, actor: "Airspace" }));
      return { ...base, assets: [...AIRSPACE_ASSETS, ...ownA], moves: [...AIRSPACE_MOVES, ...cfg.moves.map(phraseRx)], not: [...COMMON_NOT.filter((n) => n.label !== "airshow / flyover"), ...AIRSPACE_NOT, ...userNot], routine: [...COMMON_ROUTINE, ...userRoutine], sides: ["other"], groupBy: "aor" };
    }
    case "carrier":
      return { ...base, assets: [...NAVAL_ASSETS, ...own], moves: [...NAVAL_MOVES, ...cfg.moves.map(phraseRx)], not: [...COMMON_NOT, ...userNot], routine: [...NAVAL_ROUTINE, ...COMMON_ROUTINE, ...userRoutine], sides: ["us", "adversary", "ally"], groupBy: "aor" };
    case "drawdown": {
      const ownD = own.map((a) => ({ ...a, side: "other" as ActorSide, actor: "Diplomatic" }));
      return { ...base, assets: [...DRAWDOWN_ASSETS, ...ownD], moves: [...DRAWDOWN_MOVES, ...cfg.moves.map(phraseRx)], not: [...COMMON_NOT.filter((n) => n.label !== "retirement"), ...DRAWDOWN_NOT, ...userNot], routine: [...COMMON_ROUTINE, ...userRoutine], sides: ["other"], groupBy: "aor" };
    }
  }
}

/** The places a detector reads: your tracked fields first (they carry
 *  `mine`), the catalogue, then the cue extras. */
export function cuePlaces(own?: OwnPlace[]): PlaceDef[] {
  return [...placesWithOwn(own), ...CUE_EXTRA_PLACES, ...NAVAL_PLACES];
}

// ── The register ────────────────────────────────────────────────────────

export interface CueRow {
  id: string;
  template: CueTemplate;
  name: string;
  config: CueConfig;
  enabled: boolean;
  /** A built-in detector (id = template) that has no stored row yet. */
  builtIn: boolean;
  by: string;
  updatedAt: string;
}
export const CUE_NAME_MAX = 40;
export const isCueTemplate = (v: unknown): v is CueTemplate => typeof v === "string" && (CUE_TEMPLATES as readonly string[]).includes(v);

/** The stored rows plus the four built-in detectors that have no row (the
 *  pack runs from day one; a stored row — edited or switched off — replaces
 *  its built-in). Built-ins first in template order, then the rest. */
export function cueRegister(stored: CueRow[]): CueRow[] {
  const byId = new Map(stored.map((r) => [r.id, r]));
  const out: CueRow[] = CUE_TEMPLATES.map((t) => byId.get(t) ?? { id: t, template: t, name: CUE_TEMPLATE_LABEL[t], config: EMPTY_CUE_CONFIG, enabled: true, builtIn: true, by: "", updatedAt: "" });
  for (const r of stored) if (!isCueTemplate(r.id)) out.push(r);
  return out;
}

// ── Reading one post ────────────────────────────────────────────────────

export type CueTokenKind = "asset" | "move" | "place" | "count";
export interface CueToken { kind: CueTokenKind; start: number; end: number }

export interface CueHit {
  /** `<detectorId>:<itemId>` */
  id: string;
  detectorId: string;
  template: CueTemplate;
  itemId: string;
  assets: string[];
  classes: AssetClass[];
  count: number | null;
  side: ActorSide;
  actor: string;
  /** The destination named, else null. */
  place: string | null;
  icao: string | null;
  /** The destination is a field you track. */
  mine: boolean;
  origin: string | null;
  /** The post said where (a field, or a region / country that placed it). */
  placed: boolean;
  aor: Aor;
  direction: "toward" | "away" | "unclear";
  phrase: string;
  /** The routine rule it matched ("announced Bomber Task Force"), else null. */
  routine: string | null;
  /** Only the QUOTED post (X) made it a match — the author is relaying it. */
  fromQuote: boolean;
  bridgeTalk: boolean;
  callsign: boolean;
  /** 0–7: designator, callsign, count, a field, a region, a movement. */
  specificity: number;
  /** The text the match was read in (own text, or own + quote). ≤ 600. */
  text: string;
  /** The author's own words (X: the post without the quote). ≤ 400. */
  own: string;
  tokens: CueToken[];
  author: string;
  source: string;
  link: string;
  pubDate: string;
}

export type CueSkip = "outside-window" | "no-asset" | "gated" | "wrong-side" | "support" | "no-move" | "far-move" | "requirement" | "not";
export interface CueOutcome { hit: CueHit | null; skip: CueSkip | null; notLabel?: string; text: string }

/** The author key: "𝕏 @handle" → "@handle"; anything else is its source label. */
export function authorOf(source: string): string {
  const s = (source || "").trim();
  const m = /^𝕏\s*(@\w{1,30})/.exec(s);
  return m ? m[1].toLowerCase() : s || "unknown";
}
const isX = (n: NewsItem) => (n.source || "").startsWith("𝕏");

function gRx(re: RegExp): RegExp { return new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`); }
function spansOf(text: string, re: RegExp): [number, number][] {
  const out: [number, number][] = [];
  for (const m of text.matchAll(gRx(re))) if (m[0].length) out.push([m.index!, m.index! + m[0].length]);
  return out;
}

/** The assets a text names, with every generic gated on its context. */
export function assetsIn(text: string, assets: CueAsset[]): { found: CueAsset[]; gated: boolean } {
  const aviation = AVIATION_CONTEXT.test(text);
  const maritime = MARITIME_CONTEXT.test(text) && !(STRONG_AVIATION.test(text) && !VESSEL_CONTEXT.test(text));
  const found: CueAsset[] = [];
  let gated = false;
  for (const a of assets) {
    if (!a.rx.test(text)) continue;
    if (a.generic) {
      const refuse = a.cls === "bomber" ? (!aviation || NOT_AIR_BOMBER.test(text)) : (a.cls === "tanker" || a.cls === "airlift") ? (!aviation || maritime) : false;
      if (refuse) { gated = true; continue; }
    }
    found.push(a);
  }
  return { found, gated };
}

function matchText(text: string, spec: CueSpec, places: PlaceDef[]): { ok: true; r: Omit<CueHit, "id" | "detectorId" | "template" | "itemId" | "fromQuote" | "own" | "author" | "source" | "link" | "pubDate"> } | { ok: false; skip: CueSkip; notLabel?: string } {
  const { found, gated } = assetsIn(text, spec.assets);
  if (!found.length) return { ok: false, skip: gated ? "gated" : "no-asset" };
  const specific = found.filter((f) => !f.generic);
  let lead = (specific.length ? specific : found)[0];
  // "Russian bombers landed at Engels" names no type: the side comes from the
  // country the text names, never the generic's U.S. default.
  if (lead.generic && lead.cls === "bomber") {
    if (/\bRussian?s?\b|\bKremlin\b|\bVKS\b/.test(text)) lead = { ...lead, side: "adversary", actor: "Russia" };
    else if (/\bChin(?:a|ese)\b|\bPLAAF\b|\bPLA\b/.test(text)) lead = { ...lead, side: "adversary", actor: "China" };
  }
  if (!spec.sides.includes(lead.side)) return { ok: false, skip: "wrong-side" };
  const spans = found.flatMap((a) => spansOf(text, a.rx));
  // A fighter / bomber move that names only a generic "tanker" in support
  // is not a tanker move (the lift-chatter rule).
  if ((spec.template === "tanker_bridge" || spec.template === "airlift") && found.every((f) => f.generic)) {
    const combat = COMBAT_TYPE.exec(text);
    if (combat && combat.index < Math.min(...spans.map(([a]) => a))) return { ok: false, skip: "support" };
  }
  let move: RegExpExecArray | null = null;
  let anyMove = false;
  for (const re of spec.moves) {
    for (const m of text.matchAll(gRx(re))) {
      anyMove = true;
      const s = m.index!, e = s + m[0].length;
      const near = spans.some(([a, b]) => (s <= b && e >= a) || Math.min(Math.abs(s - b), Math.abs(a - e)) <= spec.near);
      if (near && (!move || s < move.index)) { move = m as RegExpExecArray; break; }
    }
  }
  const bridgeTalk = spec.template === "tanker_bridge" && BRIDGE_PHRASE.test(text);
  if (!move && !bridgeTalk) return { ok: false, skip: anyMove ? "far-move" : "no-move" };
  if (spec.requireAny.length && !spec.requireAny.some((re) => re.test(text))) return { ok: false, skip: "requirement" };
  const not = spec.not.find((n) => n.rx.test(text));
  if (not) return { ok: false, skip: "not", notLabel: not.label };
  const routine = spec.routine.find((n) => n.rx.test(text))?.label ?? null;

  const { dest, origin } = placesIn(text, places);
  const away = AWAY.test(text);
  let aor = away && !dest && origin ? origin.aor : resolveChatterAor(text, dest, origin, lead.actor);
  // A drawdown or an airspace closure is ABOUT the country it names, "from"
  // included ("staff ordered to depart from Lebanon"): no origin stripping.
  if (aor === "UNKNOWN" && (spec.template === "drawdown" || spec.template === "airspace")) aor = aorFromName(text.replace(/\b(?:U\.?S\.?|American|United States|State Department)\b/g, " "));
  const field = away && !dest && origin ? origin : dest;
  const direction: CueHit["direction"] = away ? "away" : dest || aor !== "UNKNOWN" ? "toward" : "unclear";
  const count = statedCount(text, found);

  const tokens: CueToken[] = [];
  for (const [a, b] of spans) {
    tokens.push({ kind: "asset", start: a, end: b });
    const before = text.slice(Math.max(0, a - 16), a);
    const n = /(\d{1,2})\s*x?\s*$/i.exec(before);
    if (n) { const st = a - before.length + n.index!; tokens.push({ kind: "count", start: st, end: st + n[1].length + (n[0].toLowerCase().includes("x") ? 1 : 0) }); }
  }
  if (move) tokens.push({ kind: "move", start: move.index, end: move.index + move[0].length });
  for (const p of [dest, origin]) if (p) for (const [a, b] of spansOf(text, p.rx)) tokens.push({ kind: "place", start: a, end: b });
  tokens.sort((x, y) => x.start - y.start);

  const callsign = found.some((f) => f.callsign);
  const specificity = (specific.length ? 2 : 0) + (callsign ? 1 : 0) + (count != null ? 1 : 0) + (dest || origin ? 2 : aor !== "UNKNOWN" ? 1 : 0) + (move ? 1 : 0);
  return { ok: true, r: {
    assets: [...new Set(found.map((f) => f.id))],
    classes: [...new Set(found.map((f) => f.cls))],
    count, side: lead.side, actor: lead.actor,
    place: dest?.name ?? null, icao: field?.icao ?? null, mine: !!field?.mine, origin: origin?.name ?? null,
    placed: aor !== "UNKNOWN", aor, direction, phrase: move?.[0] ?? "bridge", routine, bridgeTalk, callsign, specificity,
    text: text.slice(0, 600), tokens: tokens.filter((t) => t.end <= 600),
  } };
}

/** One post through one detector: the hit, or why it was not one. An X post
 *  is read in the author's own words first; only when those alone do not
 *  match is the quoted post read too, and the hit says `fromQuote`. */
export function readItemForCue(it: NewsItem, spec: CueSpec, nowMs: number, places: PlaceDef[]): CueOutcome {
  const t = Date.parse(it.pubDate);
  const flat = (s: string) => (s || "").replace(/\s+/g, " ").trim();
  const own = flat(it.title);
  const full = flat(`${it.title} ${it.summary ?? ""}`);
  if (!Number.isFinite(t) || nowMs - t > CUE_HISTORY_DAYS * DAY || t - nowMs > DAY) return { hit: null, skip: "outside-window", text: full };
  const x = isX(it);
  let res = matchText(x ? own : full, spec, places);
  let fromQuote = false;
  if (!res.ok && x && flat(it.summary)) {
    const withQuote = matchText(full, spec, places);
    if (withQuote.ok) { res = withQuote; fromQuote = true; }
  }
  if (!res.ok) return { hit: null, skip: res.skip, notLabel: res.notLabel, text: full };
  return { skip: null, text: full, hit: {
    ...res.r,
    id: `${spec.id}:${it.id}`, detectorId: spec.id, template: spec.template, itemId: it.id, fromQuote,
    own: own.slice(0, 400), author: authorOf(it.source), source: (it.source || "").trim() || "unknown", link: it.link,
    pubDate: new Date(t).toISOString(),
  } };
}

// ── Author tiers ────────────────────────────────────────────────────────

export type AuthorTier = "spotter" | "general" | "aggregator";
export const SPOTTER_MIN_POSTS = 3;
export const SPOTTER_SHARE = 0.4;
export const AGGREGATOR_MIN_POSTS = 30;
export const AGGREGATOR_SHARE = 0.1;
const CALLSIGN_SHAPE = /\b[A-Z]{3,7}\s?\d{2}\b/;
const ICAO_SHAPE = /\b[A-Z]{4}\b/;

/** Each author's tier from their OWN history in the pool: the share of
 *  their posts that name a specific aircraft (or a callsign beside an
 *  aircraft / an ICAO). Spotter ≥ 3 posts and ≥ 40 % specific; aggregator
 *  ≥ 30 posts and < 10 %; everyone else general. Suggested, never final. */
export function authorTiers(items: NewsItem[]): Record<string, { tier: AuthorTier; posts: number; specific: number }> {
  const by = new Map<string, { posts: number; specific: number }>();
  for (const it of items) {
    const a = authorOf(it.source);
    const rec = by.get(a) ?? { posts: 0, specific: 0 };
    rec.posts++;
    const own = (it.title || "").slice(0, 600);
    const named = ALL_SPECIFIC_ASSETS.some((x) => x.rx.test(own));
    if (named || (CALLSIGN_SHAPE.test(own) && ICAO_SHAPE.test(own) && /\b(?:landed|departed|inbound|airborne|en ?route)\b/i.test(own))) rec.specific++;
    by.set(a, rec);
  }
  const out: Record<string, { tier: AuthorTier; posts: number; specific: number }> = {};
  for (const [a, r] of by) {
    const share = r.posts ? r.specific / r.posts : 0;
    const tier: AuthorTier = r.posts >= SPOTTER_MIN_POSTS && share >= SPOTTER_SHARE ? "spotter" : r.posts >= AGGREGATOR_MIN_POSTS && share < AGGREGATOR_SHARE ? "aggregator" : "general";
    out[a] = { tier, posts: r.posts, specific: r.specific };
  }
  return out;
}

// ── The tuning read (owner diag) ────────────────────────────────────────

export interface CueExample { author: string; text: string; link: string; pubDate: string; note: string }
export interface CueExplain {
  detectorId: string;
  name: string;
  read: number;
  fires: number;
  routine: number;
  unplaced: number;
  fromQuote: number;
  refused: Partial<Record<CueSkip, number>>;
  notLabels: Record<string, number>;
  fireExamples: CueExample[];
  nearMisses: CueExample[];
  /** Capitalised place phrases after a destination cue in UNPLACED fires — the places to add. */
  unknownPlaces: { phrase: string; count: number }[];
}

const NEAR_MISS: CueSkip[] = ["no-move", "far-move", "requirement", "not", "gated", "support"];
const CUE_PLACE = /\b(?:to|into|toward|towards|for|at|bound for|inbound to|heading to|landed at|landed in|arrived at|arrived in|on the ground at|over)\s+(?:the\s+)?((?:\p{Lu}[\p{L}\p{N}'’]*|[A-Z]{4})(?:[ -](?:\p{Lu}[\p{L}\p{N}'’]*|AB|AFB|NAS)){0,2})/gu;
const PLACE_STOP = new Set(["the", "us", "u.s.", "usaf", "nato", "today", "tonight", "x", "breaking", "update", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]);

/** What one detector made of the pool: fires, refusals by reason, near
 *  misses with their reason, and the place-shaped phrases unplaced fires
 *  name that the place list does not know. Read-only. */
export function explainCue(items: NewsItem[], spec: CueSpec, nowMs: number, places: PlaceDef[]): CueExplain {
  const out: CueExplain = { detectorId: spec.id, name: spec.name, read: 0, fires: 0, routine: 0, unplaced: 0, fromQuote: 0, refused: {}, notLabels: {}, fireExamples: [], nearMisses: [], unknownPlaces: [] };
  const unknown = new Map<string, number>();
  for (const it of items) {
    const o = readItemForCue(it, spec, nowMs, places);
    if (o.skip === "outside-window") continue;
    out.read++;
    const ex = (note: string): CueExample => ({ author: authorOf(it.source), text: o.text.slice(0, 300), link: it.link, pubDate: it.pubDate, note });
    if (o.hit) {
      out.fires++;
      if (o.hit.routine) out.routine++;
      if (o.hit.fromQuote) out.fromQuote++;
      if (!o.hit.placed) {
        out.unplaced++;
        for (const m of o.hit.text.matchAll(CUE_PLACE)) {
          const p = m[1].trim();
          if (p.length < 3 || PLACE_STOP.has(p.toLowerCase()) || places.some((d) => d.rx.test(p))) continue;
          unknown.set(p, (unknown.get(p) ?? 0) + 1);
        }
      }
      if (out.fireExamples.length < 10) out.fireExamples.push(ex(`${o.hit.assets.join("/")}${o.hit.count ? ` ×${o.hit.count}` : ""} · ${o.hit.place ?? "?"} · ${o.hit.aor} · ${o.hit.direction}${o.hit.routine ? ` · routine (${o.hit.routine})` : ""}${o.hit.fromQuote ? " · from the quote" : ""}`));
      continue;
    }
    const s = o.skip!;
    out.refused[s] = (out.refused[s] ?? 0) + 1;
    if (s === "not" && o.notLabel) out.notLabels[o.notLabel] = (out.notLabels[o.notLabel] ?? 0) + 1;
    if (NEAR_MISS.includes(s) && out.nearMisses.length < 12) out.nearMisses.push(ex(s === "not" ? `not: ${o.notLabel}` : s));
  }
  out.unknownPlaces = [...unknown.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([phrase, count]) => ({ phrase, count }));
  return out;
}

/** Plain lines for the diag (pasteable). */
export function explainLines(e: CueExplain): string[] {
  const ref = Object.entries(e.refused).filter(([k]) => k !== "no-asset").map(([k, v]) => `${k} ${v}`).join(" · ") || "none";
  const nots = Object.entries(e.notLabels).map(([k, v]) => `${k} ${v}`).join(" · ");
  return [
    `${e.name}: ${e.read} items read · ${e.fires} fire (${e.routine} routine · ${e.unplaced} unplaced · ${e.fromQuote} from a quote)`,
    `refused (beyond naming no aircraft): ${ref}${nots ? ` [not: ${nots}]` : ""}`,
    e.unknownPlaces.length ? `unknown places in unplaced fires: ${e.unknownPlaces.map((u) => `${u.phrase} ×${u.count}`).join(", ")}` : "unknown places: none",
  ];
}

