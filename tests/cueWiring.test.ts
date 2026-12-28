import { describe, it, expect } from "vitest";
import { buildCueSpec } from "../lib/cueGrammar";
import { readCueDetector, type CueSensorLeg } from "../lib/cueLadder";
import { litCues, cueIndicator, cueAlerts, cueSummaryLines, cuePatterns, cueMapFeatures, CUE_INDICATOR_ID } from "../lib/cueWiring";
import { buildRightNow } from "../lib/rightNow";
import type { NewsItem } from "../lib/types";

const NOW = Date.parse("2026-12-24T06:12:00Z");
let n = 0;
const post = (text: string, source: string, pubDate: string): NewsItem =>
  ({ id: `w${++n}`, title: text, source, category: "social", pubDate, summary: "", link: `https://x.com/s/${n}` });

const bridgePosts = [
  post("4x KC-46 departed Pease this morning, heading east, filed for Lajes.", "𝕏 @rampwatch_ne", "2026-12-23T04:12:00Z"),
  post("Busy ramp at Lajes: KC-46s on the ramp, 3 more inbound.", "𝕏 @azores_spotter", "2026-12-23T10:30:00Z"),
  post("Tankers landing at Souda all night, counted 5 KC-46/KC-135 so far.", "𝕏 @cretespotter", "2026-12-24T03:50:00Z"),
];
const dg = [
  post("Four B-1Bs landed at Diego Garcia overnight", "𝕏 @indianocean_av", "2026-12-24T02:28:00Z"),
  post("Confirming BONEs on the ground at DG per a source on the island.", "𝕏 @lancer_watch", "2026-12-24T05:31:00Z"),
];
const leadOnly = [post("COBRA 41 flight, 6x F-15E with 2 KC-46, oceanic past Gander, eastbound toward Lakenheath", "𝕏 @fighterspot", "2026-12-24T05:48:00Z")];
const agree: Record<string, CueSensorLeg> = { "bridge:atlantic": { key: "bridge:atlantic", agree: true, text: "ADS-B agrees: tankers above normal at Mid-Atlantic and Mediterranean" } };

const read = (sensors: Record<string, CueSensorLeg> = {}) => [
  readCueDetector(bridgePosts, buildCueSpec("tanker_bridge"), { nowMs: NOW, tiers: {}, sensors }),
  readCueDetector(dg, buildCueSpec("bomber"), { nowMs: NOW, tiers: {} }),
  readCueDetector(leadOnly, buildCueSpec("fighter_drag"), { nowMs: NOW, tiers: {} }),
];

describe("which cues leave the cue board (decision 2)", () => {
  it("a lead stays on the board; corroborated and confirmed travel", () => {
    const lit = litCues(read());
    expect(lit.map((c) => c.template)).toEqual(expect.arrayContaining(["tanker_bridge", "bomber"]));
    expect(lit.some((c) => c.template === "fighter_drag")).toBe(false);
    expect(litCues(read(), "lead").some((c) => c.template === "fighter_drag")).toBe(true);
  });
  it("summary lines name the state and the command", () => {
    const l = cueSummaryLines(read(agree));
    expect(l[0]).toMatch(/^\[CONFIRMED\] Tanker bridge .*\(CENTCOM\)/);
  });
});

describe("the I&W indicator", () => {
  it("chatter alone caps at watching", () => {
    const r = cueIndicator(read(), "CENTCOM", "p1", "2026-12-24T06:12:00Z", true);
    expect(r.def.id).toBe(CUE_INDICATOR_ID);
    expect(r.obs?.observedState).toBe("watching");
    expect(r.obs?.provenance).toMatch(/capped at watching/);
  });
  it("a sensor agreement makes it active", () => {
    expect(cueIndicator(read(agree), "CENTCOM", "p1", "x", true).obs?.observedState).toBe("active");
  });
  it("a lead only is dormant and says so", () => {
    const r = cueIndicator(read(), "EUCOM", "p1", "x", true);
    expect(r.obs?.observedState).toBe("dormant");
    expect(r.obs?.provenance).toMatch(/lead/);
  });
  it("a pool that did not answer is UNOBSERVED, never quiet", () => {
    const r = cueIndicator([], "CENTCOM", "p1", "x", false);
    expect(r.obs).toBeNull();
    expect(r.live).toBe(false);
  });
});

describe("alerts (decision 3)", () => {
  it("corroborated outside your AO raises nothing; inside it raises amber", () => {
    expect(cueAlerts(read(), ["EUCOM"], true).length).toBe(0);
    const a = cueAlerts(read(), ["CENTCOM"], true);
    expect(a).toHaveLength(1);
    expect(a[0].severity).toBe("amber");
  });
  it("confirmed raises anywhere; red inside the AO; the id changes on a climb only", () => {
    const outside = cueAlerts(read(agree), [], true);
    expect(outside).toHaveLength(1);
    expect(outside[0].severity).toBe("amber");
    const inside = cueAlerts(read(agree), ["CENTCOM"], true).find((x) => x.title.startsWith("Tanker bridge"))!;
    expect(inside.severity).toBe("red");
    const corrob = cueAlerts(read(), ["CENTCOM"], true)[0];
    expect(inside.id).not.toBe(corrob.id);
    expect(cueAlerts(read(), ["CENTCOM"], true)[0].id).toBe(corrob.id);
  });
  it("a pool that did not answer alerts nothing", () => {
    expect(cueAlerts(read(agree), ["CENTCOM"], false)).toEqual([]);
  });
});

describe("patterns, map, Right Now", () => {
  it("two kinds of corroborated cue in one command is a pattern", () => {
    const reads = [
      readCueDetector([...bridgePosts], buildCueSpec("tanker_bridge"), { nowMs: NOW, tiers: {} }),
      readCueDetector([post("B-2s landed at Al Udeid tonight", "𝕏 @a", "2026-12-24T01:00:00Z"), post("Two B-2s on the ground at Al Udeid now", "𝕏 @b", "2026-12-24T02:00:00Z")], buildCueSpec("bomber"), { nowMs: NOW, tiers: {} }),
    ];
    expect(cuePatterns(reads)).toEqual([{ aor: "CENTCOM", kinds: expect.arrayContaining(["tanker_bridge", "bomber"]) }]);
  });
  it("map: bridges as lines, groups at their field or the command (said so)", () => {
    const f = cueMapFeatures(read(), (icao) => (icao === "FJDG" ? [-7.3, 72.4] : null), () => [0, 0]);
    expect(f.lines.length).toBeGreaterThanOrEqual(1);
    const dgPt = f.points.find((p) => p.label.includes("Diego Garcia"))!;
    expect(dgPt.placedBy).toBe("field");
    const fighter = f.points.find((p) => p.label.includes("F-15E"))!;
    expect(fighter.placedBy).toBe("command");
  });
  it("Right Now names the first cue on the boards block", () => {
    const r = buildRightNow({ nowMs: NOW, delta: null, boards: [{ problemId: "p", label: "Iran", level: "calm", trajectory: "steady" }], fields: [], places: [], access: [], spectrum: null, seen: null, cues: cueSummaryLines(read(agree)) });
    const b = r.blocks.find((x) => x.key === "boards")!;
    expect(b.also[0]).toMatch(/^Early cue: \[CONFIRMED\] Tanker bridge/);
  });
});
