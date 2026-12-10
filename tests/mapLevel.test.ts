import { describe, it, expect } from "vitest";
import {
  autoLayers, autoName, mergeLayers, toggleOverride, sanitizeOverrides, levelBounds, geometryBounds,
  withMinSpan, boxAround, WORLD_BOUNDS, COMMAND_BOUNDS, MAP_LAYER_KEYS, type MapLayerKey,
} from "@/lib/mapLevel";
import type { Place } from "@/lib/osintPlace";

const P = (aor: Place["aor"], country: string | null = null, leaf: Place["leaf"] = null): Place => ({ aor, country, leaf });

describe("auto layers by level", () => {
  it("the world draws the commands and what is elevated, nothing heavy", () => {
    const w = autoLayers(P(null));
    expect(w).toEqual(expect.arrayContaining(["commands", "straits", "iwareas", "neo", "forces"]));
    for (const heavy of ["milair", "ships", "informRisk", "rings", "conflict", "radar"] as MapLayerKey[]) expect(w).not.toContain(heavy);
  });
  it("each level down adds what that level is about", () => {
    const cmd = autoLayers(P("CENTCOM"));
    expect(cmd).toEqual(expect.arrayContaining(["conflict", "acled", "maritime", "disasters", "routes"]));
    expect(cmd).not.toContain("gps");
    const country = autoLayers(P("CENTCOM", "Jordan"));
    expect(country).toEqual(expect.arrayContaining(["gps", "gpstests", "overflight", "czones", "airfields"]));
    const field = autoLayers(P("CENTCOM", "Jordan", { kind: "field", id: "OJAQ" }));
    expect(field).toEqual(expect.arrayContaining(["radar", "sigmets", "navwarn", "hazards"]));
    expect(autoLayers(P("CENTCOM"))).not.toContain("radar"); // radar only at the field
  });
  it("areas and domains draw their own picture", () => {
    expect(autoLayers(P("CENTCOM", null, { kind: "strait", id: "hormuz" }))).toEqual(expect.arrayContaining(["straits", "maritime", "navwarn"]));
    expect(autoLayers(P("CENTCOM", null, { kind: "board", id: "mp-iran" }))).toEqual(expect.arrayContaining(["iwareas", "conflict", "gps"]));
    const space = autoLayers(P(null, null, { kind: "domain", id: "SPACECOM" }));
    expect(space).toEqual(expect.arrayContaining(["launches", "gps", "gpstests", "outages"]));
    expect(autoLayers(P(null, null, { kind: "domain", id: "TRANSCOM" }))).toEqual(expect.arrayContaining(["straits", "routes", "enroute"]));
  });
  it("comes back in catalogue order with no duplicates", () => {
    const xs = autoLayers(P(null, null, { kind: "domain", id: "TRANSCOM" }));
    expect(new Set(xs).size).toBe(xs.length);
    expect(xs).toEqual(MAP_LAYER_KEYS.filter((k) => xs.includes(k)));
  });
  it("names the level for the View button", () => {
    expect(autoName(P(null))).toBe("world");
    expect(autoName(P("EUCOM", "Germany", { kind: "field", id: "ETAD" }))).toBe("airfield");
    expect(autoName(P("CENTCOM", null, { kind: "strait", id: "hormuz" }))).toBe("strait");
  });
});

describe("your toggles sit on top of the level", () => {
  const auto = autoLayers(P("CENTCOM"));
  it("an override wins; everything else follows the level", () => {
    const on = mergeLayers(auto, { milair: true, conflict: false });
    expect(on.milair).toBe(true);
    expect(on.conflict).toBe(false);
    expect(on.acled).toBe(true);
    expect(on.ships).toBe(false);
  });
  it("toggling back to what the level draws leaves no override", () => {
    const o1 = toggleOverride(auto, {}, "conflict");
    expect(o1).toEqual({ conflict: false });
    expect(toggleOverride(auto, o1, "conflict")).toEqual({});
    expect(toggleOverride(auto, {}, "milair")).toEqual({ milair: true });
  });
  it("a stored override from an older build is cleaned", () => {
    expect(sanitizeOverrides({ milair: true, bogus: true, conflict: "yes" })).toEqual({ milair: true });
    expect(sanitizeOverrides(null)).toEqual({});
    expect(sanitizeOverrides([1, 2])).toEqual({});
  });
});

describe("what the map fits to", () => {
  it("the world and a command", () => {
    expect(levelBounds(P(null))).toEqual(WORLD_BOUNDS);
    expect(levelBounds(P("EUCOM"))).toEqual(COMMAND_BOUNDS.EUCOM);
    expect(levelBounds(P("UNKNOWN"))).toEqual(WORLD_BOUNDS);
  });
  it("a small country keeps context; a missing geometry falls back to the centroid, then the command", () => {
    const qatar = levelBounds(P("CENTCOM", "Qatar"), { countryBounds: [[24.5, 50.7], [26.2, 51.6]] });
    expect(qatar[1][0] - qatar[0][0]).toBeGreaterThanOrEqual(7);
    expect(qatar[1][1] - qatar[0][1]).toBeGreaterThanOrEqual(7);
    const big = levelBounds(P("AFRICOM", "Sudan"), { countryBounds: [[8.7, 21.8], [22, 38.6]] });
    expect(big).toEqual([[8.7, 21.8], [22, 38.6]]);
    const byCentroid = levelBounds(P("CENTCOM", "Jordan"), { countryCentroid: [31, 36] });
    expect(byCentroid).toEqual(boxAround(31, 36, 3.5, 3.5));
    expect(levelBounds(P("CENTCOM", "Jordan"))).toEqual(COMMAND_BOUNDS.CENTCOM);
  });
  it("an airfield is ~16° wide around the field; with no position it is its country", () => {
    const f = levelBounds(P("EUCOM", "Germany", { kind: "field", id: "ETAD" }), { fieldAt: { lat: 49.97, lon: 6.69 } });
    expect(f[1][1] - f[0][1]).toBeCloseTo(16, 5);
    expect(levelBounds(P("EUCOM", "Germany", { kind: "field", id: "ETAD" }), { fieldAt: { lat: 0, lon: 0 }, countryCentroid: [51, 10] })).toEqual(boxAround(51, 10, 3.5, 3.5));
  });
  it("a strait, a board's box, a domain", () => {
    const h = levelBounds(P("CENTCOM", null, { kind: "strait", id: "hormuz" }));
    expect(h[0][0]).toBeLessThan(26.57); expect(h[1][0]).toBeGreaterThan(26.57);
    expect(levelBounds(P("CENTCOM", null, { kind: "strait", id: "atlantis" }))).toEqual(COMMAND_BOUNDS.CENTCOM);
    expect(levelBounds(P("CENTCOM", null, { kind: "board", id: "x" }), { boardBox: { latMin: 20, latMax: 40, lonMin: 40, lonMax: 65 } })).toEqual([[20, 40], [40, 65]]);
    expect(levelBounds(P("CENTCOM", null, { kind: "board", id: "x" }), { boardBox: { latMin: 5, latMax: 5, lonMin: 1, lonMax: 2 } })).toEqual(COMMAND_BOUNDS.CENTCOM);
    expect(levelBounds(P(null, null, { kind: "domain", id: "CYBERCOM" }))).toEqual(WORLD_BOUNDS);
  });
  it("minimum span grows about the centre and never past the poles", () => {
    expect(withMinSpan([[10, 10], [12, 12]], 8)).toEqual([[7, 7], [15, 15]]);
    expect(withMinSpan([[83, 0], [84, 1]], 10)[1][0]).toBe(85);
  });
});

describe("a country's box from its geometry", () => {
  it("a polygon and a multipolygon", () => {
    expect(geometryBounds({ type: "Polygon", coordinates: [[[35, 29], [39, 29], [39, 33], [35, 33], [35, 29]]] })).toEqual([[29, 35], [33, 39]]);
    expect(geometryBounds({ type: "MultiPolygon", coordinates: [[[[1, 1], [2, 2], [1, 2]]], [[[5, -3], [6, -2], [5, -2]]]] })).toEqual([[-3, 1], [2, 6]]);
  });
  it("a country across the dateline takes its largest ring, never a band round the world", () => {
    const mainland = [[30, 50], [100, 70], [170, 65], [60, 45], [30, 50]];
    const sliver = [[-180, 65], [-170, 66], [-175, 64]];
    const b = geometryBounds({ type: "MultiPolygon", coordinates: [[mainland], [sliver]] });
    expect(b).toEqual([[45, 30], [70, 170]]);
  });
  it("nothing readable is null", () => {
    expect(geometryBounds(null)).toBeNull();
    expect(geometryBounds({ type: "Point", coordinates: [1, 2] })).toBeNull();
  });
});
