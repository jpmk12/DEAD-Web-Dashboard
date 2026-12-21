import { describe, it, expect } from "vitest";
import { parkDoor, takeDoor } from "../lib/doorBuffer";

describe("doorBuffer — a door fired before the tab mounted is not lost", () => {
  it("hands over the newest parked event once, then nothing", () => {
    parkDoor("docs:open", "a", 1_000);
    parkDoor("docs:open", "b", 2_000);
    expect(takeDoor("docs:open", 15_000, 3_000)).toBe("b");
    expect(takeDoor("docs:open", 15_000, 3_000)).toBeUndefined();
  });
  it("drops a stale door — a door is a request made now", () => {
    parkDoor("docs:search", "type:term", 1_000);
    expect(takeDoor("docs:search", 15_000, 20_000)).toBeUndefined();
  });
});

describe("review 2026-12-21: forgetDoor / takeNewestDoor", () => {
  it("a door taken live is forgotten, so a remount cannot replay it", async () => {
    const m = await import("../lib/doorBuffer");
    m.parkDoor("watch:focus", { id: "A" }, 1_000);
    m.forgetDoor("watch:focus");
    expect(m.takeDoor("watch:focus", 15_000, 1_500)).toBeUndefined();
  });
  it("the newest of several doors wins, and both are consumed", async () => {
    const m = await import("../lib/doorBuffer");
    m.parkDoor("watch:focus", { id: "old" }, 1_000);
    m.parkDoor("regional:select", "Jordan", 2_000);
    expect(m.takeNewestDoor(["watch:focus", "regional:select"], 15_000, 3_000)).toEqual({ name: "regional:select", detail: "Jordan" });
    expect(m.takeDoor("watch:focus", 15_000, 3_000)).toBeUndefined();
  });
});
