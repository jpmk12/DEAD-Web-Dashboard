import { describe, it, expect } from "vitest";
import { buildCueSpec, authorTiers } from "../lib/cueGrammar";
import { readCueDetector } from "../lib/cueLadder";
import { sourceRows, blindSpots, suggestHandles, scoreCues, levelUpDays, CUE_MIN_SCORED } from "../lib/cueSources";
import type { NewsItem } from "../lib/types";

const NOW = Date.parse("2026-12-24T06:12:00Z");
let n = 0;
const post = (text: string, source: string, pubDate: string): NewsItem =>
  ({ id: `q${++n}`, title: text, source, category: "social", pubDate, summary: "", link: `https://x.com/s/${n}` });
const items = [
  post("Four B-1Bs landed at Diego Garcia overnight", "𝕏 @indianocean_av", "2026-12-24T02:28:00Z"),
  post("Confirming BONEs on the ground at DG per a source on the island.", "𝕏 @lancer_watch", "2026-12-24T05:31:00Z"),
  post("B-52H x2 landed at Fairford", "𝕏 @lancer_watch", "2026-12-20T05:31:00Z"),
];
const reads = [readCueDetector(items, buildCueSpec("bomber"), { nowMs: NOW, tiers: {} }), readCueDetector(items, buildCueSpec("isr"), { nowMs: NOW, tiers: {} })];

describe("who feeds the cues", () => {
  it("rows carry the first author on a cue, the detectors and commands they fed", () => {
    const rows = sourceRows(authorTiers(items), reads);
    const first = rows.find((r) => r.author === "@indianocean_av")!;
    expect(first.firstOn).toBe(1);
    expect(first.feeds).toContain("bomber");
    expect(first.covers).toContain("INDOPACOM");
    const lw = rows.find((r) => r.author === "@lancer_watch")!;
    expect(lw.covers).toEqual(expect.arrayContaining(["INDOPACOM", "EUCOM"]));
    expect(rows[0].author).toBe("@indianocean_av");
  });
  it("an override is carried and marked", () => {
    const rows = sourceRows({ "@x": { tier: "aggregator", posts: 3, specific: 3, overridden: true } }, []);
    expect(rows[0]).toMatchObject({ tier: "aggregator", overridden: true, specificShare: 1 });
  });
});

describe("blind spots", () => {
  it("a command no source fed is blind, wholly blind when every detector is", () => {
    const b = blindSpots(reads, true);
    const centcom = b.find((x) => x.aor === "CENTCOM")!;
    expect(centcom.sentence).toMatch(/every detector there reads blind, not quiet/);
    const indo = b.find((x) => x.aor === "INDOPACOM")!;
    expect(indo.templates).toEqual(["isr"]);
  });
  it("a pool that did not answer says nothing here (it is UNKNOWN everywhere)", () => {
    expect(blindSpots(reads, false)).toEqual([]);
  });
});

describe("suggested handles", () => {
  it("handles quoted or credited twice, not already in the pool, ranked by distinct authors", () => {
    const s = suggestHandles([
      { handle: "a", text: "big if true", quoted: { handle: "pacific_ramp", text: "3x KC-46 landed at Kadena" } },
      { handle: "b", text: "h/t @pacific_ramp", quoted: null },
      { handle: "c", text: "via @a", quoted: null },
      { handle: "c", text: "per @a again", quoted: null },
      { handle: "d", text: "lol", quoted: { handle: "once_only", text: "x" } },
    ], new Set(["@a", "@b", "@c", "@d"]));
    expect(s.map((x) => x.handle)).toEqual(["@pacific_ramp"]);
    expect(s[0]).toMatchObject({ quoted: 1, credited: 1, byAuthors: 2, specificShare: 1 });
  });
});

describe("scoring", () => {
  const day = (i: number) => new Date(Date.parse("2026-11-01") + i * 86_400_000).toISOString().slice(0, 10);
  it("a tally of leads that climbed below the floor, a rate above it", () => {
    const pts = [2, 3, 0, 2, 0, 2, 4, 0].map((v, i) => ({ day: day(i), value: v }));
    const s = scoreCues(["bomber"], { "cue:bomber:centcom": pts }, {})[0];
    expect(s.episodes).toBe(3);
    expect(s.climbed).toBe(2);
    expect(s.climb.rate).toBeNull();
    expect(s.sentence).toMatch(/2 of 3 so far/);
    expect(CUE_MIN_SCORED).toBe(5);
  });
  it("lead time against board level-ups in the same command", () => {
    const pts = [0, 3, 0, 0, 3, 0, 0, 3, 0, 0].map((v, i) => ({ day: day(i), value: v }));
    const ev = levelUpDays({ p: [{ day: day(0), level: "calm" }, { day: day(3), level: "watch" }, { day: day(4), level: "calm" }, { day: day(6), level: "watch" }, { day: day(7), level: "calm" }, { day: day(9), level: "warning" }] }, { p: "CENTCOM" });
    expect(ev.CENTCOM).toEqual([day(3), day(6), day(9)]);
    const s = scoreCues(["bomber"], { "cue:bomber:centcom": pts }, ev)[0];
    expect(s.preceded).toMatchObject({ hits: 3, events: 3 });
  });
  it("nothing on record says so", () => {
    expect(scoreCues(["isr"], {}, {})[0].sentence).toMatch(/nothing on record yet/);
  });
});
