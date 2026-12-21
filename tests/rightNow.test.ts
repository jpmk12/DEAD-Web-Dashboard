import { describe, it, expect } from "vitest";
import { badgeFor, buildRightNow, rollSeen, parseSeenState, placeKey, spectrumSig, type RnInputs, type RnTransition } from "../lib/rightNow";

const NOW = Date.parse("2026-12-19T11:56:00Z");
const LOOK = NOW - 18 * 3_600_000;
const tr = (kind: RnTransition["kind"], id: string, label: string, from: string | null, to: string, direction: RnTransition["direction"], axis?: string): RnTransition =>
  ({ kind, id, label, axis, from, to, direction, reason: "" });

// The review's Dec 19 capture, as the Right Now inputs.
function capture(): RnInputs {
  return {
    nowMs: NOW,
    delta: {
      sinceMs: LOOK, firstLook: false,
      worse: [tr("iw", "mp-iran", "CENTCOM · Iran", "calm", "warning", "worse"), tr("iw", "mp-taiwan", "INDOPACOM · Taiwan", "calm", "watch", "worse"), tr("sitrep", "ETAR:wx", "ETAR", "g", "r", "worse", "wx"), tr("sitrep", "OJAQ:wx", "OJAQ", "g", "a", "worse", "wx")],
      better: [tr("sitrep", "ETAD:infra", "ETAD", "a", "g", "better", "infra"), tr("iw", "mp-southcom", "SOUTHCOM", "watch", "calm", "better")],
      fresh: [],
      dark: [tr("sitrep", "ETAD:threat", "ETAD", "a", "u", "dark", "threat"), tr("sitrep", "KWRI:infra", "KWRI", "g", "u", "dark", "infra")],
      attention: [{ surface: "country", id: "Yemen", label: "Yemen", worsenedDay: "2026-12-14", daysSinceOpen: null }],
    },
    boards: [
      { problemId: "mp-iran", label: "CENTCOM · Iran", level: "warning", trajectory: "deteriorating", drivers: [{ description: "Strait of Hormuz: 154 interdiction acts in 7 days", state: "active" }] },
      { problemId: "mp-taiwan", label: "INDOPACOM · Taiwan", level: "watch", trajectory: "deteriorating" },
      { problemId: "mp-southcom", label: "SOUTHCOM", level: "calm", trajectory: "improving" },
      { problemId: "mp-euc", label: "EUCOM · Ukraine", level: "calm", trajectory: "steady" },
    ],
    fields: [
      { icao: "ETAR", label: "Ramstein", status: { wx: "r", ops: "g", threat: "a", infra: "g", spectrum: "g" }, driver: "freezing rain 06–12Z", worse: ["wx"] },
      { icao: "OJAQ", label: "King Hussein", status: { wx: "a", ops: "g", threat: "g", infra: "g", spectrum: "g" }, driver: "IFR vis 05Z", worse: ["wx"] },
      { icao: "ETAD", label: "Spangdahlem", status: { wx: "a", ops: "g", threat: "u", infra: "g", spectrum: "g" }, driver: "IFR", worse: [] },
      { icao: "KWRI", label: "McGuire", status: { wx: "g", ops: "g", threat: "u", infra: "u", spectrum: "g" }, driver: "", worse: [] },
    ],
    places: [
      { id: "1", kind: "country", label: "Russia", country: "Russia", composite: "red", chronicity: { streak: 41, label: null }, topDriver: "Conflict — Russia vs Ukraine" },
      { id: "2", kind: "country", label: "Yemen", country: "Yemen", composite: "red", chronicity: { streak: 38, label: null }, topDriver: "Conflict — Yemen" },
      { id: "3", kind: "base", label: "Prince Sultan Air Base", country: "Saudi Arabia", composite: "red", chronicity: { streak: 9, label: null }, topDriver: "Conflict near base" },
      { id: "4", kind: "country", label: "Jordan", country: "Jordan", composite: "amber", topDriver: "State Level 3" },
    ],
    access: [
      { id: "reach-a-Belarus", title: "Belarus", sub: "Ordered departure — evacuation · Level 4", tone: "red", cat: "neo", mine: false, country: "Belarus" },
      { id: "reach-fp-conflict-x", title: "King Hussein International Airport", sub: "IS vs Civilians ~187km", tone: "amber", cat: "conflict", mine: false },
      { id: "reach-h-OJAQ", title: "OJAQ", sub: "IFR vis 05Z", tone: "amber", cat: "weather", mine: false },
    ],
    spectrum: { led: "a", headline: "GPS jamming over Iran", why: "PNT active on the CENTCOM · Iran board.", problemId: "mp-iran", boardLabel: "CENTCOM · Iran", others: ["cyber watching", "space weather quiet"] },
    seen: { at: LOOK, access: ["reach-fp-conflict-x", "reach-h-OJAQ"], spectrum: "a|GPS jamming over Iran" },
  };
}
const block = (r: ReturnType<typeof buildRightNow>, key: string) => r.blocks.find((b) => b.key === key)!;

describe("badgeFor — the one rule", () => {
  it("LOOK NOW only for high, changed, inside the AO", () => {
    expect(badgeFor("high", true, true)).toBe("look");
    expect(badgeFor("high", false, true)).toBe("known");
    expect(badgeFor("high", true, false)).toBe("watch");
    expect(badgeFor("elevated", true, true)).toBe("watch");
    expect(badgeFor("unknown", true, true)).toBe("nodata");
    expect(badgeFor("green", false, true)).toBe("clear");
    expect(badgeFor(null, false, true)).toBe("loading");
  });
});

describe("buildRightNow on the Dec 19 capture", () => {
  const r = buildRightNow(capture());

  it("the Iran board moved up to warning since the look: LOOK NOW, with its driver", () => {
    const b = block(r, "boards");
    expect(b.badge).toBe("look");
    expect(b.headline).toBe("CENTCOM · Iran is at WARNING");
    expect(b.why).toMatch(/^Up from calm since you last looked \(18 h ago\), still getting worse\. Driver: Strait of Hormuz/);
    expect(b.also).toEqual(["INDOPACOM · Taiwan ▲ watch", "2 calm"]);
    expect(b.door).toEqual({ kind: "board", id: "mp-iran" });
  });

  it("ETAR weather went red since the look: LOOK NOW, runners-up worded", () => {
    const b = block(r, "fields");
    expect(b.badge).toBe("look");
    expect(b.headline).toBe("ETAR: weather RED");
    expect(b.why).toBe("Went RED since you last looked (18 h ago). Freezing rain 06–12Z.");
    expect(b.also).toEqual(["OJAQ ▲ amber (IFR vis 05Z)", "ETAD amber (IFR)", "KWRI 2 feeds dark"]);
    expect(b.doorLabel).toBe("Open the ETAR SITREP →");
  });

  it("Belarus ordered departure is new but outside the AO: WATCH", () => {
    const b = block(r, "access");
    expect(b.badge).toBe("watch");
    expect(b.headline).toBe("Belarus: Ordered departure");
    expect(b.why).toMatch(/^New since your last look, outside your AO\./);
    expect(b.also).toEqual(["1 conflict near a field", "1 weather hazard"]);
    expect(b.doorLabel).toBe("All 3 access items →");
  });

  it("the same red access item naming your hub and new is LOOK NOW", () => {
    const i = capture();
    i.access = [{ ...i.access![0], mine: true }];
    expect(block(buildRightNow(i), "access").badge).toBe("look");
  });

  it("standing reds are KNOWN, with their age and the place you haven't opened", () => {
    const b = block(r, "places");
    expect(b.badge).toBe("known");
    expect(b.headline).toBe("3 places red, none new");
    expect(b.why).toBe("Russia, Yemen, Prince Sultan Air Base have been red 9–41 days. Unchanged since you last looked.");
    expect(b.also[0]).toBe("⚑ You haven't opened Yemen since it went up (12-14)");
    expect(b.door).toEqual({ kind: "country", country: "Yemen" });
  });

  it("a place that went red since the look is LOOK NOW", () => {
    const i = capture();
    i.delta!.worse.push(tr("posture", placeKey(i.places![2]), "Prince Sultan Air Base", "amber", "red", "worse"));
    const b = block(buildRightNow(i), "places");
    expect(b.badge).toBe("look");
    expect(b.headline).toBe("Prince Sultan Air Base went RED");
    expect(b.also[0]).toBe("2 other red, standing");
  });

  it("spectrum amber is WATCH; the summary counts badges; look-now blocks lead", () => {
    expect(block(r, "spectrum").badge).toBe("watch");
    expect(r.summary).toBe("2 need a look now · 2 to watch · 1 known and unchanged");
    expect(r.blocks.map((b) => b.key)).toEqual(["boards", "fields", "access", "spectrum", "places"]);
  });

  it("better and went-dark lines come from the look; dark is never better", () => {
    expect(r.better).toEqual(["ETAD infrastructure → green", "SOUTHCOM → calm"]);
    expect(r.dark).toEqual(["ETAD threat", "KWRI infrastructure"]);
    expect(r.sinceLabel).toBe("your last look 18 h ago");
  });
});

describe("states that must never read as calm", () => {
  it("nothing loaded is READING, not clear", () => {
    const r = buildRightNow({ nowMs: NOW, delta: null, boards: null, fields: null, places: null, access: null, spectrum: null, seen: null });
    expect(r.blocks.every((b) => b.badge === "loading")).toBe(true);
    expect(r.summary).toBe("5 still reading");
  });
  it("a field with only UNKNOWN lights is NO DATA", () => {
    const i = capture();
    i.fields = [{ icao: "KWRI", label: "McGuire", status: { wx: "u", ops: "u", threat: "u", infra: "u", spectrum: "u" }, driver: "", worse: [] }];
    const b = block(buildRightNow(i), "fields");
    expect(b.badge).toBe("nodata");
    expect(b.why).toMatch(/UNKNOWN, not clear/);
  });
  it("green everywhere says absence of signal, not calm", () => {
    const i = capture();
    i.fields = i.fields!.map((f) => ({ ...f, status: { wx: "g", ops: "g", threat: "g", infra: "g", spectrum: "g" }, worse: [] }));
    const b = block(buildRightNow(i), "fields");
    expect(b.badge).toBe("clear");
    expect(b.why).toMatch(/absence of signal/);
  });
  it("no look recorded: nothing claims to be new", () => {
    const i = capture();
    i.seen = null;
    i.access = [{ ...i.access![0], mine: true }];
    expect(block(buildRightNow(i), "access").badge).toBe("known");
  });
});

describe("rollSeen — the per-browser look for access and spectrum", () => {
  const snap = (ids: string[]) => ({ access: ids, spectrum: spectrumSig({ led: "a", headline: "x", why: "", others: [] }) });
  it("first look has no baseline; a look an hour later compares with the last", () => {
    const a = rollSeen(null, snap(["a"]), NOW);
    expect(a.baseline).toBeNull();
    const b = rollSeen(a.next, snap(["a", "b"]), NOW + 2 * 3_600_000);
    expect(b.baseline?.access).toEqual(["a"]);
    // A reload inside the hour keeps the same baseline.
    const c = rollSeen(b.next, snap(["a", "b", "c"]), NOW + 2 * 3_600_000 + 60_000);
    expect(c.baseline?.access).toEqual(["a"]);
  });
  it("parses only well-formed storage", () => {
    expect(parseSeenState(null)).toBeNull();
    expect(parseSeenState({ lastAt: "x" })).toBeNull();
    const s = rollSeen(null, snap(["a"]), NOW).next;
    expect(parseSeenState(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});
