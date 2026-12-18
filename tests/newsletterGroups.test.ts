import { describe, it, expect } from "vitest";
import {
  namesTerm, matchesThread, topicForBullet, sameStory, groupByTopic, groupByDay,
  issueFullySeen, issueKeys, pruneSeen, bulletKey, issueOfKey, unseenPointCount, shortAge, asReviewView, EVERYTHING_ELSE,
} from "../lib/newsletterGroups";
import type { NewsletterSummary } from "../lib/types";

const NOW = Date.UTC(2026, 11, 18, 14, 0);
const H = 3_600_000;
const nl = (id: string, subject: string, hoursAgo: number, bullets: string[], source = "politico"): NewsletterSummary => ({
  id, subject, date: new Date(NOW - hoursAgo * H).toISOString(), bullets, source, account: "primary", accountEmail: "me@example.com",
});
const WATCH = ["China", "Iran", "Ukraine"];
const THREADS = ["CONGRESS"];

describe("namesTerm", () => {
  it("matches the word and its demonym / plural / possessive forms", () => {
    expect(namesTerm("China-linked firms", "China")).toBe(true);
    expect(namesTerm("China’s partners", "China")).toBe(true);
    expect(namesTerm("Iranian tankers", "Iran")).toBe(true);
    expect(namesTerm("Ukrainians fled", "Ukraine")).toBe(false); // "Ukraine" + "ians" is not how it is spelled
    expect(namesTerm("Ukraine's grid", "Ukraine")).toBe(true);
  });
  it("never matches inside another word, and ignores terms under 3 letters", () => {
    expect(namesTerm("talks in Tirana", "Iran")).toBe(false);
    expect(namesTerm("Chinatown parade", "China")).toBe(false);
    expect(namesTerm("the US said", "US")).toBe(false);
  });
});

describe("topicForBullet", () => {
  it("files under the first watchlist term in the user's order, the rest as also", () => {
    const t = topicForBullet("Senators press on Iran sanctions against China-flagged tankers.", "Lutnick", WATCH, THREADS);
    expect(t).toEqual({ key: "China", kind: "watch", also: ["Iran"], via: "bullet" });
  });
  it("falls to a thread, then to the issue's subject, then to Everything else", () => {
    expect(topicForBullet("Deadline unresolved in Congress.", "x", WATCH, THREADS)).toMatchObject({ key: "CONGRESS", kind: "thread", via: "bullet" });
    expect(topicForBullet("GAO opinion expected.", "Congress fights over rescissions", WATCH, THREADS)).toMatchObject({ key: "CONGRESS", via: "subject" });
    expect(topicForBullet("Vote count short by four.", "Mike Johnson's final floor test", WATCH, THREADS)).toEqual({ key: EVERYTHING_ELSE, kind: "none", also: [], via: null });
  });
  it("a subject match never adds an also", () => {
    expect(topicForBullet("Nothing here.", "China and Iran talk", WATCH, THREADS).also).toEqual([]);
  });
});

describe("matchesThread", () => {
  it("needs every meaningful word of the label, stopwords ignored", () => {
    expect(matchesThread("Iran escalation continues", "IRAN WAR")).toBe(true);
    expect(matchesThread("Red Sea shipping attacks", "RED SEA SHIPPING")).toBe(true);
    expect(matchesThread("Red wine", "RED SEA SHIPPING")).toBe(false);
  });
});

describe("sameStory", () => {
  it("merges two wordings of one story and keeps distinct stories apart", () => {
    expect(sameStory("Putin’s video address on Ukraine dominated the G20 opening and rattled European delegations.",
      "Putin’s video address on Ukraine rattled European delegations at the G20.")).toBe(true);
    expect(sameStory("The chip export rule for China slips to January.", "China expands its signals-intelligence presence on the island.")).toBe(false);
  });
  it("never merges on too few words", () => {
    expect(sameStory("China wins.", "China wins again.")).toBe(false);
  });
});

describe("groupByTopic", () => {
  const issues = [
    nl("a", "GOP break fuels Dem oversight", 5, ["Democrats plan hearings on tariff exemptions granted to China-linked firms.", "Friday's appropriations deadline is still unresolved in Congress."]),
    nl("c", "Lutnick into the lion's den", 27, ["Senators press on Iran sanctions enforcement against China-flagged tankers.", "The chip export rule for China slips to January.", "Commerce defends its budget."]),
    nl("g", "G20 winners", 75, ["Putin’s video address on Ukraine dominated the G20 opening and rattled European delegations."]),
    nl("i", "Putin video address rattles G20", 98, ["Putin’s video address on Ukraine rattled European delegations at the G20.", "EU ministers object to the draft."]),
    nl("z", "Empty issue", 3, []),
  ];
  const groups = groupByTopic(issues, { watchlist: WATCH, threads: THREADS });

  it("orders watchlist terms, then threads, then Everything else", () => {
    expect(groups.map((g) => g.key)).toEqual(["China", "Ukraine", "CONGRESS", EVERYTHING_ELSE]);
  });
  it("splits one issue across topics, bullet by bullet", () => {
    const china = groups.find((g) => g.key === "China")!;
    expect(china.points.map((p) => p.keys[0])).toEqual(["a#0", "c#0", "c#1"]);
    expect(china.points[1].also).toEqual(["Iran"]);
    expect(groups.find((g) => g.key === EVERYTHING_ELSE)!.points.map((p) => p.keys[0])).toEqual(["z#s", "c#2", "i#1"]);
  });
  it("merges the same story from two issues into one point, newest source first", () => {
    const ukr = groups.find((g) => g.key === "Ukraine")!;
    expect(ukr.points).toHaveLength(1);
    expect(ukr.points[0].from.map((f) => f.id)).toEqual(["g", "i"]);
    expect(ukr.points[0].keys).toEqual(["g#0", "i#0"]);
    expect(ukr.issueIds).toEqual(["g", "i"]);
  });
  it("never merges two bullets of the same issue", () => {
    const g = groupByTopic([nl("q", "s", 1, ["China expands its port presence at Djibouti, officials said.", "China expands its port presence at Djibouti, officials confirm."])], { watchlist: WATCH, threads: [] });
    expect(g[0].points).toHaveLength(2);
  });
  it("leaves seen points out and drops a group with none left", () => {
    const seen = new Set(["g#0", "i#0"]);
    expect(groupByTopic(issues, { watchlist: WATCH, threads: THREADS, seen }).map((g) => g.key)).not.toContain("Ukraine");
  });
  it("a bullet-less issue is one point under its subject's topic", () => {
    const g = groupByTopic([nl("e", "China watcher", 2, [])], { watchlist: WATCH, threads: [] });
    expect(g[0]).toMatchObject({ key: "China" });
    expect(g[0].points[0]).toMatchObject({ text: "China watcher", keys: ["e#s"], via: "bullet" });
  });
});

describe("seen state", () => {
  const n = nl("x", "s", 1, ["one", "two"]);
  it("an issue leaves only when every bullet is seen", () => {
    expect(issueFullySeen(n, new Set(["x#0"]))).toBe(false);
    expect(issueFullySeen(n, new Set(["x#0", "x#1"]))).toBe(true);
    expect(issueKeys(nl("y", "s", 1, []))).toEqual(["y#s"]);
  });
  it("keys round-trip and prune to live issues", () => {
    expect(issueOfKey(bulletKey("abc#def", 3))).toBe("abc#def");
    expect(pruneSeen(["x#0", "gone#1", "x#0"], [n])).toEqual(["x#0"]);
    expect(unseenPointCount([n], new Set(["x#1"]))).toBe(1);
  });
});

describe("groupByDay", () => {
  it("buckets by the zone's calendar day, newest first, undated last", () => {
    const issues = [nl("a", "a", 2, ["x"]), nl("b", "b", 20, ["x"]), nl("c", "c", 50, ["x"]), { ...nl("d", "d", 0, ["x"]), date: "not a date" }];
    const days = groupByDay(issues, "UTC", NOW);
    expect(days.map((d) => d.label)).toEqual(["Today · Fri 18 Dec", "Yesterday · Thu 17 Dec", "Wed 16 Dec", "Undated"]);
  });
  it("the zone decides the day", () => {
    const late = nl("a", "a", 13, ["x"]); // 01:00Z on the 18th
    expect(groupByDay([late], "UTC", NOW)[0].ymd).toBe("2026-12-18");
    expect(groupByDay([late], "America/New_York", NOW)[0].ymd).toBe("2026-12-17");
  });
});

describe("small helpers", () => {
  it("shortAge and the view guard", () => {
    expect(shortAge(new Date(NOW - 5 * H).toISOString(), NOW)).toBe("5 h");
    expect(shortAge(new Date(NOW - 50 * H).toISOString(), NOW)).toBe("2 d");
    expect(shortAge("junk", NOW)).toBe("");
    expect(asReviewView("day")).toBe("day");
    expect(asReviewView("nonsense")).toBe("topic");
  });
});
