import { describe, it, expect } from "vitest";
import {
  scheduleCheck, nextSendMs, sanitizeSendTime, sanitizeSendZone, dayInZone, lateSuffix, scheduleLine,
  AUTO_MAX_TRIES, AUTO_RETRY_GAP_MS, type AutoState,
} from "@/lib/snapshotSchedule";

const base: AutoState = { enabled: true, time: "05:30", zone: "UTC", day: null, ok: false, tries: 0, attemptAt: null };
const at = (iso: string) => Date.parse(iso);

describe("sanitizers", () => {
  it("reads a send time in the usual spellings", () => {
    expect(sanitizeSendTime("5:30")).toBe("05:30");
    expect(sanitizeSendTime("0530")).toBe("05:30");
    expect(sanitizeSendTime("24:00")).toBeNull();
    expect(sanitizeSendTime("soon")).toBeNull();
  });
  it("reads Zulu spellings as UTC and refuses an unknown zone", () => {
    expect(sanitizeSendZone("Z")).toBe("UTC");
    expect(sanitizeSendZone("zulu")).toBe("UTC");
    expect(sanitizeSendZone("America/New_York")).toBe("America/New_York");
    expect(sanitizeSendZone("Mars/Base")).toBeNull();
  });
});

describe("scheduleCheck", () => {
  it("is not due before the day's time, due after it", () => {
    expect(scheduleCheck(at("2026-12-07T05:00:00Z"), base)).toMatchObject({ due: false, reason: "not-yet" });
    expect(scheduleCheck(at("2026-12-07T05:31:00Z"), base)).toMatchObject({ due: true, reason: "due", late: false, day: "2026-12-07" });
  });
  it("is off when disabled", () => {
    expect(scheduleCheck(at("2026-12-07T06:00:00Z"), { ...base, enabled: false })).toMatchObject({ due: false, reason: "off" });
  });
  it("sends once a day", () => {
    const s = { ...base, day: "2026-12-07", ok: true, tries: 1, attemptAt: at("2026-12-07T05:31:00Z") };
    expect(scheduleCheck(at("2026-12-07T12:00:00Z"), s)).toMatchObject({ due: false, reason: "sent" });
    expect(scheduleCheck(at("2026-12-08T05:35:00Z"), s)).toMatchObject({ due: true, reason: "due", day: "2026-12-08" });
  });
  it("retries a failed day after the gap, then gives up", () => {
    const failed = { ...base, day: "2026-12-07", ok: false, tries: 1, attemptAt: at("2026-12-07T05:31:00Z") };
    expect(scheduleCheck(at("2026-12-07T05:35:00Z"), failed).reason).toBe("retry-wait");
    expect(scheduleCheck(at("2026-12-07T05:31:00Z") + AUTO_RETRY_GAP_MS + 1, failed)).toMatchObject({ due: true, reason: "retry" });
    expect(scheduleCheck(at("2026-12-07T09:00:00Z"), { ...failed, tries: AUTO_MAX_TRIES }).reason).toBe("gave-up");
  });
  it("marks a send well past its time as late", () => {
    const c = scheduleCheck(at("2026-12-07T08:12:00Z"), base);
    expect(c).toMatchObject({ due: true, late: true, lateMin: 162 });
    expect(lateSuffix(c)).toBe(" · LATE (due 0530Z)");
    expect(lateSuffix(scheduleCheck(at("2026-12-07T05:40:00Z"), base))).toBe("");
  });
  it("uses the schedule zone's own day and daylight saving", () => {
    const ny = { ...base, zone: "America/New_York" };
    // 05:30 EST on 7 Dec is 10:30Z.
    expect(scheduleCheck(at("2026-12-07T10:00:00Z"), ny).reason).toBe("not-yet");
    expect(scheduleCheck(at("2026-12-07T10:31:00Z"), ny)).toMatchObject({ due: true, day: "2026-12-07" });
    // 05:30 EDT in July is 09:30Z.
    expect(scheduleCheck(at("2026-07-07T09:31:00Z"), ny).due).toBe(true);
    // Just after midnight UTC it is still the previous day in New York.
    expect(dayInZone(at("2026-12-08T02:00:00Z"), "America/New_York")).toBe("2026-12-07");
  });
});

describe("nextSendMs / scheduleLine", () => {
  it("is today's time if still ahead, else tomorrow's", () => {
    expect(nextSendMs(at("2026-12-07T04:00:00Z"), "05:30", "UTC")).toBe(at("2026-12-07T05:30:00Z"));
    expect(nextSendMs(at("2026-12-07T06:00:00Z"), "05:30", "UTC")).toBe(at("2026-12-08T05:30:00Z"));
  });
  it("says when the next send is, in Zulu", () => {
    expect(scheduleLine(at("2026-12-07T06:00:00Z"), "05:30", "UTC")).toBe("Every day 05:30 UTC · next Tue 08 Dec 0530Z");
  });
});
