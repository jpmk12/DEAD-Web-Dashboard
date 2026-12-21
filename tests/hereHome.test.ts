import { describe, it, expect } from "vitest";
import { categoryDriver, tafNextChange, changeLine, localHhmm, holidayLine, homeNote, inNwsCoverage } from "../lib/hereHome";
import type { TafPeriod } from "../lib/types";

const P = (from: string, to: string, cat: TafPeriod["flightCategory"], changeType = ""): TafPeriod => ({ from, to, changeType, flightCategory: cat, summary: "" });

describe("categoryDriver — what sets the category", () => {
  it("names the ceiling when it is the lower class (ETAD OVC005)", () => {
    expect(categoryDriver("IFR", 500, 6)).toBe("ceiling 500 ft");
  });
  it("names the visibility when it is the lower class", () => {
    expect(categoryDriver("IFR", 4000, 2)).toBe("visibility 2 mi");
  });
  it("both when they tie, nothing for VFR or UNKNOWN", () => {
    expect(categoryDriver("IFR", 800, 2)).toBe("ceiling 800 ft · visibility 2 mi");
    expect(categoryDriver("VFR", 500, 1)).toBeNull();
    expect(categoryDriver("UNKNOWN", 500, 1)).toBeNull();
    expect(categoryDriver("MVFR", null, null)).toBeNull();
  });
});

describe("tafNextChange — the next prevailing change", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  const periods = [
    P("2026-12-19T06:00:00Z", "2026-12-19T15:00:00Z", "IFR"),
    P("2026-12-19T13:00:00Z", "2026-12-19T14:00:00Z", "LIFR", "TEMPO"),
    P("2026-12-19T15:00:00Z", "2026-12-20T06:00:00Z", "MVFR", "FM"),
  ];
  it("skips TEMPO and finds the FM to MVFR", () => {
    const c = tafNextChange(periods, now, "IFR");
    expect(c).toEqual({ cat: "MVFR", atISO: "2026-12-19T15:00:00Z" });
    expect(changeLine("IFR", c)).toBe("IFR until ~15Z, then MVFR");
  });
  it("no change when the next period keeps the category, or now is UNKNOWN", () => {
    expect(tafNextChange(periods, now, "MVFR")).toBeNull();
    expect(tafNextChange(periods, now, "UNKNOWN")).toBeNull();
    expect(changeLine("IFR", null)).toBeNull();
  });
});

describe("wording", () => {
  it("local times, holidays, home", () => {
    expect(localHhmm("2026-12-19T16:31")).toBe("16:31");
    expect(localHhmm(null)).toBeNull();
    expect(holidayLine({ label: "Christmas Day", date: "2026-12-25", daysUntil: 6, active: false }, "Germany")).toBe("Christmas Day Fri 25 is a public holiday in Germany");
    expect(holidayLine({ label: "Christmas Day", date: "2026-12-25", daysUntil: 0, active: true }, "Germany")).toBe("Christmas Day is a public holiday in Germany today");
    expect(homeNote({ live: true, events: [] })).toBe("Nothing notable at home · no weather alerts");
    expect(homeNote({ live: false, events: [] })).toMatch(/UNKNOWN/);
    expect(homeNote({ live: true, events: ["Winter Storm Warning", "Winter Storm Warning"] })).toBe("Winter Storm Warning at home");
    expect(homeNote(null)).toBe("Nothing notable at home");
  });
  it("NWS coverage: New Jersey yes, Germany no", () => {
    expect(inNwsCoverage(40.0, -74.6)).toBe(true);
    expect(inNwsCoverage(49.97, 6.69)).toBe(false);
  });
});
