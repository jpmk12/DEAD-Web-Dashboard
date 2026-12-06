import { describe, it, expect } from "vitest";
import { icaoToken, tripsCovering, latLonLabel, hereCacheKey } from "../lib/tripPlace";

describe("tripPlace (2026-12-06: 'the name changed but the location didn't')", () => {
  it("an ICAO written in capitals is an airfield; a town never is", () => {
    expect(icaoToken("ETAD")).toBe("ETAD");
    expect(icaoToken("  ETAD Spangdahlem")).toBe("ETAD");
    expect(icaoToken("OJMS – Muwaffaq Salti")).toBe("OJMS");
    expect(icaoToken("KDOV (Dover AFB)")).toBe("KDOV");
    expect(icaoToken("OJMS, Jordan")).toBe("OJMS");
    expect(icaoToken("Rome")).toBeNull();
    expect(icaoToken("Bonn, Germany")).toBeNull();
    expect(icaoToken("etad")).toBeNull();
    expect(icaoToken("ETADX")).toBeNull();
    expect(icaoToken("1234")).toBeNull();
    expect(icaoToken("")).toBeNull();
  });

  it("the trip that drives the dashboard is the latest start among those covering today", () => {
    const trips = [
      { id: "a", label: "Jordan", startDate: "2026-11-20", endDate: "2026-12-20" },
      { id: "b", label: "Spangdahlem", startDate: "2026-12-01", endDate: "2026-12-10" },
      { id: "c", label: "Past", startDate: "2026-10-01", endDate: "2026-10-05" },
    ];
    expect(tripsCovering(trips, "2026-12-06").map((t) => t.id)).toEqual(["b", "a"]);
    expect(tripsCovering(trips, "2026-12-15").map((t) => t.id)).toEqual(["a"]);
    expect(tripsCovering(trips, "2026-09-01")).toEqual([]);
  });

  it("coordinates read as hemisphere degrees; missing reads as a dash", () => {
    expect(latLonLabel(49.9727, 6.6925)).toBe("49.97°N 6.69°E");
    expect(latLonLabel(-33.86, -70.65)).toBe("33.86°S 70.65°W");
    expect(latLonLabel(undefined, 5)).toBe("—");
  });

  it("the 'Where you are' cache key changes when the trip moves, is renamed, or home moves", () => {
    const t = { id: "t1", lat: 31.17, lon: 36.94, label: "Jordan" };
    const home = { lat: 40.0, lon: -74.5 };
    const k = hereCacheKey("me@x", "Europe/Berlin", t, home);
    expect(hereCacheKey("me@x", "Europe/Berlin", { ...t, lat: 49.97, lon: 6.69 }, home)).not.toBe(k);
    expect(hereCacheKey("me@x", "Europe/Berlin", { ...t, label: "Spangdahlem" }, home)).not.toBe(k);
    expect(hereCacheKey("me@x", "Europe/Berlin", t, { lat: 41, lon: -74.5 })).not.toBe(k);
    expect(hereCacheKey("me@x", "Europe/Berlin", null, home)).not.toBe(k);
    expect(hereCacheKey("me@x", "Europe/Berlin", { ...t }, { ...home })).toBe(k);
  });
});
