import { describe, it, expect } from "vitest";
import { commandWxSummary, fieldHours, mergeIssues, type CommandWxField } from "@/lib/commandWx";
import type { FlightCategory, MetarObs, StationWx, TafPeriod, LocationHazard } from "@/lib/types";

const NOW = Date.UTC(2026, 11, 6, 6, 40);
const H = 3600_000;
const iso = (h: number) => new Date(Date.UTC(2026, 11, 6, 6) + h * H).toISOString();

function metar(cat: FlightCategory, extra: Partial<MetarObs> = {}): MetarObs {
  return {
    icao: "XXXX", name: "", observedAt: new Date(NOW - 40 * 60_000).toISOString(), raw: "", flightCategory: cat,
    windDir: 360, windVariable: false, windSpeedKt: 10, windGustKt: null, visibilityMi: 10, ceilingFt: null,
    tempC: 10, dewpointC: 2, altimeterInHg: 30, pressureTendency: null, weather: "", wxRaw: "", clouds: [], summary: "", ...extra,
  };
}
const per = (fromH: number, toH: number, cat: FlightCategory, extra: Partial<TafPeriod> = {}): TafPeriod =>
  ({ from: iso(fromH), to: iso(toH), changeType: "", flightCategory: cat, summary: "", ...extra });
function field(icao: string, cat: FlightCategory | null, periods: TafPeriod[] = [], more: Partial<StationWx> = {}, hazard: LocationHazard | null = null, country = "Jordan"): CommandWxField {
  return { icao, country, hazard, wx: { icao, metar: cat ? metar(cat) : null, taf: periods.length ? { icao, issuedAt: iso(0), raw: "", periods } : null, ...more } };
}

describe("fieldHours", () => {
  it("hour 0 is the METAR, the rest the TAF, and nothing covering reads UNKNOWN — never VFR", () => {
    const f = field("OKAS", "MVFR", [per(0, 4, "VFR"), per(4, 12, "IFR")]);
    const hrs = fieldHours(f.wx, Date.UTC(2026, 11, 6, 6), NOW);
    expect(hrs[0]).toBe("MVFR");
    expect(hrs[1]).toBe("VFR");
    expect(hrs[5]).toBe("IFR");
    expect(hrs[13]).toBe("UNKNOWN");
  });
  it("no METAR and no TAF → every hour UNKNOWN", () => {
    const hrs = fieldHours(undefined, Date.UTC(2026, 11, 6, 6), NOW);
    expect(hrs.every((c) => c === "UNKNOWN")).toBe(true);
  });
  it("a TEMPO folds in worst, like the card's bar", () => {
    const f = field("OTBH", "VFR", [per(0, 24, "VFR"), per(4, 8, "IFR", { changeType: "TEMPO" })]);
    const hrs = fieldHours(f.wx, Date.UTC(2026, 11, 6, 6), NOW);
    expect(hrs[5]).toBe("IFR");
  });
});

describe("commandWxSummary — trend", () => {
  it("worse ahead then easing → worsening, with the peak window and the end", () => {
    const s = commandWxSummary([
      field("OJAQ", "VFR", [per(0, 24, "VFR")]),
      field("OKAS", "MVFR", [per(0, 2, "MVFR"), per(2, 8, "IFR"), per(8, 24, "VFR")]),
      field("OTBH", "VFR", [per(0, 4, "VFR"), per(4, 8, "IFR"), per(8, 24, "VFR")]),
    ], [], NOW);
    expect(s.trend).toBe("worsening");
    expect(s.tone).toBe("a");
    expect(s.lead).toBe("Worsening from 08Z");
    expect(s.detail).toContain("1 field below VFR now, 2 at worst 10–14Z, none by");
  });
  it("worse to the end of the TAF → deteriorating, red when it ends IFR", () => {
    const s = commandWxSummary([
      field("KWRI", "VFR", [per(0, 14, "VFR"), per(14, 30, "IFR")]),
      field("KDOV", "VFR", [per(0, 14, "VFR"), per(14, 30, "IFR")]),
    ], [], NOW);
    expect(s.trend).toBe("deteriorating");
    expect(s.tone).toBe("r");
    expect(s.lead).toBe("Deteriorating from 20Z");
  });
  it("better ahead → improving, named by the first hour it is best", () => {
    const s = commandWxSummary([
      field("ETAR", "LIFR", [per(0, 4, "LIFR"), per(4, 6, "MVFR"), per(6, 24, "VFR")]),
      field("EGUN", "IFR", [per(0, 6, "IFR"), per(6, 24, "VFR")]),
    ], [], NOW);
    expect(s.trend).toBe("improving");
    expect(s.lead).toBe("Improving by 12Z");
    expect(s.detail).toContain("2 fields below VFR now, none by 12Z");
  });
  it("improving, then worse again later in the window, says so with the hours", () => {
    const s = commandWxSummary([
      field("EGUN", "IFR", [per(0, 4, "IFR"), per(4, 24, "VFR"), per(12, 18, "MVFR", { changeType: "TEMPO", wxRaw: "-SHSN" })]),
    ], [], NOW);
    expect(s.trend).toBe("improving");
    expect(s.detail).toBe("1 field below VFR now, none by 10Z; 1 below VFR again 18–00Z.");
  });
  it("all VFR throughout → steady and quiet; an unreporting field is named UNKNOWN, not VFR", () => {
    const s = commandWxSummary([
      field("RJTY", "VFR", [per(0, 24, "VFR")]),
      field("VTBU", null),
    ], [], NOW);
    expect(s.trend).toBe("quiet");
    expect(s.unknownNow).toEqual(["VTBU"]);
    expect(s.detail).toContain("1 field VFR through the TAF");
    expect(s.detail).toContain("VTBU has no observation — UNKNOWN, not VFR");
  });
  it("nothing reporting at all → UNKNOWN, never quiet", () => {
    const s = commandWxSummary([field("VTBU", null)], [], NOW);
    expect(s.trend).toBe("unknown");
    expect(s.tone).toBe("u");
  });
  it("the band holds every field each hour, worst first", () => {
    const s = commandWxSummary([field("A", "VFR", [per(0, 24, "VFR")]), field("B", "IFR", [per(0, 24, "IFR")])], [], NOW);
    expect(s.band).toHaveLength(24);
    expect(s.band[0]).toEqual(["IFR", "VFR"]);
  });
});

describe("commandWxSummary — countries followed", () => {
  it("names a followed country with no tracked field, never one that has a field", () => {
    const s = commandWxSummary([field("OJAQ", "VFR", [per(0, 24, "VFR")], {}, null, "Jordan")], ["Jordan", "Iran", "JO", "Syria"], NOW);
    expect(s.unread).toEqual(["Iran", "Syria"]);
  });
});

describe("mergeIssues", () => {
  it("observed thunder and freezing precipitation are red; a forecast is amber", () => {
    const iss = mergeIssues([
      { ...field("ETAR", "LIFR"), wx: { icao: "ETAR", metar: metar("LIFR", { wxRaw: "FZFG" }), taf: null } },
      field("ETAD", "VFR", [per(12, 20, "MVFR", { wxRaw: "-SHSN" })]),
    ], NOW);
    const fz = iss.find((i) => i.kind === "freezing")!;
    expect(fz.tone).toBe("r");
    expect(fz.when).toBe("now");
    const sn = iss.find((i) => i.kind === "snow")!;
    expect(sn.tone).toBe("a");
    expect(sn.fields).toEqual(["ETAD"]);
    expect(sn.when).toBe("18Z–02Z");
    expect(iss[0].tone).toBe("r");
  });
  it("blowing dust merges across fields with a union window and its sources", () => {
    const iss = mergeIssues([
      { ...field("OKAS", "MVFR"), wx: { icao: "OKAS", metar: metar("MVFR", { wxRaw: "BLDU" }), taf: { icao: "OKAS", issuedAt: iso(0), raw: "", periods: [per(0, 24, "MVFR"), per(2, 8, "IFR", { changeType: "TEMPO", wxRaw: "DS" })] } } },
      field("OTBH", "VFR", [per(0, 24, "VFR"), per(4, 9, "IFR", { changeType: "TEMPO", wxRaw: "BLSA" })]),
    ], NOW);
    const d = iss.find((i) => i.kind === "dust")!;
    expect(d.fields).toEqual(["OKAS", "OTBH"]);
    expect(d.sources).toEqual(["METAR", "TAF"]);
    expect(d.tone).toBe("a");
    expect(d.when).toBe("now–15Z");
  });
  it("a heavy dust storm observed is red", () => {
    const iss = mergeIssues([{ ...field("OKAS", "IFR"), wx: { icao: "OKAS", metar: metar("IFR", { wxRaw: "+DS" }), taf: null } }], NOW);
    expect(iss.find((i) => i.kind === "dust")!.tone).toBe("r");
  });
  it("gusts read from the METAR, the TAF and the model, with the range", () => {
    const iss = mergeIssues([
      { ...field("OJAQ", "VFR"), wx: { icao: "OJAQ", metar: metar("VFR", { windGustKt: 34 }), taf: null } },
      field("OJMS", "VFR", [], {}, { label: "OJMS", lat: 0, lon: 0, severity: "elevated", flags: ["Gusts 38 kt 10–16Z"] }),
    ], NOW);
    const g = iss.find((i) => i.kind === "gusts")!;
    expect(g.label).toBe("Gusts 34–38 kt");
    expect(g.tone).toBe("a");
    expect(g.sources).toEqual(["METAR", "model"]);
  });
  it("a severe model hazard is red only for the kind that made it severe", () => {
    const iss = mergeIssues([field("KDOV", "VFR", [], {}, { label: "KDOV", lat: 0, lon: 0, severity: "severe", flags: ["Gusts 52 kt 18–23Z", "Thunderstorms 18–20Z"] })], NOW);
    expect(iss.find((i) => i.kind === "gusts")!.tone).toBe("r");
    expect(iss.find((i) => i.kind === "ts")!.tone).toBe("a");
  });
  it("an amber or red crosswind is an issue; a green one is not", () => {
    const xw = (flag: "g" | "a" | "r") => ({ ident: "01", headingDegT: 10, headKt: 5, crossKt: 22, gustCrossKt: null, flag });
    expect(mergeIssues([field("OJAQ", "VFR", [], { xwind: xw("g") })], NOW).some((i) => i.kind === "xwind")).toBe(false);
    const i = mergeIssues([field("OJAQ", "VFR", [], { xwind: xw("a") })], NOW).find((x) => x.kind === "xwind")!;
    expect(i.label).toBe("Crosswind to 22 kt on the favoured runway");
    expect(i.when).toBe("now");
  });
  it("a quiet field raises nothing", () => {
    expect(mergeIssues([field("RJTY", "VFR", [per(0, 24, "VFR")])], NOW)).toEqual([]);
  });
});
