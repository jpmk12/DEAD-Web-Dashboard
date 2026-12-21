import { describe, it, expect } from "vitest";
import { notamSubject, isTaxiwayNotam } from "../lib/notamSubject";
import { labelForCategory, categoryForLabel } from "../lib/familyLabels";

describe("notamSubject — a NOTAM is about the asset it names first", () => {
  it("a taxiway closure that places itself by a runway is a taxiway NOTAM", () => {
    expect(notamSubject("TWY A CLSD BTN TWY B AND ILS HOLD LINE RWY 24")).toBe("taxiway");
    expect(isTaxiwayNotam("TWY A CLSD BTN TWY B AND ILS HOLD LINE RWY 24")).toBe(true);
  });
  it("runway, navaid and airfield subjects", () => {
    expect(notamSubject("RWY 06/24 CLSD")).toBe("runway");
    expect(notamSubject("ILS RWY 24 U/S")).toBe("navaid");
    expect(notamSubject("AD CLSD")).toBe("airfield");
  });
  it("a taxiway lettered AD is not the aerodrome", () => {
    expect(notamSubject("TWY AD CLSD")).toBe("taxiway");
  });
  it("text naming no asset has no subject", () => {
    expect(notamSubject("BIRD ACTIVITY IN VICINITY")).toBeNull();
  });
});

describe("familyLabels — one name per bucket, both directions", () => {
  it("round-trips a category through its label, case-insensitively", () => {
    const name = labelForCategory("school");
    expect(name).toBe("Family/School");
    expect(categoryForLabel("family/school")).toBe("school");
    expect(categoryForLabel("Receipts")).toBeNull();
  });
});

import { routineNotamReason } from "../lib/notamSubject";

describe("routineNotamReason — housekeeping NOTAMs are not access limits (review 2026-12-19, verbatim)", () => {
  it("reads the four Global-reach rows as routine", () => {
    expect(routineNotamReason("P7949/26 RWY 04 RWY END IDENTIFIER LIGHTS UNSERVICEABLE. 29 SEP 17:28 2026 UNTIL 31 DEC 23:59 2026")).toBe("lighting");
    expect(routineNotamReason("P8516/26 RUNWAY 09/27 SHOULDER MARKINGS PRESENT. 15 OCT 21:02 2026 UNTIL 12 JAN 23:59 2027")).toBe("markings");
    expect(routineNotamReason("A0372/22 NEW OBSTACLE STEEL TOWER ERECTION ERECTED AS FLW:- COORD : 29 12 17.50N 47 59 49.")).toBe("obstacle");
    expect(routineNotamReason("M1680/26 OBST RWY 24 LOCALIZER OBSTRUCTION LIGHTS OUT OF SERVICE. 17 NOV 00:59 2026 UNTIL")).toBe("obstacle");
  });
  it("keeps what moves minimums or access", () => {
    expect(routineNotamReason("RWY 05/23 CLSD")).toBeNull();
    expect(routineNotamReason("ILS RWY 22 U/S")).toBeNull();
    expect(routineNotamReason("ALS RWY 04 U/S")).toBeNull();
    expect(routineNotamReason("PAPI RWY 22 U/S")).toBeNull();
    expect(routineNotamReason("RWY 04 EDGE LIGHTS U/S, RWY CLSD")).toBeNull();
    expect(routineNotamReason("TACAN U/S")).toBeNull();
  });
});
