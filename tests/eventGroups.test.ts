import { describe, it, expect } from "vitest";
import {
  inScope, eventsInScope, applyLens, lensCounts, groupByPlace, mergeDyads, gridClusters, clusterCellDeg,
  isNewSince, type EventRow,
} from "../lib/eventGroups";

const ev = (p: Partial<EventRow> & { id: string }): EventRow => ({
  kind: "kinetic", title: p.id, sub: "", tone: "amber", aor: "CENTCOM", lat: 33, lon: 44, score: 50, ...p,
});

describe("inScope", () => {
  const amman = { lat: 31.95, lon: 35.93 };
  it("matches a command by its AOR", () => {
    expect(inScope(ev({ id: "a" }), { kind: "command", aor: "CENTCOM" })).toBe(true);
    expect(inScope(ev({ id: "a" }), { kind: "command", aor: "EUCOM" })).toBe(false);
  });
  it("a named country decides, whatever the distance", () => {
    const r = ev({ id: "a", country: "Jordan", lat: 10, lon: 10 });
    expect(inScope(r, { kind: "country", country: "jordan", centroid: amman })).toBe(true);
    expect(inScope(ev({ id: "b", country: "Iraq", lat: 31.9, lon: 35.9 }), { kind: "country", country: "Jordan", centroid: amman })).toBe(false);
  });
  it("an unnamed event counts only near the centre, never with no centre", () => {
    const near = ev({ id: "n", country: null, lat: 32.5, lon: 36.5 });
    expect(inScope(near, { kind: "country", country: "Jordan", centroid: amman })).toBe(true);
    expect(inScope(near, { kind: "country", country: "Jordan", centroid: null })).toBe(false);
    expect(inScope(ev({ id: "f", country: null, lat: 50, lon: 10 }), { kind: "country", country: "Jordan", centroid: amman })).toBe(false);
  });
  it("0/0 is not a position", () => {
    expect(inScope(ev({ id: "z", lat: 0, lon: 0 }), { kind: "point", lat: 0, lon: 0, radiusKm: 100 })).toBe(false);
  });
  it("a box can cross the antimeridian", () => {
    const box = { kind: "box" as const, latMin: -20, latMax: 20, lonMin: 170, lonMax: -170 };
    expect(inScope(ev({ id: "e", lat: 0, lon: 175 }), box)).toBe(true);
    expect(inScope(ev({ id: "w", lat: 0, lon: -175 }), box)).toBe(true);
    expect(inScope(ev({ id: "x", lat: 0, lon: 0 }), box)).toBe(false);
  });
  it("eventsInScope filters", () => {
    expect(eventsInScope([ev({ id: "a" }), ev({ id: "b", aor: "EUCOM" })], { kind: "command", aor: "EUCOM" }).map((r) => r.id)).toEqual(["b"]);
  });
});

describe("lenses", () => {
  const since = Date.parse("2026-12-09T00:00:00Z");
  const rows = [
    ev({ id: "old", timeISO: "2026-12-01T00:00:00Z", lat: 32, lon: 36 }),
    ev({ id: "new", timeISO: "2026-12-10T00:00:00Z", lat: 10, lon: 10 }),
    ev({ id: "undated", timeISO: null, lat: 32, lon: 36 }),
  ];
  const ctx = { myFields: [{ lat: 31.9, lon: 35.9 }], sinceMs: since };
  it("an undated event never claims new", () => {
    expect(isNewSince(rows[2], since)).toBe(false);
    expect(applyLens(rows, "new", ctx).map((r) => r.id)).toEqual(["new"]);
  });
  it("near my airfields", () => {
    expect(applyLens(rows, "near", ctx).map((r) => r.id)).toEqual(["old", "undated"]);
  });
  it("counts say zero, never a guess, when the lens has no basis", () => {
    expect(lensCounts(rows, { myFields: [], sinceMs: 0 })).toEqual({ all: 3, near: 0, new: 0 });
  });
});

describe("groupByPlace", () => {
  it("groups by the named country, worst first, unplaced after placed", () => {
    const g = groupByPlace([
      ev({ id: "s1", country: "Syria", tone: "amber", score: 90 }),
      ev({ id: "u1", country: null, tone: "red", score: 99, aor: "CENTCOM" }),
      ev({ id: "i1", country: "Iraq", tone: "red", score: 60 }),
      ev({ id: "s2", country: "syria", tone: "red", score: 40 }),
    ]);
    expect(g.map((x) => x.label)).toEqual(["Syria", "Iraq", "Unplaced · CENTCOM"]);
    expect(g[0].count).toBe(2);
    expect(g[0].worst).toBe("red");
  });
  it("merges one dyad into one line with the best event leading", () => {
    const lines = mergeDyads([
      ev({ id: "a", dyad: "Gov of X - Y", score: 10 }),
      ev({ id: "b", dyad: "gov of x - y ", score: 30 }),
      ev({ id: "c", dyad: "Other", score: 20 }),
      ev({ id: "d", kind: "disaster", dyad: "Gov of X - Y", score: 5 }),
    ]);
    expect(lines.map((l) => [l.lead.id, l.more.map((m) => m.id)])).toEqual([["b", ["a"]], ["c", []], ["d", []]]);
  });
});

describe("gridClusters", () => {
  it("merges a cell and centres on its members", () => {
    const c = gridClusters([
      { id: "a", lat: 33.1, lon: 44.1 }, { id: "b", lat: 33.3, lon: 44.5 }, { id: "c", lat: 10, lon: 10 },
    ], 3);
    expect(c[0].count).toBe(2);
    expect(c[0].lat).toBeCloseTo(33.2);
    expect(c[0].ids.sort()).toEqual(["a", "b"]);
    expect(c[1].count).toBe(1);
  });
  it("no clustering once zoomed in", () => {
    expect(clusterCellDeg(5)).toBeNull();
    expect(clusterCellDeg(2)).toBe(6);
  });
});
