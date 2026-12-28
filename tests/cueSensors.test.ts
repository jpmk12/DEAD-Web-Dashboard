import { describe, it, expect } from "vitest";
import {
  milClass, milSide, adsbCounts, adsbKey, waypointCounts, waypointKey, judgeCount, adsbLeg, bridgeLeg,
  buildSensorLegs, legForGroup, officialRotations, applyRotations, sanitizeRotation, allAdsbKeys,
  type CueSensorInputs,
} from "../lib/cueSensors";
import { buildCueSpec, cuePlaces } from "../lib/cueGrammar";
import { readCueDetector, CUE_CHAINS } from "../lib/cueLadder";
import type { NewsItem } from "../lib/types";
import type { Baseline } from "../lib/series";

const NOW = Date.parse("2026-12-24T06:12:00Z");
let n = 0;
const post = (text: string, source: string, pubDate: string, link?: string): NewsItem =>
  ({ id: `s${++n}`, title: text, source, category: "social", pubDate, summary: "", link: link ?? `https://x.com/s/${n}` });
const base = (mean: number, samples = 14): Baseline => ({ mean, samples, kind: "weekday" });
const atlantic = CUE_CHAINS.find((c) => c.id === "atlantic")!;

describe("classifying the military ADS-B picture", () => {
  it("by class", () => {
    expect(milClass("K35R")).toBe("tanker");
    expect(milClass("KC46")).toBe("tanker");
    expect(milClass("B52")).toBe("bomber");
    expect(milClass("TU95")).toBe("bomber");
    expect(milClass("C17")).toBe("airlift");
    expect(milClass("F35")).toBe("fighter");
    expect(milClass("RC35")).toBe("isr");
    expect(milClass("P8")).toBe("isr");
    expect(milClass("H60")).toBe("other");
    expect(milClass("")).toBe("other");
  });
  it("by side", () => {
    expect(milSide("K35R")).toBe("us");
    expect(milSide("A400")).toBe("ally");
    expect(milSide("IL78")).toBe("adversary");
    expect(milSide("TU95")).toBe("adversary");
  });
  it("counts per class × side × command, skipping 0/0 and unknown types", () => {
    const c = adsbCounts([
      { type: "K35R", lat: 26, lon: 51 }, { type: "KC46", lat: 25, lon: 55 }, { type: "B52", lat: 51.7, lon: -1.8 },
      { type: "H60", lat: 26, lon: 51 }, { type: "K35R", lat: 0, lon: 0 },
    ]);
    expect(c[adsbKey("tanker", "us", "CENTCOM")]).toBe(2);
    expect(c[adsbKey("bomber", "us", "EUCOM")]).toBe(1);
    expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(3);
  });
  it("tankers inside bridge waypoint areas", () => {
    const w = waypointCounts([{ type: "K35R", lat: 38.76, lon: -27.1 }, { type: "KC46", lat: 35.5, lon: 24.1 }, { type: "C17", lat: 38.7, lon: -27 }], [atlantic]);
    expect(w[waypointKey("atlantic", "mid-atlantic")]).toBe(1);
    expect(w[waypointKey("atlantic", "med")]).toBe(1);
    expect(w[waypointKey("atlantic", "gulf")]).toBe(0);
  });
  it("every adsb key the legs read is listed once", () => {
    const keys = allAdsbKeys();
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain("adsb:tanker:us:centcom");
  });
});

describe("judging a count against its own normal", () => {
  it("learning below 7 days agrees with nothing", () => {
    expect(judgeCount(20, base(2, 5), "tanker")).toMatchObject({ learning: true, elevated: false });
  });
  it("needs ×1.5 AND the floor", () => {
    expect(judgeCount(3, base(2), "tanker").elevated).toBe(false); // 3 < 2+2
    expect(judgeCount(4, base(2), "tanker").elevated).toBe(true);
    expect(judgeCount(1, base(0.2), "bomber").elevated).toBe(true); // a bomber where there are usually none
    expect(judgeCount(12, base(10), "fighter").elevated).toBe(false);
  });
});

const inp = (over: Partial<CueSensorInputs> = {}): CueSensorInputs => ({ adsb: {}, waypoints: {}, baselines: {}, hubs: {}, ...over });

describe("legs", () => {
  it("a dead feed is UNKNOWN, never quiet", () => {
    const l = adsbLeg("tanker", "us", "CENTCOM", inp({ adsb: null }))!;
    expect(l.agree).toBe(false);
    expect(l.text).toMatch(/UNKNOWN, not quiet/);
  });
  it("elevated agrees and names the normal; not elevated says it does not lower", () => {
    const k = adsbKey("tanker", "us", "CENTCOM");
    expect(adsbLeg("tanker", "us", "CENTCOM", inp({ adsb: { [k]: 9 }, baselines: { [k]: base(3) } }))!).toMatchObject({ agree: true });
    const quiet = adsbLeg("tanker", "us", "CENTCOM", inp({ adsb: { [k]: 3 }, baselines: { [k]: base(3) } }))!;
    expect(quiet.agree).toBe(false);
    expect(quiet.text).toMatch(/does not lower/);
  });
  it("the bridge leg needs two waypoints above normal", () => {
    const k1 = waypointKey("atlantic", "mid-atlantic"), k2 = waypointKey("atlantic", "med");
    const one = bridgeLeg(atlantic, inp({ waypoints: { [k1]: 6 }, baselines: { [k1]: base(1), [k2]: base(1) } }));
    expect(one.agree).toBe(false);
    expect(one.text).toMatch(/Mid-Atlantic only/);
    const two = bridgeLeg(atlantic, inp({ waypoints: { [k1]: 6, [k2]: 5 }, baselines: { [k1]: base(1), [k2]: base(1) } }));
    expect(two.agree).toBe(true);
    expect(two.text).toMatch(/Mid-Atlantic .* and Mediterranean/);
  });
  it("a group reads its hub first, then its command", () => {
    const legs = buildSensorLegs(inp({ hubs: { "tanker:otbh": 8 }, baselines: { "tanker:otbh": base(2) } }), [atlantic], ["OTBH"]);
    expect(legForGroup(legs, { template: "tanker_bridge", side: "us", aor: "CENTCOM", icao: "OTBH" })!.key).toBe("tanker:otbh");
    expect(legForGroup(legs, { template: "tanker_bridge", side: "us", aor: "CENTCOM", icao: null })!.key).toBe("adsb:tanker:us:centcom");
    expect(legForGroup(legs, { template: "bomber", side: "us", aor: "UNKNOWN", icao: null })).toBeNull();
  });
});

describe("the ladder with legs", () => {
  const bomber = buildCueSpec("bomber");
  const dg = [
    post("Four B-1Bs landed at Diego Garcia overnight", "𝕏 @indianocean_av", "2026-12-24T02:28:00Z"),
    post("Confirming BONEs on the ground at DG per a source on the island.", "𝕏 @lancer_watch", "2026-12-24T05:31:00Z"),
  ];
  const k = adsbKey("bomber", "us", "INDOPACOM");
  it("an agreeing ADS-B leg confirms a corroborated group", () => {
    const legs = buildSensorLegs(inp({ adsb: { [k]: 4 }, baselines: { [k]: base(0.3) } }), CUE_CHAINS);
    const r = readCueDetector(dg, bomber, { nowMs: NOW, tiers: {}, sensors: legs });
    expect(r.groups[0].state).toBe("confirmed");
    expect(r.groups[0].why).toMatch(/ADS-B agrees/);
  });
  it("a leg that sees nothing never lowers it", () => {
    const legs = buildSensorLegs(inp({ adsb: { [k]: 0 }, baselines: { [k]: base(0.3) } }), CUE_CHAINS);
    const r = readCueDetector(dg, bomber, { nowMs: NOW, tiers: {}, sensors: legs });
    expect(r.groups[0].state).toBe("corroborated");
    expect(r.groups[0].sensor?.agree).toBe(false);
  });
  it("a ✕ on a post takes it out of the read", () => {
    const r = readCueDetector(dg, bomber, { nowMs: NOW, tiers: {}, rejected: new Set([dg[1].id]) });
    expect(r.groups[0].state).toBe("lead");
  });
});

describe("routine: known rotations and official releases", () => {
  const bomber = buildCueSpec("bomber");
  const fairford = [
    post("B-52H x4 landed at RAF Fairford this morning", "𝕏 @a", "2026-12-23T00:00:00Z"),
    post("BUFFs arriving at Fairford, at least three on approach", "𝕏 @b", "2026-12-23T03:00:00Z"),
  ];
  it("a rotation you listed makes the posts routine", () => {
    const r = readCueDetector(fairford, bomber, { nowMs: NOW, tiers: {}, rotations: [{ id: "rot-1", label: "BTF 26-1", place: "Fairford", assets: ["B-52"], until: "2027-01-31", source: "yours" }] });
    expect(r.groups[0].state).toBe("routine");
    expect(r.groups[0].why).toMatch(/known rotation: BTF 26-1/);
    expect(r.state).toBe("routine");
  });
  it("an expired rotation does nothing", () => {
    const r = readCueDetector(fairford, bomber, { nowMs: NOW, tiers: {}, rotations: [{ id: "rot-1", label: "BTF 25-4", place: "Fairford", assets: [], until: "2026-11-30", source: "yours" }] });
    expect(r.groups[0].state).toBe("corroborated");
  });
  it("an official release naming an asset and a place becomes a rotation for 21 days", () => {
    const rel = post("B-52s arrive at RAF Fairford for Bomber Task Force Europe 26-1", "📰 AF.mil", "2026-12-20T12:00:00Z", "https://www.af.mil/News/Article/123/");
    const rots = officialRotations([rel], cuePlaces([]), NOW);
    expect(rots).toHaveLength(1);
    expect(rots[0].place).toMatch(/Fairford/);
    expect(rots[0].source).toBe("official");
    const notOfficial = post("B-52s arrive at RAF Fairford for Bomber Task Force", "📰 blog", "2026-12-20T12:00:00Z", "https://example.com/x");
    expect(officialRotations([notOfficial], cuePlaces([]), NOW)).toHaveLength(0);
    const marked = applyRotations(readCueDetector(fairford, bomber, { nowMs: NOW, tiers: {} }).groups[0].hits, rots, NOW);
    expect(marked.every((h) => h.routine?.startsWith("announced by www.af.mil"))).toBe(true);
  });
  it("the rotation validator says what is missing", () => {
    expect(sanitizeRotation({ label: "x", place: "Fairford" })).toMatch(/label/);
    expect(sanitizeRotation({ label: "BTF", place: "" })).toMatch(/place/);
    expect(sanitizeRotation({ label: "BTF 26-1", place: "Fairford", until: "bad" })).toMatchObject({ until: null, assets: [] });
  });
});
