import { describe, it, expect } from "vitest";
import { locatedAs, tripCardLabel, labelAfterMove, countryOnly } from "../lib/tripLabel";

describe("tripLabel", () => {
  it("names the located place when the label does not", () => {
    expect(locatedAs("Spangdahlem", "Amman, Jordan")).toBe("Amman, Jordan");
    // A country-only location is placed at the country's centre — say so.
    expect(locatedAs("Spangdahlem", "Jordan")).toBe("the centre of Jordan — no city given");
    expect(tripCardLabel("Spangdahlem", "Jordan")).toBe("Spangdahlem (TDY · located: the centre of Jordan — no city given)");
  });
  it("stays quiet when the label names the place", () => {
    expect(tripCardLabel("Spangdahlem", "spangdahlem")).toBe("Spangdahlem (TDY)");
    expect(locatedAs("Amman", "Amman, Jordan")).toBeNull();
    expect(locatedAs("Amman, Jordan TDY", "Amman, Jordan")).toBeNull();
    expect(locatedAs("X", "")).toBeNull();
  });
  it("moves a default label with the location, keeps a typed one", () => {
    expect(labelAfterMove("Jordan", "Jordan", "Spangdahlem, Germany")).toBe("Spangdahlem, Germany");
    expect(labelAfterMove("Eager Lion", "Jordan", "Spangdahlem")).toBe("Eager Lion");
    expect(labelAfterMove("Jordan", "Jordan", "Spangdahlem", "Jordan")).toBe("Spangdahlem");
    expect(labelAfterMove("Jordan", "Jordan", "Spangdahlem", "Spang TDY")).toBe("Spang TDY");
  });
  it("a country-only location is named even when the label contains it (2026-12-06)", () => {
    expect(countryOnly("Germany")).toBe("Germany");
    expect(countryOnly("Spangdahlem, Germany")).toBeNull();
    expect(countryOnly("Spangdahlem")).toBeNull();
    expect(locatedAs("Spangdahlem, Germany", "Germany")).toBe("the centre of Germany — no city given");
    expect(locatedAs("Germany", "Germany")).toBeNull();
    expect(locatedAs("Spangdahlem, Germany", "Spangdahlem, Germany")).toBeNull();
  });
});
