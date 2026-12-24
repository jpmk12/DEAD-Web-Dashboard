import { describe, it, expect } from "vitest";
import { buildCueSpec, type CueHit } from "../lib/cueGrammar";
import { readCueDetector, foldCopies, similarity, precursorBoard, cueLines, groupState } from "../lib/cueLadder";
import type { NewsItem } from "../lib/types";

const NOW = Date.parse("2026-12-24T06:12:00Z");
let n = 0;
const post = (text: string, source: string, pubDate: string, summary = ""): NewsItem =>
  ({ id: `p${++n}`, title: text, source, category: "social", pubDate, summary, link: `https://x.com/s/${n}` });
const bridge = buildCueSpec("tanker_bridge");
const bomber = buildCueSpec("bomber");
const general = {}; // no tier history → everyone "general"

describe("tanker bridge — waypoints along a chain, the mockup morning", () => {
  const morning = [
    post("4x KC-46 departed Pease this morning, heading east, filed for Lajes. Callsigns GOLD 51-54.", "𝕏 @rampwatch_ne", "2026-12-23T04:12:00Z"),
    post("Busy ramp at Lajes: KC-46s on the ramp, 3 more inbound.", "𝕏 @azores_spotter", "2026-12-23T10:30:00Z"),
    post("Tankers landing at Souda all night, counted 5 KC-46/KC-135 so far.", "𝕏 @cretespotter", "2026-12-24T03:50:00Z"),
  ];

  it("three authors at three waypoints → corroborated, heading for the Gulf (CENTCOM)", () => {
    const r = readCueDetector(morning, bridge, { nowMs: NOW, tiers: general });
    const g = r.groups.find((x) => x.bridge?.chainId === "atlantic")!;
    expect(g.state).toBe("corroborated");
    expect(g.aor).toBe("CENTCOM");
    expect(g.returning).toBe(false);
    expect(g.bridge!.reached.map((w) => w.name)).toEqual(["CONUS east", "Mid-Atlantic", "Mediterranean"]);
    expect(g.why).toMatch(/3 waypoints/);
    expect(r.state).toBe("corroborated");
  });

  it("a sensor that agrees confirms it, and says so", () => {
    const r = readCueDetector(morning, bridge, { nowMs: NOW, tiers: general, sensors: { "bridge:atlantic": { key: "bridge:atlantic", agree: true, text: "ADS-B: 5 tankers near Lajes vs normal 0.8" } } });
    const g = r.groups.find((x) => x.bridge?.chainId === "atlantic")!;
    expect(g.state).toBe("confirmed");
    expect(g.why).toMatch(/ADS-B/);
  });

  it("one author covering two waypoints is a lead, not corroboration", () => {
    const r = readCueDetector([morning[0]], bridge, { nowMs: NOW, tiers: general });
    const g = r.groups.find((x) => x.bridge?.chainId === "atlantic")!;
    expect(g.state).toBe("lead");
    expect(g.why).toMatch(/one author so far/);
  });

  it("tankers at one waypoint only are a sighting, not a bridge", () => {
    const r = readCueDetector([morning[1], post("KC-135 on the ground at Lajes again", "𝕏 @other", "2026-12-23T12:00:00Z")], bridge, { nowMs: NOW, tiers: general });
    const g = r.groups.find((x) => x.bridge?.chainId === "atlantic")!;
    expect(g.state).toBe("quiet");
    expect(g.why).toMatch(/one waypoint is not a bridge/);
    expect(r.state).toBe("quiet");
  });

  it("a wave heading west is returning and never lights the board", () => {
    const back = [
      post("3x KC-135 departed Souda, returning home via Lajes", "𝕏 @a", "2026-12-23T08:00:00Z"),
      post("KC-135s landed at Lajes heading back to the states", "𝕏 @b", "2026-12-23T14:00:00Z"),
    ];
    const r = readCueDetector(back, bridge, { nowMs: NOW, tiers: general });
    const g = r.groups.find((x) => x.bridge?.chainId === "atlantic")!;
    expect(g.returning).toBe(true);
    expect(precursorBoard([r]).find((row) => row.aor === "CENTCOM")!.cells.tanker_bridge).toBe("quiet");
  });

  it("posts older than 72 h do not count, but are tallied", () => {
    const r = readCueDetector([post("KC-46 departed Pease heading for Lajes", "𝕏 @a", "2026-12-19T00:00:00Z")], bridge, { nowMs: NOW, tiers: general });
    expect(r.groups).toHaveLength(0);
    expect(r.older).toBe(1);
  });
});

describe("copies are folded — reposts never corroborate", () => {
  const orig = post("Busy ramp at Lajes: KC-46s on the ramp, 3 more inbound.", "𝕏 @azores_spotter", "2026-12-23T10:30:00Z");
  const reposts = Array.from({ length: 11 }, (_, i) => post("Busy ramp at Lajes: KC-46s on the ramp, 3 more inbound! 🔥", `𝕏 @agg${i}`, `2026-12-23T1${Math.min(9, i)}:45:00Z`));

  it("similar text from eleven aggregators folds under the original", () => {
    expect(similarity(orig.title, reposts[0].title)).toBeGreaterThanOrEqual(0.7);
    const r = readCueDetector([orig, ...reposts, post("KC-46 departed Pease heading to Lajes", "𝕏 @rampwatch_ne", "2026-12-23T04:00:00Z")], bridge, { nowMs: NOW, tiers: general });
    const g = r.groups.find((x) => x.bridge?.chainId === "atlantic")!;
    expect(g.copies).toBe(11);
    expect(g.authors.map((a) => a.author).sort()).toEqual(["@azores_spotter", "@rampwatch_ne"]);
  });

  it("a comment that matched only through its quote of a post in the pool is a copy", () => {
    const quote = post("Wow", "𝕏 @commenter", "2026-12-23T11:00:00Z", orig.title);
    const hits = [orig, quote].map((it) => readCueDetector([it], bridge, { nowMs: NOW }).groups[0]?.hits[0]).filter(Boolean) as CueHit[];
    expect(hits[1].fromQuote).toBe(true);
    const f = foldCopies(hits);
    expect(f.originals).toHaveLength(1);
    expect(f.copies.get(hits[0].id)).toHaveLength(1);
  });

  it("a relay of a post the pool does not hold stays an original", () => {
    const quote = post("Wow", "𝕏 @commenter", "2026-12-23T11:00:00Z", orig.title);
    const h = readCueDetector([quote], bridge, { nowMs: NOW }).groups[0].hits[0];
    expect(foldCopies([h]).originals).toHaveLength(1);
  });
});

describe("bombers — corroboration, aggregators, routine, unplaced", () => {
  const dg1 = post("Four B-1Bs landed at Diego Garcia overnight", "𝕏 @indianocean_av", "2026-12-24T02:28:00Z");
  const dg2 = post("Confirming BONEs on the ground at DG per a source on the island.", "𝕏 @lancer_watch", "2026-12-24T05:31:00Z");

  it("two independent authors at one field → corroborated, one group", () => {
    const r = readCueDetector([dg1, dg2], bomber, { nowMs: NOW, tiers: general });
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0].state).toBe("corroborated");
    expect(r.groups[0].label).toMatch(/B-1B → Diego Garcia/);
    expect(r.groups[0].why).toMatch(/2 authors in 3 h/);
  });

  it("two aggregators alone are not two sources", () => {
    const tiers = { "@indianocean_av": { tier: "aggregator" as const, posts: 40, specific: 1 }, "@lancer_watch": { tier: "aggregator" as const, posts: 50, specific: 2 } };
    const r = readCueDetector([dg1, dg2], bomber, { nowMs: NOW, tiers });
    expect(r.groups[0].state).toBe("lead");
    expect(r.groups[0].why).toMatch(/aggregators/);
  });

  it("an announced rotation is routine and does not set the detector's state", () => {
    const r = readCueDetector([post("B-52H x4 arrived at RAF Fairford for Bomber Task Force 25-1", "𝕏 @a", "2026-12-23T00:00:00Z"), post("B-52s landed at Fairford for the BTF rotation", "𝕏 @b", "2026-12-23T03:00:00Z")], bomber, { nowMs: NOW, tiers: general });
    expect(r.groups[0].state).toBe("routine");
    expect(r.state).toBe("routine");
    expect(precursorBoard([r]).find((x) => x.aor === "EUCOM")!.kinds).toBe(0);
  });

  it("no place named → stays a lead whatever the author count", () => {
    const r = readCueDetector([post("B-2s airborne tonight, heading out", "𝕏 @a", "2026-12-24T01:00:00Z"), post("Multiple B-2s airborne heading out per trackers", "𝕏 @b", "2026-12-24T02:00:00Z")], bomber, { nowMs: NOW, tiers: general });
    expect(r.groups[0].aor).toBe("UNKNOWN");
    expect(r.groups[0].state).toBe("lead");
  });

  it("groupState: no evidence → quiet; nothing → quiet", () => {
    expect(groupState({ originals: [], tiers: {}, placed: true, sensor: null })).toBe("quiet");
  });
});

describe("unobserved pool and the precursor board", () => {
  it("a pool that did not answer reads UNKNOWN, never quiet", () => {
    const r = readCueDetector([], bomber, { nowMs: NOW, observed: false });
    expect(r.state).toBe("unknown");
    expect(precursorBoard([r])[0].cells.bomber).toBe("unknown");
  });

  it("the board counts distinct KINDS lit per command, CENTCOM first", () => {
    const tank = readCueDetector([
      post("4x KC-46 departed Pease heading east for Lajes", "𝕏 @a", "2026-12-23T04:00:00Z"),
      post("KC-46s on the ramp at Lajes", "𝕏 @b", "2026-12-23T10:00:00Z"),
    ], bridge, { nowMs: NOW, tiers: general });
    const bomb = readCueDetector([post("B-1Bs deployed to Al Udeid", "𝕏 @c", "2026-12-24T01:00:00Z")], bomber, { nowMs: NOW, tiers: general });
    const lift = readCueDetector([], buildCueSpec("airlift"), { nowMs: NOW, tiers: general });
    const board = precursorBoard([tank, bomb, lift]);
    expect(board[0].aor).toBe("CENTCOM");
    expect(board[0].kinds).toBe(2);
    expect(board[0].cells.tanker_bridge).toBe("corroborated");
    expect(board[0].cells.bomber).toBe("lead");
    expect(board[0].cells.airlift).toBe("quiet");
    expect(cueLines([tank, bomb])[0]).toMatch(/^\[CORROBORATED\] Tanker bridge/);
  });
});
