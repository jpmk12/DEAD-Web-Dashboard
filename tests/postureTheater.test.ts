import { describe, it, expect } from "vitest";
import { postureRows, theaterCells, filterRows, corLabel, setAsideLine, mergeSetAside, moveDir } from "@/lib/postureTheater";
import { setAsideItems, type PostureMove } from "@/lib/postureMoves";
import type { ChatterCluster } from "@/lib/mobilityChatter";

const NOW = Date.parse("2026-12-21T15:00:00Z");
const iso = (hAgo: number) => new Date(NOW - hAgo * 3_600_000).toISOString();

function mv(p: Partial<PostureMove>): PostureMove {
  return { id: p.id ?? "m", kind: "deploy", actor: "United States", side: "us", aor: "NORTHCOM", headline: "h", link: "", source: "Task & Purpose", pubDate: iso(96), sources: 1, corroborated: false, phrase: "", falsifier: "f", ...p };
}

const chatter: ChatterCluster = {
  id: "c1", aor: "INDOPACOM", side: "us", actor: "United States", direction: "away", reports: 1, sources: 1, corroborated: false,
  tankers: 3, airlifters: 0, count: 3, airframes: ["KC-46"], places: ["Yokota"], icaos: ["RJTY"], mine: false,
  lead: { id: "p", icao: null, mine: false, airframes: ["KC-46"], classes: [], count: 3, side: "us", actor: "United States", place: null, origin: "Yokota", aor: "INDOPACOM", direction: "away", phrase: "departed", text: "3x KC-46s departed Yokota", link: "https://x.com/a/status/1", source: "@ArmchairAdml", pubDate: iso(48) },
  pubDate: iso(48),
};

describe("postureTheater", () => {
  const moves = [
    mv({ id: "w", kind: "workup", aor: "UNKNOWN", headline: "Kearsarge ARG complete integration training", sources: 2, corroborated: true, pubDate: iso(48) }),
    mv({ id: "r", kind: "withdraw", aor: "INDOPACOM", headline: "USS George Washington back in Japan", pubDate: iso(168) }),
    mv({ id: "d", kind: "deploy", aor: "NORTHCOM", headline: "Troops sent to the southern border" }),
    mv({ id: "l", kind: "lift", aor: "INDOPACOM", headline: "lift reported" }),
  ];
  const rows = postureRows(moves, [chatter], NOW);

  it("drops the moves' own lift rows for the chatter clusters", () => {
    expect(rows.filter((r) => r.kind === "lift")).toHaveLength(1);
    expect(rows.find((r) => r.kind === "lift")!.title).toBe("3× KC-46 returning from Yokota");
  });

  it("puts corroborated first, then newest", () => {
    expect(rows[0].id).toBe("w");
    expect(rows.map((r) => r.id)).toEqual(["w", "lift-c1", "d", "r"]);
  });

  it("says corroboration in words and notes what a workup means", () => {
    expect(corLabel(rows[0])).toBe("2 SOURCES");
    expect(corLabel(rows[2])).toBe("LEAD · 1");
    expect(rows[0].sub).toContain("deployment usually follows");
    expect(rows[0].tag).toBe("⟲ WORKUP");
  });

  it("builds the theater strip: in / out per command, quiet watched commands, unplaced", () => {
    const cells = theaterCells(rows, ["CENTCOM", "EUCOM"]);
    expect(cells.map((c) => c.label)).toEqual(["ALL", "CENTCOM", "EUCOM", "INDOPACOM", "NORTHCOM", "UNPLACED"]);
    expect(cells[0].line).toBe("4 moves");
    expect(cells.find((c) => c.label === "CENTCOM")!.line).toBe("quiet");
    expect(cells.find((c) => c.label === "INDOPACOM")!.line).toBe("⬅ 2");
    expect(cells.find((c) => c.label === "NORTHCOM")!.line).toBe("➜ 1");
    expect(cells.find((c) => c.label === "UNPLACED")!.line).toBe("1 workup");
  });

  it("filters rows by a cell", () => {
    expect(filterRows(rows, "INDOPACOM").map((r) => r.id)).toEqual(["lift-c1", "r"]);
    expect(filterRows(rows, "all")).toHaveLength(4);
  });

  it("directions", () => {
    expect(moveDir("withdraw")).toBe("out");
    expect(moveDir("exercise")).toBe("precursor");
    expect(moveDir("surge")).toBe("in");
  });
});

describe("set aside", () => {
  const items = [
    { id: "1", title: "Ike Strike Group Receives Presidential Unit Citation for Middle East Deployment", link: "", source: "USNI", pubDate: iso(24), summary: "" },
    { id: "2", title: "Opinion: Stretched Thin — the Navy surges carriers again", link: "", source: "Breaking Defense", pubDate: iso(30), summary: "" },
    { id: "3", title: "Navy deploys destroyer to the Red Sea", link: "", source: "USNI", pubDate: iso(10), summary: "" },
    { id: "4", title: "Opinion: the budget is too small", link: "", source: "Breaking Defense", pubDate: iso(10), summary: "" },
  ];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out = setAsideItems(items as any, NOW);

  it("names only items that looked like a move", () => {
    expect(out.map((x) => x.reason)).toEqual(["award", "opinion"]);
  });

  it("writes the footer line", () => {
    expect(setAsideLine(out)).toBe("Not counted: 2 headlines that only looked like moves (an award citation, an opinion piece).");
    expect(setAsideLine([])).toBeNull();
    expect(mergeSetAside(out, out)).toHaveLength(2);
  });
});
