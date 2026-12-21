import { describe, it, expect } from "vitest";
import { detectPostureMoves, mergePostureMoves, newsletterBulletsAsItems, eventNameSpans, setAsideReason, MOVE_LABEL } from "../lib/postureMoves";
import type { NewsItem } from "../lib/types";

const NOW = Date.parse("2026-10-05T12:00:00Z");
const item = (title: string, o: Partial<NewsItem> = {}): NewsItem =>
  ({ id: o.id ?? title, title, source: o.source ?? "Defense News", category: "defense", pubDate: o.pubDate ?? "2026-10-05T08:00:00Z", summary: o.summary ?? "", link: o.link ?? "https://example.org/x" });

describe("detectPostureMoves — phrases with a force-noun gate", () => {
  it("reads a U.S. carrier deployment to the Gulf as a CENTCOM deployment by the U.S.", () => {
    const [m] = detectPostureMoves([item("Pentagon orders carrier strike group to the Middle East amid Iran tensions")], NOW);
    expect(m).toBeDefined();
    expect(m.kind).toBe("deploy");
    expect(m.actor).toBe("United States");
    expect(m.side).toBe("us");
    expect(m.aor).toBe("CENTCOM");
    expect(m.corroborated).toBe(false);
    expect(m.falsifier.length).toBeGreaterThan(10);
  });

  it("ignores a 'deploys' with no force noun (a software release is not a posture move)", () => {
    expect(detectPostureMoves([item("Startup deploys new AI model to customers")], NOW)).toEqual([]);
  });

  it("attributes by proximity: the force nearest before the phrase is the mover", () => {
    const [m] = detectPostureMoves([item("Iran on high alert as US deploys B-52 bombers to the region")], NOW);
    // "high alert" (mobilize) comes first in KIND_ORDER and sits after "Iran".
    expect(m.kind).toBe("mobilize");
    expect(m.actor).toBe("Iran");
    expect(m.side).toBe("adversary");
  });

  it("does not let the mover's own country place the move", () => {
    const [m] = detectPostureMoves([item("Russia deploys bombers to Venezuela for joint patrols")], NOW);
    expect(m.actor).toBe("Russia");
    expect(m.aor).toBe("SOUTHCOM");
  });

  it("corroborates when two distinct sources report the same (kind, actor, AOR)", () => {
    const moves = detectPostureMoves([
      item("China sends warships near Taiwan in large-scale drills", { source: "Reuters", id: "a" }),
      item("PLA deploys destroyers around Taiwan", { source: "USNI News", id: "b", pubDate: "2026-10-05T09:00:00Z" }),
      item("China sends warships toward Taiwan", { source: "Reuters", id: "c" }),
    ], NOW);
    const deploy = moves.find((m) => m.kind === "deploy" && m.actor === "China");
    expect(deploy?.sources).toBe(2);
    expect(deploy?.corroborated).toBe(true);
    expect(deploy?.aor).toBe("INDOPACOM");
    expect(moves[0]).toBe(deploy);
  });

  it("drops reporting older than 14 days — a move is news, not posture", () => {
    expect(detectPostureMoves([item("US sends troops to the border", { pubDate: "2026-09-10T00:00:00Z" })], NOW)).toEqual([]);
  });

  it("reads a withdrawal as a withdrawal, and an exercise as an exercise", () => {
    const [w] = detectPostureMoves([item("US to withdraw troops from Syria base, officials say")], NOW);
    expect(w.kind).toBe("withdraw");
    const [e] = detectPostureMoves([item("Japan and US launch joint military exercise in Okinawa")], NOW);
    expect(e.kind).toBe("exercise");
    expect(e.aor).toBe("INDOPACOM");
  });

  it("keeps an unattributed move, saying so", () => {
    const [m] = detectPostureMoves([item("Reservists called up as region braces for conflict")], NOW);
    expect(m.kind).toBe("mobilize");
    expect(m.actor).toBe("unattributed");
  });
});

describe("mergePostureMoves / newsletterBulletsAsItems", () => {
  it("merges the server sweep with the client's reading, summing distinct sources", () => {
    const a = detectPostureMoves([item("US deploys additional fighters to the Middle East", { source: "Breaking Defense" })], NOW);
    const b = detectPostureMoves([item("Pentagon sends more fighter jets to the Gulf", { source: "Reuters" })], NOW);
    const merged = mergePostureMoves(a, b);
    expect(merged).toHaveLength(1);
    expect(merged[0].sources).toBe(2);
    expect(merged[0].corroborated).toBe(true);
  });

  it("turns newsletter bullets into readable items dated by the newsletter", () => {
    const items = newsletterBulletsAsItems([{ id: "n1", subject: "Morning D", date: "2026-10-05T06:00:00Z", bullets: ["The Navy is sending a second carrier to the Red Sea as Houthi attacks resume.", "short"], source: "politico", account: "primary", accountEmail: "" }]);
    expect(items).toHaveLength(1);
    const [m] = detectPostureMoves(items, NOW);
    expect(m.kind).toBe("deploy");
    expect(m.aor).toBe("CENTCOM");
    expect(m.source).toMatch(/newsletter/);
  });
});

describe("posture moves read from the 2026-10-28 production sweep", () => {
  it("places a U.S. deployment INTO Israel in CENTCOM — the destination is an actor too, and 'Jerusalem' is not 'USA'", () => {
    const [m] = detectPostureMoves([item("US deploys Patriot system in Israel amid preparations for Iran strikes | The Jerusalem Post https://www.jpost.com/israel-news/defense-news/article-913105")], NOW);
    expect(m.kind).toBe("deploy");
    expect(m.actor).toBe("United States");
    expect(m.aor).toBe("CENTCOM");
  });
  it("still places by the destination when the mover is named: Russia → Venezuela is SOUTHCOM", () => {
    const [m] = detectPostureMoves([item("Russia deploys bombers to Venezuela for joint patrols")], NOW);
    expect(m.actor).toBe("Russia");
    expect(m.aor).toBe("SOUTHCOM");
  });
  it("files a ship coming home as a return (withdraw), not a deployment", () => {
    const [m] = detectPostureMoves([item("USS McFaul Returns to Norfolk After 332 Day Deployment", { summary: "The destroyer deployed to the Middle East and the Red Sea." })], NOW);
    expect(m.kind).toBe("withdraw");
    expect(m.phrase.toLowerCase()).toContain("deployment");
    const [h] = detectPostureMoves([item("Carrier strike group returns home to San Diego after historic deployment")], NOW);
    expect(h.kind).toBe("withdraw");
  });
  it("a deployment that merely mentions an earlier one is still a deployment", () => {
    const [m] = detectPostureMoves([item("Pentagon deploys additional fighters to the Gulf weeks after the last deployment ended")], NOW);
    expect(m.kind).toBe("deploy");
  });
});

describe("an actor named only inside an event title is not the mover", () => {
  it("France in the Africa-France Summit is not credited with a deployment beside it", () => {
    const [m] = detectPostureMoves([item("At the Africa-France Summit in Nairobi, Kenya deploys troops to Somalia")], NOW);
    expect(m.kind).toBe("deploy");
    expect(m.actor).not.toBe("France");
    // Neither the summit's "Africa" nor France places it: Somalia does.
    expect(m.aor).toBe("AFRICOM");
  });
  it("with no other actor the move stays unattributed rather than crediting the event's country", () => {
    const [m] = detectPostureMoves([item("Ahead of the US-China Trade Talks, additional warships sent to the western Pacific")], NOW);
    expect(m.actor).toBe("unattributed");
    expect(m.aor).toBe("INDOPACOM");
  });
  it("a Title-Case headline masks the summit, never the mover", () => {
    const [m] = detectPostureMoves([item("US Deploys Troops To Poland Ahead Of NATO Summit")], NOW);
    expect(m.actor).toBe("United States");
    expect(m.aor).toBe("EUCOM");
    expect(eventNameSpans("US Deploys Troops To Poland Ahead Of NATO Summit").map(([s, e]) => "US Deploys Troops To Poland Ahead Of NATO Summit".slice(s, e)))
      .toEqual(["Ahead Of NATO Summit"]);
  });
  it("finds hyphen-joined event names and leaves plain prose alone", () => {
    const t = "Leaders met at the Africa-France Summit; Japan sends destroyers.";
    expect(eventNameSpans(t).map(([s, e]) => t.slice(s, e))).toEqual(["Africa-France Summit"]);
    expect(eventNameSpans("Russia deploys bombers to Venezuela")).toEqual([]);
  });
});

describe("headlines that only looked like moves (review 2026-12-19, verbatim)", () => {
  it("an award citation is set aside", () => {
    const it0 = item("Oiler USNS Henry J. Kaiser Receives Presidential Unit Citation for Middle East Deployment", { source: "USNI News" });
    expect(setAsideReason(it0)).toBe("award");
    expect(detectPostureMoves([it0], NOW)).toEqual([]);
  });
  it("a weekly fleet tracker is set aside", () => {
    const it0 = item("USNI News Fleet and Marine Tracker: Dec. 14, 2026", { source: "USNI News", summary: "Carrier strike group deployed in the Middle East." });
    expect(setAsideReason(it0)).toBe("tracker");
    expect(detectPostureMoves([it0], NOW)).toEqual([]);
  });
  it("commentary from an opinion outlet is not a surge", () => {
    const it0 = item("Stretched Thin: Iran, Readiness, and the First Island Chain", { source: "War on the Rocks", link: "https://warontherocks.com/2026/12/stretched-thin/", summary: "The United States must surge additional forces to the Pacific." });
    expect(setAsideReason(it0)).toBe("opinion");
    expect(detectPostureMoves([it0], NOW)).toEqual([]);
    expect(setAsideReason(item("Opinion: Why the Navy needs more destroyers"))).toBe("opinion");
  });
  it("a ship back from a patrol is a return, moved by the U.S.", () => {
    const [m] = detectPostureMoves([item("USS George Washington Returns to Japan After Nearly 7-month Patrol", { source: "USNI News" })], NOW);
    expect(m.kind).toBe("withdraw");
    expect(m.actor).toBe("United States");
  });
  it("integration training is a pre-deployment workup, not a deployment", () => {
    const [m] = detectPostureMoves([item("Kearsarge Amphibious Ready Group, 26th MEU Complete 10-day Integration Training", { source: "USNI News" })], NOW);
    expect(m.kind).toBe("workup");
    expect(MOVE_LABEL[m.kind]).toBe("pre-deployment workup");
  });
  it("a workup headline WITH a deploy verb is a deployment", () => {
    const [m] = detectPostureMoves([item("Ford Carrier Strike Group deploys after completing COMPTUEX", { source: "USNI News" })], NOW);
    expect(m.kind).toBe("deploy");
  });
  it("real moves still read", () => {
    const [m] = detectPostureMoves([item("The Pentagon sent thousands of troops to the southern border", { source: "Task & Purpose" })], NOW);
    expect(m.kind).toBe("deploy");
  });
});
