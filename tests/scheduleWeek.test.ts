import { describe, it, expect } from "vitest";
import { eventsOn, nextEventFrom, weekItems, weekStrip, daysBetween, inDaysLabel, dayLabel, eventCoversLocalDate } from "../lib/scheduleWeek";

const Z = "Europe/Berlin";
const ev = (title: string, start: string, end: string, isAllDay = false) => ({ id: title, title, start, end, isAllDay });

describe("schedule column", () => {
  const events = [
    ev("Staff sync", "2026-12-22T08:00:00Z", "2026-12-22T09:00:00Z"),
    ev("Leave", "2026-12-24", "2026-12-26", true),
  ];
  it("an empty Sat and Sun, next is Tue 09:00 local in 3 days", () => {
    expect(eventsOn(events, "2026-12-19", Z)).toEqual([]);
    const n = nextEventFrom(events, "2026-12-21", Z)!;
    expect(n.event.title).toBe("Staff sync");
    expect(n.day).toBe("2026-12-22");
    expect(inDaysLabel(daysBetween("2026-12-19", n.day))).toBe("in 3 days");
    expect(dayLabel("2026-12-22")).toBe("Tue 22 Dec");
  });
  it("an all-day event covers its dates only (end exclusive)", () => {
    const e = events[1];
    expect(eventCoversLocalDate(e, "2026-12-25", 0, 0)).toBe(true);
    expect(eventCoversLocalDate(e, "2026-12-26", 0, 0)).toBe(false);
  });
  it("this week: holidays inside the 7 days, the TDY end only inside the week", () => {
    const h = [{ label: "Christmas Day", date: "2026-12-25" }, { label: "St. Stephen's Day", date: "2026-12-26" }, { label: "New Year's Day", date: "2027-01-01" }];
    const w = weekItems("2026-12-19", h, "Germany", "2027-04-27");
    expect(w.map((x) => x.day)).toEqual(["2026-12-25"]);
    const w2 = weekItems("2026-12-20", h, "Germany", "2026-12-23");
    expect(w2.map((x) => x.kind)).toEqual(["tdyEnd", "holiday", "holiday"]);
  });
  it("7-day strip: counts, holiday, today", () => {
    const s = weekStrip(events, "2026-12-19", Z, [{ label: "Christmas Day", date: "2026-12-25" }], null);
    expect(s).toHaveLength(7);
    expect(s[0]).toMatchObject({ weekday: "Sat", date: 19, events: 0, today: true });
    expect(s[3].events).toBe(1);
    expect(s[6]).toMatchObject({ date: 25, events: 1, holiday: "Christmas Day" });
  });
});
