import { describe, it, expect } from "vitest";
import { watchRow, splitWatch, spellingHint, hitsTerm, editDistance, whereLine, poolKind, type HitItem } from "@/lib/watchlistToday";
import { breakingWhy } from "@/lib/breakingWhy";

const NOW = Date.parse("2026-12-21T18:00:00Z"); // 3/4 of the UTC day gone
const day = (n: number) => new Date(NOW - n * 86_400_000).toISOString().slice(0, 10);
const iso = (hAgo: number) => new Date(NOW - hAgo * 3_600_000).toISOString();

function series(today: number, prior: number, days = 14): Record<string, number> {
  const s: Record<string, number> = { [day(0)]: today };
  for (let i = 1; i <= days; i++) s[day(i)] = prior;
  return s;
}

const items: HitItem[] = [
  { kind: "news", title: "IRGC seizes tanker near Hormuz", link: "https://a", source: "Reuters", pubDate: iso(2) },
  { kind: "osint", title: "Strait of Hormuz traffic slows", link: "https://b", source: "OSINT feed", pubDate: iso(5) },
  { kind: "x", title: "Hormuz: two tankers diverted", link: "https://c", source: "𝕏 list", pubDate: iso(8) },
  { kind: "news", title: "Old Hormuz story", link: "https://d", source: "AP", pubDate: iso(40) },
  { kind: "news", title: "Taiwan drills", link: "", source: "AP", pubDate: iso(3) },
  { kind: "news", title: "Taiwan strait patrol", link: "", source: "AP", pubDate: iso(4) },
];

describe("watchlist today", () => {
  it("a term above its own normal reads RISING with the factor", () => {
    const r = watchRow("Hormuz", series(11, 4), items, NOW);
    expect(r.tag).toBe("rising");
    expect(r.tagText).toBe("×2.8 RISING");
    expect(r.normal).toBe(4);
    expect(r.hits24).toBe(3); // the 40-h-old story is out of the 24 h
    expect(whereLine(r.where)).toBe("news 1 · OSINT 1 · X 1");
    expect(r.top!.title).toBe("IRGC seizes tanker near Hormuz");
    expect(r.spark).toHaveLength(7);
  });

  it("a term at its normal reads STEADY; partial-day counts are not a fall", () => {
    expect(watchRow("china", series(30, 30), [], NOW).tag).toBe("steady");
    expect(watchRow("china", series(2, 30), [], NOW).tag).toBe("steady");
  });

  it("a term with no history and hits today is NEW; little history is LEARNING", () => {
    expect(watchRow("Venezuela", { [day(0)]: 4 }, [], NOW).tag).toBe("new");
    expect(watchRow("Cuba", { [day(0)]: 0, [day(3)]: 1 }, [], NOW).tag).toBe("learning");
  });

  it("a term that caught nothing in 30 days offers a spelling fix from the same reading", () => {
    const r = watchRow("Tawain", {}, items, NOW, items.map((i) => i.title));
    expect(r.tag).toBe("spelling");
    expect(r.hint).toEqual({ word: "Taiwan", count: 2 });
    const q = watchRow("Atlantis", {}, items, NOW, items.map((i) => i.title));
    expect(q.tagText).toBe("QUIET 30 D");
  });

  it("splits shown from folded, and never shows only a fold", () => {
    const rows = [watchRow("Hormuz", series(11, 4), items, NOW), watchRow("china", series(30, 30), [], NOW), watchRow("Atlantis", {}, [], NOW)];
    const s = splitWatch(rows);
    expect(s.shown.map((r) => r.term)).toEqual(["Hormuz"]);
    expect(s.folded.map((r) => r.term)).toEqual(["china", "Atlantis"]);
    const quiet = splitWatch([watchRow("china", series(30, 30), [], NOW), watchRow("Cuba", series(1, 1), [], NOW), watchRow("x", {}, [], NOW)]);
    expect(quiet.shown).toHaveLength(2);
  });

  it("matches words, not fragments", () => {
    expect(hitsTerm("Iran", "Tirana talks")).toBe(false);
    expect(hitsTerm("Iran", "Iran's navy")).toBe(true);
    expect(hitsTerm("carrier", "two carriers sail")).toBe(true);
    expect(hitsTerm("Strait of Hormuz", "the strait of hormuz closed")).toBe(true);
  });

  it("helpers", () => {
    expect(editDistance("tawain", "taiwan")).toBe(2);
    expect(spellingHint("Iran", ["Iraq Iraq", "in Iraq"])).toEqual({ word: "Iraq", count: 2 });
    expect(spellingHint("air mobility command", ["x"])).toBeNull();
    expect(poolKind("𝕏 Spotters")).toBe("x");
    expect(poolKind("✉ Axios")).toBe("newsletters");
    expect(poolKind("Bellingcat")).toBe("osint");
  });
});

describe("breakingWhy", () => {
  const ctx = { threads: [{ label: "CHINA WATCH", articleIds: ["a1"] }], watch: ["Hormuz"], mine: ["OJAQ", "Aqaba"], curated: true };
  it("your field beats a watch term beats a thread beats the curation", () => {
    expect(breakingWhy({ id: "a1", title: "Aqaba port and Hormuz" }, ctx).label).toBe("your field: Aqaba");
    expect(breakingWhy({ id: "a1", title: "Hormuz tanker" }, ctx).label).toBe("watch: Hormuz");
    expect(breakingWhy({ id: "a1", title: "Beijing drills" }, ctx).label).toBe("thread: CHINA WATCH");
    expect(breakingWhy({ id: "a2", title: "Ransomware at a fashion house", category: "cyber" }, ctx).label).toBe("critical: cyber");
  });
  it("an ICAO must be in capitals; no curation says latest", () => {
    expect(breakingWhy({ id: "z", title: "ojaq is a word here" }, { ...ctx, curated: false, mine: ["OJAQ"] }).kind).toBe("latest");
  });
});
