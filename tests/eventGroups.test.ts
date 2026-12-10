import { describe, it, expect } from "vitest";
import {
  inScope, eventsInScope, applyLens, lensCounts, groupByPlace, mergeDyads, gridClusters, clusterCellDeg,
  isNewSince, conflictRowFields, conflictTone, ageLabel, eventAgeDays, type EventRow,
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

describe("conflict rows read UCDP's real layout", () => {
  const NOW = Date.parse("2026-12-10T19:00:00Z");
  // Verbatim shape from lib/conflictEvents toPoint: title = the actor pair, name = the place.
  const ucdp = (name: string, date: string, count = 3) => ({ lat: 13.6, lon: 44.0, name, count, title: "Government of Yemen (North Yemen) vs Forces of the Presidential Leadership Council", src: "ucdp", date, country: "Yemen" });

  it("keys the dyad on the actor pair, not the place", () => {
    const a = conflictRowFields(ucdp("Taiz governorate", "2026-12-08"), NOW);
    const b = conflictRowFields(ucdp("Southern Marib governorate", "2026-12-07"), NOW);
    expect(a.dyad).toBe(b.dyad);
    expect(a.dyad).toMatch(/ vs /);
    expect(a.title).toMatch(/ vs /);
    expect(a.sub).toMatch(/^Taiz governorate/);
  });
  it("merges five places of one pair into ONE line", () => {
    const rows = ["Taiz governorate", "Southwestern Yemen", "Dhubab district", "Alam military base", "Southern Marib governorate"].map((n, i) => ({
      id: `k${i}`, kind: "kinetic" as const, aor: "CENTCOM", lat: 13 + i, lon: 44, ...conflictRowFields(ucdp(n, "2026-12-0" + (i + 1)), NOW),
    }));
    const g = groupByPlace(rows);
    expect(g).toHaveLength(1);
    expect(g[0].lines).toHaveLength(1);
    expect(g[0].lines[0].more).toHaveLength(4);
  });
  it("a capture or a ReliefWeb situation carries no dyad", () => {
    expect(conflictRowFields({ lat: 1, lon: 1, name: "Iran", count: 1, title: "Strike on Isfahan", src: "liveuamap", date: "2026-12-09" }, NOW).dyad).toBeNull();
    expect(conflictRowFields({ lat: 1, lon: 1, name: "Sudan", count: 1, title: "Sudan: Conflict", src: "reliefweb" }, NOW).dyad).toBeNull();
  });
  it("colour is earned by age and size", () => {
    expect(conflictTone("2026-12-08", NOW, { fatal: true, large: false })).toBe("red");
    expect(conflictTone("2026-12-08", NOW, { fatal: false, large: false })).toBe("amber");
    expect(conflictTone("2026-11-20", NOW, { fatal: true, large: true })).toBe("amber");
    expect(conflictTone("2026-10-16", NOW, { fatal: true, large: true })).toBe("slate");
    expect(conflictTone(null, NOW, { fatal: true, large: true })).toBe("slate");
    // A two-month-old UCDP row (the 61-red screenshot) is grey and says its age.
    const old = conflictRowFields(ucdp("Taiz governorate", "2026-10-16", 40), NOW);
    expect(old.tone).toBe("slate");
    expect(old.sub).toMatch(/wk ago/);
    // A capture is never red on its own (own source, size unknown).
    expect(conflictRowFields({ lat: 1, lon: 1, name: "Iran", count: 1, title: "Strike", src: "liveuamap", date: "2026-12-10" }, NOW).tone).toBe("amber");
    expect(conflictRowFields({ lat: 1, lon: 1, name: "Sudan", count: 1, title: "Sudan: Conflict", src: "reliefweb" }, NOW).sub).toMatch(/undated/);
  });
  it("ages read plainly; a junk stamp is undated", () => {
    expect(eventAgeDays("2026-12-10", NOW)).toBe(0);
    expect(ageLabel("2026-12-07", NOW)).toBe("3 d ago");
    expect(ageLabel("2026-10-16", NOW)).toBe("8 wk ago");
    expect(eventAgeDays("soon", NOW)).toBeNull();
    expect(eventAgeDays("2027-01-01", NOW)).toBe(0); // a future stamp is not negative
  });
  it("an all-grey place sorts after a coloured one", () => {
    const mk = (id: string, country: string, tone: "red" | "slate") => ({ id, kind: "kinetic" as const, title: id, sub: "", tone, aor: "AFRICOM", lat: 10, lon: 10, score: 100, country });
    const g = groupByPlace([mk("a", "Sudan", "slate"), mk("b", "Ethiopia", "red")]);
    expect(g.map((x) => x.label)).toEqual(["Ethiopia", "Sudan"]);
    expect(g[1].worst).toBe("slate");
  });
});
