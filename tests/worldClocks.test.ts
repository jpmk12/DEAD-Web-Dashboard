import { describe, it, expect } from "vitest";
import { renderClock, renderClocks, DEFAULT_CLOCKS, utcOffsetMinutes, formatUtcOffset, phaseForHour, clocksWithContext, clockTagText, sameClock, shortClockLabel } from "../lib/worldClocks";

// 2026-09-28 02:30Z — Monday in Zulu; still Sunday evening in New Jersey (EDT, UTC−4).
const NOW = Date.UTC(2026, 8, 28, 2, 30);

describe("renderClock — one instant, many zones", () => {
  it("renders the local time, weekday and offset for each zone", () => {
    const nj = renderClock(NOW, { label: "New Jersey", tz: "America/New_York" }, "UTC");
    expect(nj.time).toBe("22:30");
    expect(nj.weekday).toBe("Sun");
    expect(nj.utcOffset).toBe("UTC−4");
    expect(nj.isNight).toBe(true);

    const teh = renderClock(NOW, { label: "Tehran", tz: "Asia/Tehran" }, "UTC");
    expect(teh.time).toBe("06:00");
    expect(teh.utcOffset).toBe("UTC+3:30");
    expect(teh.isNight).toBe(false);
    expect(teh.phase).toBe("dawn");
    expect(nj.phase).toBe("night");

    const z = renderClock(NOW, { label: "Zulu", tz: "UTC" }, "UTC");
    expect(z.time).toBe("02:30");
    expect(z.utcOffset).toBe("UTC");
  });

  it("reports the calendar-day offset relative to the device zone", () => {
    // Device in New Jersey (Sunday): Beijing is already Monday.
    const bj = renderClock(NOW, { label: "Beijing", tz: "Asia/Shanghai" }, "America/New_York");
    expect(bj.weekday).toBe("Mon");
    expect(bj.dayOffset).toBe(1);
    // Device in Beijing (Monday): New Jersey is still Sunday.
    const nj = renderClock(NOW, { label: "New Jersey", tz: "America/New_York" }, "Asia/Shanghai");
    expect(nj.dayOffset).toBe(-1);
    expect(renderClock(NOW, { label: "Zulu", tz: "UTC" }, "UTC").dayOffset).toBe(0);
  });

  it("marks an unknown zone invalid rather than throwing or guessing", () => {
    const bad = renderClock(NOW, { label: "Nowhere", tz: "Mars/Olympus" }, "UTC");
    expect(bad.valid).toBe(false);
    expect(bad.time).toBe("--:--");
  });

  it("renders Zulu first, then the rest west→east by current UTC offset", () => {
    const rows = renderClocks(NOW, DEFAULT_CLOCKS, "UTC");
    expect(rows.map((r) => r.label)).toEqual(["Zulu", "New Jersey", "Moscow", "Amman", "Tehran", "Beijing"]);
    expect(rows.every((r) => r.valid)).toBe(true);
  });

  it("Zulu stays far left even when a zone lies west of it, under any UTC spelling", () => {
    const rows = renderClocks(NOW, [
      { label: "Honolulu", tz: "Pacific/Honolulu" },
      { label: "Zulu", tz: "Etc/UTC" },
      { label: "New Jersey", tz: "America/New_York" },
    ], "UTC");
    expect(rows.map((r) => r.label)).toEqual(["Zulu", "Honolulu", "New Jersey"]);
  });

  it("sorts by offset regardless of declared order, ties by declared order, invalid last", () => {
    const rows = renderClocks(NOW, [
      { label: "Beijing", tz: "Asia/Shanghai" },
      { label: "Nowhere", tz: "Mars/Olympus" },
      { label: "Moscow", tz: "Europe/Moscow" },
      { label: "Amman", tz: "Asia/Amman" },
      { label: "Zulu", tz: "UTC" },
    ], "UTC");
    expect(rows.map((r) => r.label)).toEqual(["Zulu", "Moscow", "Amman", "Beijing", "Nowhere"]);
  });
});

describe("phaseForHour", () => {
  it("bands the local hour into night / dawn / day / dusk", () => {
    expect([0, 4, 20, 23].map(phaseForHour)).toEqual(["night", "night", "night", "night"]);
    expect([5, 6].map(phaseForHour)).toEqual(["dawn", "dawn"]);
    expect([7, 12, 17].map(phaseForHour)).toEqual(["day", "day", "day"]);
    expect([18, 19].map(phaseForHour)).toEqual(["dusk", "dusk"]);
  });
});

describe("utcOffset helpers", () => {
  it("computes half-hour offsets and formats them", () => {
    expect(utcOffsetMinutes(new Date(NOW), "Asia/Tehran")).toBe(210);
    expect(utcOffsetMinutes(new Date(NOW), "Europe/Moscow")).toBe(180);
    expect(formatUtcOffset(-240)).toBe("UTC−4");
    expect(formatUtcOffset(345)).toBe("UTC+5:45");
    expect(formatUtcOffset(0)).toBe("UTC");
  });
});

describe("clocksWithContext — YOU, HOME and the TDY tile (Glance phase 3)", () => {
  // Sat 19 Dec 2026 11:56Z — the review capture.
  const T = Date.UTC(2026, 11, 19, 11, 56);
  const defs = DEFAULT_CLOCKS;

  it("adds a tile for a TDY zone none of the clocks keeps, tagged YOU · TDY", () => {
    const out = clocksWithContext(defs, { youTz: "Europe/Berlin", homeTz: "America/New_York", trip: { label: "Spangdahlem (TDY)", tz: "Europe/Berlin" }, autoTdy: true }, T);
    const auto = out.find((c) => c.auto)!;
    expect(auto.label).toBe("Spangdahlem");
    expect(auto.tags).toEqual(["you", "tdy"]);
    expect(clockTagText(auto.tags)).toBe("YOU · TDY");
    const nj = out.find((c) => c.tz === "America/New_York")!;
    expect(clockTagText(nj.tags)).toBe("HOME");
  });

  it("does not add the tile when the switch is off, and tags nothing as YOU", () => {
    const out = clocksWithContext(defs, { youTz: "Europe/Berlin", homeTz: null, trip: { label: "Spangdahlem", tz: "Europe/Berlin" }, autoTdy: false }, T);
    expect(out.some((c) => c.auto)).toBe(false);
    expect(out.some((c) => c.tags.includes("you"))).toBe(false);
  });

  it("tags an existing clock that keeps the same time instead of adding one", () => {
    const out = clocksWithContext(defs, { youTz: "Asia/Amman", homeTz: null, trip: { label: "Muwaffaq Salti AB, Jordan", tz: "Asia/Amman" }, autoTdy: true }, T);
    expect(out.length).toBe(defs.length);
    expect(out.find((c) => c.tz === "Asia/Amman")!.tags).toEqual(["you", "tdy"]);
  });

  it("at home, one tile carries YOU · HOME; Zulu never does", () => {
    const out = clocksWithContext(defs, { youTz: "America/New_York", homeTz: "America/New_York", trip: null, autoTdy: true }, T);
    expect(clockTagText(out.find((c) => c.tz === "America/New_York")!.tags)).toBe("YOU · HOME");
    expect(out.find((c) => c.tz === "UTC")!.tags).toEqual([]);
  });

  it("sameClock: two ids for one set of rules match; DST vs no-DST does not", () => {
    expect(sameClock("Europe/Berlin", "Europe/Paris", T)).toBe(true);
    expect(sameClock("America/New_York", "America/Bogota", T)).toBe(false);
    expect(shortClockLabel("Spangdahlem AB, Germany")).toBe("Spangdahlem");
  });

  it("the date is read against YOUR zone: Beijing on a Berlin TDY", () => {
    const late = Date.UTC(2026, 11, 19, 20, 30); // 21:30 Berlin Sat, 04:30 Beijing Sun
    const bj = renderClock(late, { label: "Beijing", tz: "Asia/Shanghai" }, "Europe/Berlin");
    expect(bj.dayOffset).toBe(1);
    expect(bj.date).toBe(20);
  });
});
