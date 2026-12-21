import { describe, it, expect } from "vitest";
import { normalizeAreas, sinceBrief, focusIsTask, focusTaskTitle, olderLabel } from "../lib/briefExtras";

describe("normalizeAreas — one tag per key development", () => {
  it("keeps known tags, maps aliases, nulls inventions, pads to the count", () => {
    expect(normalizeAreas(["iw", "I&W", "sanctions", "banana"], 5)).toEqual(["iw", "iw", "economy", null, null]);
  });
  it("an older brief with no field has no tags", () => {
    expect(normalizeAreas(undefined, 3)).toEqual([null, null, null]);
  });
});

describe("sinceBrief — alerts first seen after the brief", () => {
  const brief = Date.parse("2026-12-19T05:31:00Z");
  const alerts = [
    { id: "a", severity: "amber" as const, title: "Belarus ordered departure", firstSeenMs: Date.parse("2026-12-19T08:02:00Z") },
    { id: "b", severity: "red" as const, title: "ETAR weather RED", firstSeenMs: Date.parse("2026-12-19T07:10:00Z") },
    { id: "c", severity: "red" as const, title: "Yemen RED", firstSeenMs: Date.parse("2026-12-18T09:00:00Z") },
    { id: "d", severity: "red" as const, title: "no time", firstSeenMs: undefined },
    { id: "e", severity: "red" as const, title: "seeded", firstSeenMs: 0 },
  ];
  it("lists only the ones after, red first", () => {
    expect(sinceBrief(alerts, brief).map((a) => a.id)).toEqual(["b", "a"]);
  });
  it("no brief time → nothing", () => {
    expect(sinceBrief(alerts, undefined)).toEqual([]);
  });
});

describe("focus → task", () => {
  it("matches the same words, ignoring case and punctuation", () => {
    expect(focusIsTask("Clear the two Google security alerts.", ["clear the two google security alerts"])).toBe(true);
    expect(focusIsTask("Confirm CENTCOM lift posture", ["Something else"])).toBe(false);
  });
  it("a long focus is cut on a word, and still matches its own task", () => {
    const long = "Recheck the OJAQ crew-rest plan against the IFR window forecast for tonight and tomorrow morning, and confirm the de-ice plan at ETAR with the ops desk";
    const t = focusTaskTitle(long);
    expect(t.length).toBeLessThanOrEqual(121);
    expect(t.endsWith("…")).toBe(true);
    expect(focusIsTask(long, [t])).toBe(true);
  });
});

describe("olderLabel", () => {
  it("YESTERDAY / EARLIER / OLDER in the zone", () => {
    const now = Date.parse("2026-12-19T12:00:00Z");
    expect(olderLabel(Date.parse("2026-12-18T05:30:00Z"), now, "Europe/Berlin")).toBe("YESTERDAY");
    expect(olderLabel(Date.parse("2026-12-19T05:30:00Z"), now, "Europe/Berlin")).toBe("EARLIER");
    expect(olderLabel(Date.parse("2026-12-15T05:30:00Z"), now, "Europe/Berlin")).toBe("OLDER");
  });
});
