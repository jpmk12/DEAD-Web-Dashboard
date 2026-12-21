import { describe, it, expect } from "vitest";
import { createHoverStore } from "../lib/hoverStore";

describe("hoverStore", () => {
  it("notifies only on a real change", () => {
    const s = createHoverStore();
    let n = 0;
    const off = s.subscribe(() => { n++; });
    s.setEvt({ lat: 1, lon: 2 }); s.setEvt({ lat: 1, lon: 2 });
    s.setCountry("Jordan"); s.setCountry("Jordan");
    expect(n).toBe(2);
    expect(s.get()).toEqual({ evt: { lat: 1, lon: 2 }, country: "Jordan" });
    s.clear(); s.clear();
    expect(n).toBe(3);
    off(); s.setCountry("Iraq");
    expect(n).toBe(3);
  });
});
