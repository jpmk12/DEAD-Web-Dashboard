import { describe, it, expect } from "vitest";
import { buildCueSpec, readItemForCue, cuePlaces, CUE_TEMPLATES } from "../lib/cueGrammar";
import { readCueDetector } from "../lib/cueLadder";
import { airspaceLegs, drawdownLegs, legForGroup, buildSensorLegs } from "../lib/cueSensors";
import { CUE_CHAINS } from "../lib/cueLadder";
import type { NewsItem } from "../lib/types";

const NOW = Date.parse("2026-12-24T06:12:00Z");
let n = 0;
const post = (text: string, source = "𝕏 @spotter", pubDate = "2026-12-24T03:00:00Z"): NewsItem =>
  ({ id: `t${++n}`, title: text, source, category: "social", pubDate, summary: "", link: `https://x.com/s/${n}` });
const places = cuePlaces([]);
const hit = (tpl: Parameters<typeof buildCueSpec>[0], text: string) => readItemForCue(post(text), buildCueSpec(tpl), NOW, places);

describe("the pack has eight templates", () => {
  it("each builds a spec", () => {
    expect(CUE_TEMPLATES).toHaveLength(8);
    for (const t of CUE_TEMPLATES) expect(buildCueSpec(t).assets.length).toBeGreaterThan(0);
  });
});

describe("ISR orbit", () => {
  it("an RC-135 orbiting off a coast is a hit placed by the region", () => {
    const o = hit("isr", "RC-135W Rivet Joint orbiting over the Black Sea again tonight, JAKE11");
    expect(o.hit?.assets).toContain("RC-135");
    expect(o.hit?.aor).toBe("EUCOM");
  });
  it("Russian ISR reads as adversary", () => {
    expect(hit("isr", "Russian Il-20 spotted operating over the Baltic").hit?.side).toBe("adversary");
  });
  it("a Reaper as a film title is not ISR", () => {
    expect(hit("isr", "Grim Reaper costume ideas for the party").hit).toBeNull();
  });
});

describe("Airspace / NOTAM", () => {
  it("airspace closed over a country is a hit there", () => {
    const o = hit("airspace", "Iraq closes its airspace to all flights until further notice");
    expect(o.hit).not.toBeNull();
    expect(o.hit?.aor).toBe("CENTCOM");
  });
  it("a weather closure is refused with the reason", () => {
    const o = hit("airspace", "Airspace closed over Iceland due to volcanic ash cloud");
    expect(o.skip).toBe("not");
    expect(o.notLabel).toBe("weather");
  });
  it("a controllers' strike is refused", () => {
    expect(hit("airspace", "French airspace restricted as air traffic controllers strike").notLabel).toBe("labour action");
  });
});

describe("Carrier / ARG move", () => {
  it("a carrier transiting Suez is placed in CENTCOM", () => {
    const o = hit("carrier", "USS Gerald R. Ford carrier strike group transited the Suez Canal southbound");
    expect(o.hit?.aor).toBe("CENTCOM");
  });
  it("a port visit is routine", () => {
    expect(hit("carrier", "USS Nimitz arrived in Souda Bay for a port visit").hit?.routine).toBe("port visit");
  });
});

describe("Drawdown", () => {
  it("an ordered departure from a country is a hit there", () => {
    const o = hit("drawdown", "State Department orders departure of non-emergency personnel from Lebanon; ordered departure in effect");
    expect(o.hit).not.toBeNull();
    expect(o.hit?.aor).toBe("CENTCOM");
  });
  it("a holiday closure is refused", () => {
    expect(hit("drawdown", "US Embassy in Jordan closed for the public holiday").notLabel).toBe("holiday / routine closure");
  });
});

describe("record legs", () => {
  it("a new conflict-zone notice in the command confirms an airspace cue; a dead feed is UNKNOWN", () => {
    const legs = airspaceLegs([{ id: "KICZ A0001/26", issued: "2026-12-22", points: [{ lat: 33, lon: 44 }] }], NOW);
    expect(legs["airspace:centcom"].agree).toBe(true);
    expect(legs["airspace:eucom"].agree).toBe(false);
    expect(airspaceLegs(null, NOW)["airspace:centcom"].text).toMatch(/UNKNOWN/);
  });
  it("an ordered departure issued this fortnight confirms a drawdown cue", () => {
    const legs = drawdownLegs([{ country: "Lebanon", aor: "CENTCOM", orderedDeparture: true, authorizedDeparture: false, pubDate: "2026-12-20T00:00:00Z" }], NOW);
    expect(legs["drawdown:centcom"].agree).toBe(true);
    const all = { ...buildSensorLegs({ adsb: {}, waypoints: {}, baselines: {}, hubs: {} }, CUE_CHAINS), ...legs };
    expect(legForGroup(all, { template: "drawdown", side: "other", aor: "CENTCOM", icao: null })?.agree).toBe(true);
    const r = readCueDetector([
      post("State Department orders departure of non-emergency personnel from Lebanon", "𝕏 @a"),
      post("US embassy in Lebanon tells dependents to leave; ordered departure", "𝕏 @b", "2026-12-24T04:00:00Z"),
    ], buildCueSpec("drawdown"), { nowMs: NOW, tiers: {}, sensors: all });
    expect(r.groups[0].state).toBe("confirmed");
  });
});
