import { describe, it, expect } from "vitest";
import {
  buildCueSpec, cuePlaces, readItemForCue, assetsIn, sanitizeCueConfig, callsignRx, phraseRx, authorOf, authorTiers,
  explainCue, explainLines, BOMBER_ASSETS, cueRegister, EMPTY_CUE_CONFIG, type CueTemplate,
} from "../lib/cueGrammar";
import type { NewsItem } from "../lib/types";

const NOW = Date.parse("2026-12-24T06:00:00Z");
let n = 0;
const post = (text: string, o: Partial<NewsItem> = {}): NewsItem =>
  ({ id: o.id ?? `p${++n}`, title: text, source: o.source ?? "𝕏 @spotter1", category: "social", pubDate: o.pubDate ?? "2026-12-24T03:00:00Z", summary: o.summary ?? "", link: o.link ?? "https://x.com/s/1" });
const places = cuePlaces();
const read = (t: CueTemplate, it: NewsItem, cfg?: Parameters<typeof buildCueSpec>[1]) => readItemForCue(it, buildCueSpec(t, cfg), NOW, places);

describe("tanker detector — aircraft + movement + place, oil tankers and history refused", () => {
  it("reads the mockup's first spotter post: KC-46 ×4, Pease → Lajes, toward", () => {
    const o = read("tanker_bridge", post("4x KC-46 departed Pease this morning, heading east, filed for Lajes. Callsigns GOLD 51-54."));
    expect(o.hit).not.toBeNull();
    const h = o.hit!;
    expect(h.assets).toContain("KC-46");
    expect(h.count).toBe(4);
    expect(h.origin).toBe("Pease");
    expect(h.place).toBe("Lajes");
    expect(h.placed).toBe(true);
    expect(h.direction).toBe("toward");
    expect(h.specificity).toBeGreaterThanOrEqual(5);
    expect(h.tokens.some((t) => t.kind === "count")).toBe(true);
    expect(h.tokens.some((t) => t.kind === "place")).toBe(true);
  });
  it("an oil tanker is never an aircraft", () => {
    const o = read("tanker_bridge", post("Oil tanker seized near Hormuz, heading to Bandar Abbas"));
    expect(o.hit).toBeNull();
    expect(o.skip).toBe("gated");
  });
  it("history is refused with its label", () => {
    const o = read("tanker_bridge", post("On this day the first KC-135 flew from Boeing Field, landing at Seattle"));
    expect(o.hit).toBeNull();
    expect(o.skip).toBe("not");
    expect(o.notLabel).toBe("history");
  });
  it("a named exercise is filed ROUTINE, not refused", () => {
    const o = read("tanker_bridge", post("KC-135s arriving at Fairford for exercise Global Thunder"));
    expect(o.hit?.routine).toBeTruthy();
  });
  it("bridge talk counts with no movement verb", () => {
    const o = read("tanker_bridge", post("USAF tanker bridge forming across the Atlantic, KC-46s everywhere"));
    expect(o.hit?.bridgeTalk).toBe(true);
  });
});

describe("bomber detector", () => {
  it("B-1B ×4 landed at Diego Garcia — placed, counted, a callsign family added by config", () => {
    const o = read("bomber", post("Four B-1Bs landed at Diego Garcia overnight, callsigns DARK 21-24."), { callsigns: ["DARK"], assets: [], moves: [], not: [], routine: [] });
    const h = o.hit!;
    expect(h.assets).toContain("B-1B");
    expect(h.count).toBe(4);
    expect(h.place).toBe("Diego Garcia");
    expect(h.aor).toBe("INDOPACOM");
    expect(h.callsign).toBe(true);
  });
  it("the slang 'BONE' in capitals and the alias 'DG' place a second author", () => {
    const o = read("bomber", post("Confirming BONEs on the ground at DG per a source on the island.", { source: "𝕏 @lancer_watch" }));
    expect(o.hit?.assets).toContain("B-1B");
    expect(o.hit?.place).toBe("Diego Garcia");
  });
  it("'bone' in lower case is not a bomber", () => {
    expect(assetsIn("chilled to the bone after landing", BOMBER_ASSETS).found).toHaveLength(0);
  });
  it("a contract story and a suicide bomber are refused", () => {
    expect(read("bomber", post("Boeing awarded $210M for B-52 radar modernization, first jets arriving at Tinker")).skip).toBe("not");
    const s = read("bomber", post("Suicide bomber arrived at the checkpoint in Kabul"));
    expect(s.hit).toBeNull();
    expect(s.skip).toBe("gated");
  });
  it("an announced Bomber Task Force rotation is routine", () => {
    const o = read("bomber", post("B-52H ×4 arrived at RAF Fairford for Bomber Task Force 25-1"));
    expect(o.hit?.routine).toBe("announced Bomber Task Force");
    expect(o.hit?.aor).toBe("EUCOM");
  });
  it("Russian bombers with no type read as Russia, placed at their field", () => {
    const o = read("bomber", post("Russian strategic bombers redeployed to Olenya airfield, imagery shows 6 on the apron"));
    expect(o.hit?.side).toBe("adversary");
    expect(o.hit?.actor).toBe("Russia");
    expect(o.hit?.aor).toBe("EUCOM");
  });
  it("Tu-95MS by designator", () => {
    const o = read("bomber", post("2x Tu-95MS departed Engels, heading north"));
    expect(o.hit?.assets).toContain("Tu-95");
    expect(o.hit?.origin).toBe("Engels");
  });
});

describe("fighter drag — fighters with tankers or drag words", () => {
  it("6x F-15E with 2 KC-46, oceanic, eastbound", () => {
    const o = read("fighter_drag", post("COBRA 41 flight, 6x F-15E with 2 KC-46, oceanic past Gander, eastbound"));
    expect(o.hit?.assets).toContain("F-15E");
    expect(o.hit?.count).toBe(6);
  });
  it("a fighter move with no tanker or drag word is not a drag", () => {
    expect(read("fighter_drag", post("F-16s landed at Aviano today")).skip).toBe("requirement");
  });
  it("'Hezbollah fighters' is not aviation", () => {
    expect(read("fighter_drag", post("Hezbollah fighters crossing into Syria with tankers of fuel")).skip).toBe("no-asset");
  });
  it("an F-35 delivery drag is routine", () => {
    expect(read("fighter_drag", post("F-35As crossing the Atlantic with KC-46 support for delivery to Poland")).hit?.routine).toBe("delivery / sale");
  });
});

describe("airlift detector", () => {
  it("C-17 ×3 into Al Udeid is CENTCOM", () => {
    const o = read("airlift", post("3x C-17 inbound to Al Udeid tonight"));
    expect(o.hit?.aor).toBe("CENTCOM");
    expect(o.hit?.count).toBe(3);
  });
  it("an allied A400M is read, then refused as another side (U.S. lift only)", () => {
    expect(read("airlift", post("A400M landed at Ramstein")).skip).toBe("wrong-side");
  });
});

describe("X: own words first, the quote only when needed", () => {
  it("a comment whose quote holds the sighting is fromQuote", () => {
    const o = read("bomber", post("Big if true", { summary: "B-2s landed at Diego Garcia overnight" }));
    expect(o.hit?.fromQuote).toBe(true);
  });
  it("a post matching in its own words is not fromQuote", () => {
    const o = read("bomber", post("B-2s landed at Diego Garcia overnight", { summary: "something else" }));
    expect(o.hit?.fromQuote).toBe(false);
  });
  it("posts outside the 14-day window are not read", () => {
    expect(read("bomber", post("B-2s landed at Diego Garcia", { pubDate: "2026-11-01T00:00:00Z" })).skip).toBe("outside-window");
  });
});

describe("config and phrases", () => {
  it("sanitizes: strings, lengths, caps, callsign shape", () => {
    const c = sanitizeCueConfig({ callsigns: ["gold", "G0LD", "TOOLONGNAME", "GOLD"], assets: ["x", "air bridge", 3], moves: "nope", not: Array(30).fill(0).map((_, i) => `phrase ${i}`) });
    expect(c.callsigns).toEqual(["GOLD"]);
    expect(c.assets).toEqual(["air bridge"]);
    expect(c.moves).toEqual([]);
    expect(c.not).toHaveLength(20);
  });
  it("callsign families read the forms spotters write, capitals only", () => {
    const re = callsignRx("GOLD");
    expect(re.test("GOLD 51")).toBe(true);
    expect(re.test("GOLD51")).toBe(true);
    expect(re.test("GOLD 51-54")).toBe(true);
    expect(re.test("gold 51")).toBe(false);
  });
  it("phrases tolerate spaces and hyphens", () => {
    expect(phraseRx("air bridge").test("an air-bridge to the Gulf")).toBe(true);
    expect(phraseRx("air bridge").test("airbridgeless")).toBe(false);
  });
  it("a user exclusion refuses with its own label", () => {
    const o = read("airlift", post("C-17 landed at Dover with the band"), { callsigns: [], assets: [], moves: [], not: ["the band"], routine: [] });
    expect(o.notLabel).toBe("“the band”");
  });
});

describe("authors and tiers", () => {
  it("the author is the handle for X, the source for anything else", () => {
    expect(authorOf("𝕏 @RampWatch_NE")).toBe("@rampwatch_ne");
    expect(authorOf("✉ Axios AM")).toBe("✉ Axios AM");
  });
  it("spotters post designators; aggregators post a lot and name nothing", () => {
    const items: NewsItem[] = [
      ...["KC-46 landed Lajes", "C-17 departed Dover", "B-52 at Fairford", "lovely sunset"].map((t) => post(t, { source: "𝕏 @spot" })),
      ...Array(32).fill(0).map((_, i) => post(`BREAKING: officials say talks continue ${i}`, { source: "𝕏 @agg" })),
    ];
    const t = authorTiers(items);
    expect(t["@spot"].tier).toBe("spotter");
    expect(t["@agg"].tier).toBe("aggregator");
  });
});

describe("the tuning read", () => {
  it("counts fires, refusals by reason and unknown places", () => {
    const items = [
      post("2x B-52 heading to Narnia Air Station tonight"),
      post("B-52 contract awarded, jets arriving at Tinker"),
      post("B-52 seen at the museum"),
    ];
    const e = explainCue(items, buildCueSpec("bomber"), NOW, places);
    expect(e.fires).toBe(1);
    expect(e.unplaced).toBe(1);
    expect(e.unknownPlaces.map((u) => u.phrase)).toContain("Narnia Air Station");
    expect(e.notLabels["contract / budget"]).toBe(1);
    expect(explainLines(e)[0]).toMatch(/1 fire/);
  });
});

describe("the register", () => {
  it("the eight built-ins run with no stored row; a stored row replaces its built-in; your own follow", () => {
    expect(cueRegister([]).map((r) => [r.id, r.builtIn, r.enabled])).toEqual(["tanker_bridge", "bomber", "fighter_drag", "airlift", "isr", "airspace", "carrier", "drawdown"].map((t) => [t, true, true]));
    const stored = [
      { id: "bomber", template: "bomber" as const, name: "Bombers", config: EMPTY_CUE_CONFIG, enabled: false, builtIn: false, by: "a", updatedAt: "" },
      { id: "cue-00000000-0000-0000-0000-000000000001", template: "airlift" as const, name: "Gulf C-17s", config: EMPTY_CUE_CONFIG, enabled: true, builtIn: false, by: "a", updatedAt: "" },
    ];
    const reg = cueRegister(stored);
    expect(reg).toHaveLength(9);
    expect(reg[1]).toMatchObject({ id: "bomber", enabled: false, builtIn: false });
    expect(reg[8].name).toBe("Gulf C-17s");
  });
});
