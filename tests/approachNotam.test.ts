import { describe, it, expect } from "vitest";
import { readApproachNotam, precisionOutageCover } from "../lib/approachNotam";
import { closureWindows, windowLabel } from "../lib/sitrepSignals";
import { deriveMissionImpact } from "../lib/limfac";
import type { SitrepPayload } from "../lib/sitrep";

// Verbatim from the ETAD SITREP, 2026-12-13 — the board read NMC
// "no usable precision approach" with the ILS radiating.
const FFM = "P7950/26 RWY 04 ILS FAR FIELD MONITOR OUT OF SERVICE. 29 SEP 17:30 2026 UNTIL 31 DEC 23:59 2026. CREATED: 29 SEP 17:41 2026";
const OBST_GS = "P8966/26 OBST LGT OTS ON 32FT AGL TALL RWY 22 ILS GS-MONITOR (896FT SW OF RWY 22 THR). 30 OCT 13:31 2026 UNTIL 05 JAN 23:59 2027. CREATED: 30 OCT 13:40 2026";
const CAT2 = "V0157/26 [US DOD PROCEDURAL NOTAM] INSTRUMENT APPROACH PROCEDURE NOT AUTHORIZED ILS RWY 22 CATII. 23 NOV 16:26 2026 UNTIL 23 MAR 23:59 2027. CREATED: 23 NOV 16:25 2026";
const MINS = "V0159/26 [US DOD PROCEDURAL NOTAM] INSTRUMENT APPROACH PROCEDURE CHANGED HI-LO ILS Z OR LOC Z RWY 22 S-ILS 22 (4%): CAT A-1505/750M 308 (400-800M)";
const THR = "W0277/26 THRESHOLD LIGHTIS RWY 04 UNSERVICEABLE. 06 DEC 17:30 2026 UNTIL 28 FEB 23:59 2027";
const REIL = "P7949/26 RWY 04 RWY END IDENTIFIER LIGHTS UNSERVICEABLE. 29 SEP 17:28 2026 UNTIL 31 DEC 23:59 2026";
const HOTPIT = "L0080/26 AERODROME LOWER HOT PIT TS CLOSED. 26 NOV 17:28 2026 UNTIL 28 FEB 23:59 2027";

describe("readApproachNotam — what the NOTAM does to the approach", () => {
  it("an ILS monitor out is advisory, not an outage", () => {
    const r = readApproachNotam(FFM);
    expect(r.effect).toBe("advisory");
    expect(r.aid).toBe("ILS");
    expect(r.runway).toBe("04");
    expect(r.why).toMatch(/CAT I usable/);
  });
  it("an obstacle light on the GS monitor mast is not about the approach", () => {
    expect(readApproachNotam(OBST_GS).effect).toBe("none");
  });
  it("CAT II not authorised is a restriction — CAT I remains", () => {
    const r = readApproachNotam(CAT2);
    expect(r.effect).toBe("restricted");
    expect(r.runway).toBe("22");
  });
  it("changed minimums and lighting components never take the approach", () => {
    expect(readApproachNotam(MINS).effect).toBe("advisory");
    expect(readApproachNotam(THR).effect).not.toBe("outage");
    expect(readApproachNotam(REIL).effect).not.toBe("outage");
  });
  it("a real ILS outage is an outage, with its runway", () => {
    const r = readApproachNotam("A1234/26 ILS RWY 24 U/S");
    expect(r).toMatchObject({ effect: "outage", aid: "ILS", runway: "24" });
    expect(readApproachNotam("RWY 22 GS OTS").effect).toBe("outage");
    expect(readApproachNotam("ILS RWY 22 CAT I/II NOT AUTHORIZED").effect).toBe("outage");
  });
});

describe("precisionOutageCover — one end out is not every end", () => {
  const out = (t: string) => readApproachNotam(t);
  it("ILS 04 out at a field with 04/22 leaves 22", () => {
    expect(precisionOutageCover([out("ILS RWY 04 U/S")], ["04", "22"])).toEqual({ ends: ["4"], all: false, others: ["22"] });
  });
  it("both ends out, or no runway named, or ends unknown → all", () => {
    expect(precisionOutageCover([out("ILS RWY 04 U/S"), out("ILS RWY 22 U/S")], ["04", "22"]).all).toBe(true);
    expect(precisionOutageCover([out("ILS U/S")], ["04", "22"]).all).toBe(true);
    expect(precisionOutageCover([out("ILS RWY 04 U/S")], []).all).toBe(true);
  });
});

describe("closure windows — no U/S bar for what is not an outage", () => {
  const NOW = Date.UTC(2026, 11, 13, 14, 0);
  const n = (text: string) => ({ category: "navaid", rank: 1, text, amber: false, start: "2026-11-01T00:00:00Z", end: "2027-02-28T23:59:00Z" });
  it("the monitor, the obstacle light, the threshold lights and REIL draw nothing", () => {
    expect(closureWindows([n(FFM), n(OBST_GS), n(THR), n(REIL), n(CAT2)], NOW, 72)).toEqual([]);
  });
  it("a hot pit closure is a refuelling limit, not the aerodrome", () => {
    expect(windowLabel(HOTPIT, "other")).toBe("Fuel · hot pit");
    const w = closureWindows([n(HOTPIT)], NOW, 72);
    expect(w).toHaveLength(1);
    expect(w[0].label).toBe("Fuel · hot pit");
  });
  it("a real ILS outage still bars", () => {
    expect(closureWindows([n("ILS RWY 24 U/S")], NOW, 72)[0].label).toBe("ILS RWY 24");
  });
});

describe("deriveMissionImpact at ETAD", () => {
  const NOW = Date.UTC(2026, 11, 13, 14, 27);
  const iso = (ms: number) => new Date(ms).toISOString();
  function p(texts: string[], ends?: string[]): SitrepPayload {
    return {
      base: { icao: "ETAD", label: "Spangdahlem", lat: 49.97, lon: 6.69, country: "Germany", place: "", artcc: null },
      generatedAt: iso(NOW),
      status: { wx: "a", ops: "g", threat: "g", infra: "g", spectrum: "g" },
      weather: { live: true, now: { icao: "ETAD", flightCategory: "IFR", windKt: 9, gustKt: null, visMi: 6, ceilingFt: 500 }, metarRaw: "", tafWorst: { worst: "IFR", fromISO: iso(NOW + 11 * 3600_000) }, tafSegments: [], alerts: [], current: null, outlook: [], windDirDeg: 250, windVariable: false },
      astro: { sunriseZ: null, sunsetZ: null, civilDawnZ: null, civilDuskZ: null, moon: { illumPct: 0, phaseName: "new", waxing: true } },
      ops: { configured: true, live: true, notamCount: texts.length, groups: [{ key: "navaid", label: "NAVAID / approach", items: texts.map((text) => ({ category: "navaid", rank: 1, text, amber: false, start: "2026-09-29T17:30:00Z", end: "2027-03-23T23:59:00Z" })) }], limiting: false, fieldClosed: false, runwayCount: 1, runwayEnds: ends, capability: null, center: null, runwayWinds: [], fuel: { live: true, items: [] } },
      history: [],
      infra: { internet: { live: true, entity: "x", led: "g", series: [] }, water: null, nas: null, powerNews: [], waterNews: [], commsNews: [] },
      threats: { fp: { composite: "green", topDriver: "clear", axes: [] }, disasters: [], news: [], newsScanned: 0 },
    } as unknown as SitrepPayload;
  }
  it("the ETAD NOTAMs under forecast IFR are FMC for all-weather, the restrictions named", () => {
    const m = deriveMissionImpact(p([FFM, OBST_GS, CAT2, MINS], ["04", "22"]));
    const awn = m.functions.find((f) => f.key === "all_weather_night")!;
    expect(awn.capability).toBe("fmc");
    expect(awn.driver).toMatch(/monitor out, CAT I usable/);
    expect(awn.driver).toMatch(/CAT II\/III not authorised/);
    expect(m.ccir.some((c) => c.key === "no_approach")).toBe(false);
  });
  it("a real ILS 04 outage with RWY 22 untouched is PMC, not NMC", () => {
    const m = deriveMissionImpact(p(["A0001/26 ILS RWY 04 U/S"], ["04", "22"]));
    const awn = m.functions.find((f) => f.key === "all_weather_night")!;
    expect(awn.capability).toBe("pmc");
    expect(awn.driver).toMatch(/RWY 22/);
    expect(m.ccir.some((c) => c.key === "no_approach")).toBe(false);
  });
  it("both ends out under IFR is still NMC with the CCIR", () => {
    const m = deriveMissionImpact(p(["ILS RWY 04 U/S", "ILS RWY 22 U/S"], ["04", "22"]));
    expect(m.functions.find((f) => f.key === "all_weather_night")!.capability).toBe("nmc");
    expect(m.ccir.some((c) => c.key === "no_approach")).toBe(true);
  });
});

describe("review 2026-12-21: the aid itself out wins over CAT / monitor wording", () => {
  it("ILS U/S with a CAT II/III line is an outage", () => {
    expect(readApproachNotam("ILS RWY 22 U/S. CAT II/III OPS NOT AVBL").effect).toBe("outage");
  });
  it("ILS U/S due to a monitor failure is an outage", () => {
    expect(readApproachNotam("RWY 22 ILS U/S DUE MONITOR FAILURE").effect).toBe("outage");
  });
  it("the monitor alone out stays advisory", () => {
    expect(readApproachNotam(FFM).effect).toBe("advisory");
  });
});
