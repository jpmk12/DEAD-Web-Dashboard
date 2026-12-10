import { describe, it, expect } from "vitest";
import { commandBoard, type CommandInput, type CbPosture, type CbSitrep, type CbBoard } from "@/lib/commandBoard";
import { EMPTY_MUST_TRACK } from "@/lib/missionProfile";
import {
  WORLD, asCommand, parseAtParam, atParam, placeFromRoomParam, placeRoom, placeFromDoor,
  resolvePlace, upPlace, placeLevel, samePlace, placeCrumbs, type Place,
  asDomain, domainPlace, straitAor, straitsIn, shortcutStrip, shortcutOrder, levelBands,
} from "@/lib/osintPlace";

const posture = (p: Partial<CbPosture> & { id: string; country: string; aor: CbPosture["aor"] }): CbPosture => ({
  label: p.country, kind: "country", lat: 0, lon: 0, composite: "green", topDriver: "nothing notable", ...p,
});
const sitrep = (s: Partial<CbSitrep> & { icao: string; country: string; aor: CbSitrep["aor"] }): CbSitrep => ({
  label: s.icao, status: { wx: "g", ops: "g", threat: "g", infra: "g", spectrum: "g" }, driver: "all green", worse: [], ...s,
});
const iw = (b: Partial<CbBoard> & { problemId: string; aor: CbBoard["aor"] }): CbBoard => ({
  label: `${b.aor} · X`, level: "calm", anomaly: 0, trajectory: "stable", learning: false, drivers: [], ...b,
});

const input: CommandInput = {
  nowMs: 0, sinceMs: 0,
  mustTrack: { ...EMPTY_MUST_TRACK, icaos: ["EGUN"] }, // ★ with no posture row: command UNKNOWN
  ownFields: [{ icao: "ETAD", label: "Spangdahlem", role: "hub", country: "Germany", lat: 49.97, lon: 6.69 }],
  posture: [
    posture({ id: "c1", country: "Germany", aor: "EUCOM", composite: "amber" }),
    posture({ id: "b2", country: "Germany", aor: "EUCOM", kind: "base", label: "Spangdahlem", icao: "ETAD", composite: "green" }),
    posture({ id: "b3", country: "Jordan", aor: "CENTCOM", kind: "base", label: "Aqaba", icao: "OJAQ", composite: "amber" }),
    posture({ id: "c4", country: "United States", aor: "NORTHCOM", composite: "amber" }),
  ],
  boards: [iw({ problemId: "mp-iran", aor: "CENTCOM", label: "CENTCOM · Iran", level: "watch" })],
  sitreps: [sitrep({ icao: "ETAD", country: "Germany", aor: "EUCOM" })],
  demand: null, events: null, delta: null, alerts: null, crewMismatchAors: [],
};
const cb = commandBoard(input);
const P = (aor: Place["aor"], country: string | null = null, leaf: Place["leaf"] = null): Place => ({ aor, country, leaf });

describe("the ?at= address", () => {
  it("reads every level, any case, with or without the US prefix", () => {
    expect(parseAtParam("CENTCOM")).toEqual(P("CENTCOM"));
    expect(parseAtParam("uscentcom")).toEqual(P("CENTCOM"));
    expect(parseAtParam("centcom/jordan")).toEqual(P("CENTCOM", "jordan"));
    expect(parseAtParam("centcom/jordan/ojaq")).toEqual(P("CENTCOM", "jordan", { kind: "field", id: "OJAQ" }));
    expect(parseAtParam("CENTCOM/board:mp-iran")).toEqual(P("CENTCOM", null, { kind: "board", id: "mp-iran" }));
    expect(parseAtParam("CENTCOM/strait:hormuz")).toEqual(P("CENTCOM", null, { kind: "strait", id: "hormuz" }));
    expect(parseAtParam("field:etad")).toEqual(P(null, null, { kind: "field", id: "ETAD" }));
    expect(parseAtParam("NORTHCOM/United%20States/KWRI")).toEqual(P("NORTHCOM", "United States", { kind: "field", id: "KWRI" }));
  });
  it("names nothing for junk, and stops at an unreadable segment", () => {
    expect(parseAtParam("")).toBeNull();
    expect(parseAtParam(null)).toBeNull();
    expect(parseAtParam("///")).toBeNull();
    expect(parseAtParam("CENTCOM/Jordan/not-a-field/extra")).toEqual(P("CENTCOM", "Jordan"));
    expect(parseAtParam("CENTCOM/weird:x")).toEqual(P("CENTCOM"));
  });
  it("writes the canonical form and round-trips it", () => {
    const places: Place[] = [
      P("CENTCOM"), P("CENTCOM", "Jordan"), P("CENTCOM", "Jordan", { kind: "field", id: "OJAQ" }),
      P("CENTCOM", null, { kind: "board", id: "mp-iran" }), P("CENTCOM", null, { kind: "strait", id: "hormuz" }),
      P("NORTHCOM", "United States", { kind: "field", id: "KWRI" }), P(null, null, { kind: "field", id: "EGUN" }),
    ];
    for (const p of places) expect(parseAtParam(atParam(p))).toEqual(p);
    expect(atParam(P("CENTCOM", "Jordan", { kind: "field", id: "OJAQ" }))).toBe("CENTCOM/Jordan/OJAQ");
    expect(atParam(P("CENTCOM", null, { kind: "board", id: "mp-iran" }))).toBe("CENTCOM/board:mp-iran");
    expect(atParam(P("NORTHCOM", "United States"))).toBe("NORTHCOM/United%20States");
    expect(atParam(WORLD)).toBe("");
  });
  it("still opens an old ?room= link", () => {
    expect(placeFromRoomParam("country:Germany")).toEqual(P(null, "Germany"));
    expect(placeFromRoomParam("field:etad")).toEqual(P(null, null, { kind: "field", id: "ETAD" }));
    expect(placeFromRoomParam("board:mp-iran")).toEqual(P(null, null, { kind: "board", id: "mp-iran" }));
    expect(placeFromRoomParam("junk")).toBeNull();
  });
  it("reads a command name", () => {
    expect(asCommand("indopacom")).toBe("INDOPACOM");
    expect(asCommand("USAFRICOM")).toBe("AFRICOM");
    expect(asCommand("UNKNOWN")).toBeNull();
    expect(asCommand("TRANSCOM")).toBeNull();
  });
});

describe("resolving a place against the board", () => {
  it("takes a field's command and country from the board, never from the link", () => {
    expect(resolvePlace(cb, P(null, null, { kind: "field", id: "etad" }))).toEqual(P("EUCOM", "Germany", { kind: "field", id: "ETAD" }));
    expect(resolvePlace(cb, P("CENTCOM", "Jordan", { kind: "field", id: "ETAD" }))).toEqual(P("EUCOM", "Germany", { kind: "field", id: "ETAD" }));
  });
  it("keeps a field the board places nowhere, and refuses one it does not hold", () => {
    expect(resolvePlace(cb, P(null, null, { kind: "field", id: "EGUN" }))?.leaf).toEqual({ kind: "field", id: "EGUN" });
    expect(resolvePlace(cb, P(null, null, { kind: "field", id: "ZZZZ" }))).toBeNull();
  });
  it("places a board under the command that lists it", () => {
    expect(resolvePlace(cb, P(null, null, { kind: "board", id: "mp-iran" }))).toEqual(P("CENTCOM", null, { kind: "board", id: "mp-iran" }));
    expect(resolvePlace(cb, P(null, null, { kind: "board", id: "mp-none" }))).toBeNull();
  });
  it("gives a country the board's spelling and its command", () => {
    expect(resolvePlace(cb, P(null, "germany"))).toEqual(P("EUCOM", "Germany"));
    expect(resolvePlace(cb, P("CENTCOM", "germany"))).toEqual(P("EUCOM", "Germany"));
    expect(resolvePlace(cb, P(null, "Atlantis"))).toBeNull();
  });
  it("a command alone is a place even when quiet; a strait takes its declared command", () => {
    expect(resolvePlace(cb, P("AFRICOM"))).toEqual(P("AFRICOM"));
    expect(resolvePlace(cb, WORLD)).toEqual(WORLD);
    expect(resolvePlace(cb, P("CENTCOM", null, { kind: "strait", id: "hormuz" }))).toEqual(P("CENTCOM", null, { kind: "strait", id: "hormuz" }));
    expect(resolvePlace(cb, P(null, null, { kind: "strait", id: "hormuz" }))).toEqual(P("CENTCOM", null, { kind: "strait", id: "hormuz" }));
  });
});

describe("moving between levels", () => {
  it("goes up one level at a time", () => {
    expect(upPlace(P("EUCOM", "Germany", { kind: "field", id: "ETAD" }))).toEqual(P("EUCOM", "Germany"));
    expect(upPlace(P("EUCOM", null, { kind: "field", id: "ETAD" }))).toEqual(P("EUCOM"));
    expect(upPlace(P("CENTCOM", null, { kind: "board", id: "mp-iran" }))).toEqual(P("CENTCOM"));
    expect(upPlace(P("EUCOM", "Germany"))).toEqual(P("EUCOM"));
    expect(upPlace(P("EUCOM"))).toEqual(WORLD);
    expect(upPlace(WORLD)).toEqual(WORLD);
  });
  it("names the level", () => {
    expect(placeLevel(WORLD)).toBe("world");
    expect(placeLevel(P("EUCOM"))).toBe("command");
    expect(placeLevel(P("EUCOM", "Germany"))).toBe("country");
    expect(placeLevel(P("EUCOM", "Germany", { kind: "field", id: "ETAD" }))).toBe("airfield");
    expect(placeLevel(P("CENTCOM", null, { kind: "strait", id: "hormuz" }))).toBe("area");
  });
  it("maps a place to the room the drawer shows", () => {
    expect(placeRoom(P("EUCOM", "Germany", { kind: "field", id: "ETAD" }))).toEqual({ kind: "field", id: "ETAD" });
    expect(placeRoom(P("CENTCOM", null, { kind: "board", id: "mp-iran" }))).toEqual({ kind: "board", id: "mp-iran" });
    expect(placeRoom(P("EUCOM", "Germany"))).toEqual({ kind: "country", id: "Germany" });
    expect(placeRoom(P("CENTCOM", null, { kind: "strait", id: "hormuz" }))).toBeNull();
    expect(placeRoom(P("EUCOM"))).toBeNull();
  });
  it("a primer door names its deepest level", () => {
    expect(placeFromDoor({ aor: "EUCOM", country: "Germany", icao: "etad" })).toEqual(P("EUCOM", "Germany", { kind: "field", id: "ETAD" }));
    expect(placeFromDoor({ aor: "CENTCOM", problemId: "mp-iran" })).toEqual(P("CENTCOM", null, { kind: "board", id: "mp-iran" }));
    expect(placeFromDoor({ aor: "EUCOM", country: "Germany" })).toEqual(P("EUCOM", "Germany"));
    expect(placeFromDoor({ aor: "EUCOM" })).toEqual(P("EUCOM"));
    expect(placeFromDoor({ aor: "UNKNOWN", icao: "EGUN" })).toEqual(P(null, null, { kind: "field", id: "EGUN" }));
  });
  it("compares places (countries case-insensitively)", () => {
    expect(samePlace(P("EUCOM", "germany"), P("EUCOM", "Germany"))).toBe(true);
    expect(samePlace(P("EUCOM", "Germany"), P("EUCOM", "Germany", { kind: "field", id: "ETAD" }))).toBe(false);
    expect(samePlace(WORLD, { aor: null, country: null, leaf: null })).toBe(true);
  });
  it("builds the breadcrumb, world first, each crumb a place", () => {
    const c = placeCrumbs(P("EUCOM", "Germany", { kind: "field", id: "ETAD" }), { aor: (a) => `US${a}` });
    expect(c.map((x) => x.label)).toEqual(["World", "USEUCOM", "Germany", "ETAD"]);
    expect(c.map((x) => x.level)).toEqual(["world", "command", "country", "airfield"]);
    expect(c[2].place).toEqual(P("EUCOM", "Germany"));
    expect(placeCrumbs(P("CENTCOM", null, { kind: "board", id: "mp-iran" }), { board: () => "CENTCOM · Iran" }).map((x) => x.label)).toEqual(["World", "CENTCOM", "CENTCOM · Iran"]);
    expect(placeCrumbs(WORLD)).toHaveLength(1);
  });
});

describe("domains — a WHAT beside the commands", () => {
  it("reads TRANSCOM bare or typed and writes it bare", () => {
    expect(asDomain("ustranscom")).toBe("TRANSCOM");
    expect(asDomain("CENTCOM")).toBeNull();
    expect(parseAtParam("TRANSCOM")).toEqual(domainPlace("TRANSCOM"));
    expect(parseAtParam("domain:spacecom")).toEqual(domainPlace("SPACECOM"));
    expect(parseAtParam("domain:nope")).toBeNull();
    expect(atParam(domainPlace("CYBERCOM"))).toBe("CYBERCOM");
  });
  it("is its own level, has no room, resolves to itself and goes up to the world", () => {
    const d = domainPlace("TRANSCOM");
    expect(placeLevel(d)).toBe("domain");
    expect(placeRoom(d)).toBeNull();
    expect(resolvePlace(cb, d)).toEqual(d);
    expect(upPlace(d)).toEqual(WORLD);
    expect(placeCrumbs(d).map((c) => c.label)).toEqual(["World", "USTRANSCOM"]);
  });
});

describe("straits by command", () => {
  it("are declared by the country that holds them, not by coordinates", () => {
    expect(straitAor("babelmandeb")).toBe("CENTCOM");
    expect(straitAor("panama")).toBe("SOUTHCOM");
    expect(straitAor("nowhere")).toBeNull();
    expect(straitsIn("CENTCOM").map((s) => s.id)).toEqual(["hormuz", "babelmandeb", "suez"]);
    expect(straitsIn("AFRICOM")).toEqual([]);
  });
  it("a strait link without its command takes the declared one; an unknown strait is not a place", () => {
    expect(resolvePlace(cb, P(null, null, { kind: "strait", id: "hormuz" }))).toEqual(P("CENTCOM", null, { kind: "strait", id: "hormuz" }));
    expect(resolvePlace(cb, P("CENTCOM", null, { kind: "strait", id: "atlantis" }))).toBeNull();
    expect(placeCrumbs(P("CENTCOM", null, { kind: "strait", id: "hormuz" })).at(-1)?.label).toBe("Strait of Hormuz");
  });
});

describe("the Your airfields shortcut strip", () => {
  const f = (icao: string, aor: Place["aor"], worst: "r" | "a" | "g" | "u", role: "hub" | "spoke" | null = null, star = false) => ({
    icao, label: icao, country: "X", aor: aor ?? "UNKNOWN", star, role, posture: null, hasSitrep: true,
    sitrep: worst === "u" ? null : { icao, label: icao, country: "X", aor: aor ?? "UNKNOWN", status: { wx: worst, ops: "g", threat: "g", infra: "g", spectrum: "g" }, driver: "d", worse: [] },
  }) as never;
  it("orders worst first, then hub › ★ › spoke, then ICAO", () => {
    const out = shortcutOrder([f("BBBB", "EUCOM", "g", "spoke"), f("AAAA", "EUCOM", "g", "hub"), f("CCCC", "CENTCOM", "a"), f("DDDD", "EUCOM", "g", null, true), f("EEEE", "CENTCOM", "r")]);
    expect(out.map((x: { icao: string }) => x.icao)).toEqual(["EEEE", "CCCC", "AAAA", "DDDD", "BBBB"]);
  });
  it("shows the first N and groups the overflow by command, worst group first", () => {
    const many = [f("A1", "EUCOM", "r"), f("A2", "CENTCOM", "a"), f("A3", "EUCOM", "g"), f("A4", "INDOPACOM", "g"), f("A5", "CENTCOM", "a")];
    const s = shortcutStrip(many, 2);
    expect(s.shown.map((x) => x.icao)).toEqual(["A1", "A2"]); // red, then the first amber by ICAO
    expect(s.moreCount).toBe(3);
    expect(s.more.map((g) => [g.aor, g.fields.map((x) => x.icao)])).toEqual([["CENTCOM", ["A5"]], ["EUCOM", ["A3"]], ["INDOPACOM", ["A4"]]]);
    expect(shortcutStrip(many, 8).moreCount).toBe(0);
  });
});

describe("the levels above, one line each", () => {
  const crumbsFor = (p: Place) => placeCrumbs(p);
  it("lists every level above the current one, never the current one", () => {
    const b = levelBands(crumbsFor(P("EUCOM", "Germany", { kind: "field", id: "ETAD" })), cb, { items: [] });
    expect(b.map((x) => x.level)).toEqual(["world", "command", "country"]);
    expect(levelBands(crumbsFor(WORLD), cb)).toEqual([]);
    expect(levelBands(crumbsFor(P("EUCOM")), cb).map((x) => x.level)).toEqual(["world"]);
  });
  it("takes its words from the board's own rows", () => {
    const [w, c, k] = levelBands(crumbsFor(P("EUCOM", "Germany", { kind: "field", id: "ETAD" })), cb,
      { items: [{ subject: "Germany", text: "went amber" }, { subject: "x", text: "y" }] });
    expect(w.text).toBe("2 to look at — Germany went amber");
    const row = cb.rows.find((r) => r.aor === "EUCOM")!;
    expect(c.text).toBe(row.why);
    expect(c.tone).toBe("a");
    expect(k.text.startsWith("AMBER")).toBe(true);
    expect(k.place).toEqual(P("EUCOM", "Germany"));
  });
  it("says assembling / not on the board, never quiet", () => {
    const [w, c] = levelBands(crumbsFor(P("CENTCOM", "Narnia")), null);
    expect(w.text).toBe("assembling the board");
    expect(c.text).toBe("assembling");
    const [, , k] = levelBands(crumbsFor(P("CENTCOM", "Narnia", { kind: "field", id: "XXXX" })), cb, { items: [] });
    expect(k.text).toBe("not on the board");
    expect(k.tone).toBeNull();
    expect(levelBands(crumbsFor(P("CENTCOM", "Narnia")), cb, { items: [] })[0].text).toBe("nothing to drill into first");
  });
});

// ── Gap step 3: the world summary and the primer's level tags ──
import { worldSummary, primerLevelTag, type SummaryRow } from "../lib/osintPlace";
describe("worldSummary", () => {
  const row = (aor: SummaryRow["aor"], o: Partial<SummaryRow> = {}): SummaryRow => ({
    aor, label: aor, quiet: false, star: false, why: "",
    posture: { worst: "green", red: 0, amber: 0, unknown: 0 }, iw: null, bases: { worst: null }, delta: { worse: 0, better: 0 }, ...o,
  });
  it("names the commands that need a look, worst first, with the primer's lead", () => {
    const s = worldSummary([
      row("EUCOM", { bases: { worst: "a" } }),
      row("CENTCOM", { posture: { worst: "red", red: 1, amber: 0, unknown: 0 } }),
      row("AFRICOM", { quiet: true }),
    ], { subject: "Yemen", text: "escalated to RED today." });
    expect(s.hot).toEqual(["CENTCOM", "EUCOM"]);
    expect(s.sentence).toBe("2 of 3 commands need a look — CENTCOM, EUCOM. Lead: Yemen escalated to RED today. 1 quiet — absence of signal, not calm.");
  });
  it("never calls UNKNOWN posture calm", () => {
    const s = worldSummary([row("EUCOM", { posture: { worst: "unknown", red: 0, amber: 0, unknown: 2 } })], null);
    expect(s.sentence).toContain("UNKNOWN posture (not clear)");
  });
  it("says when nothing is watched", () => {
    expect(worldSummary([row("EUCOM", { quiet: true })], null).sentence).toMatch(/Nothing is watched yet/);
  });
  it("sums what moved since the last look, naming the commands", () => {
    const s = worldSummary([row("EUCOM", { delta: { worse: 2, better: 0 } }), row("CENTCOM", { delta: { worse: 1, better: 3 } }), row("AFRICOM")], null);
    expect(s.delta).toBe("3 worse · 3 better across 2 commands (EUCOM, CENTCOM)");
    expect(worldSummary([row("AFRICOM")], null).delta).toBeNull();
  });
  it("tags a primer door by the level it opens", () => {
    expect(primerLevelTag({ aor: "EUCOM", country: "Germany", icao: "ETAD" })).toBe("Airfield");
    expect(primerLevelTag({ aor: "CENTCOM", problemId: "mp-iran" })).toBe("Area");
    expect(primerLevelTag({ aor: "CENTCOM", country: "Yemen" })).toBe("Country");
    expect(primerLevelTag({ aor: "CENTCOM" })).toBe("Command");
  });
});

// ── Gap step 4: related places ──
import { relatedPlaces } from "../lib/osintPlace";
describe("relatedPlaces", () => {
  const board = {
    rows: [], myFields: [],
    details: {
      CENTCOM: {
        boards: [{ problemId: "mp-iran", label: "Iran", level: "watch", learning: false, bbox: { latMin: 12, latMax: 40, lonMin: 34, lonMax: 64 } }],
        countries: [
          { country: "Jordan", aor: "CENTCOM", worst: "amber" },
          { country: "Iran", aor: "CENTCOM", worst: null },
          { country: "Oman", aor: "CENTCOM", worst: "green" },
        ],
      },
      EUCOM: { boards: [], countries: [{ country: "Germany", aor: "EUCOM", worst: "green" }] },
    },
  } as unknown as Parameters<typeof relatedPlaces>[1];
  const cen = (c: string): [number, number] | null => ({ Jordan: [31, 36], Iran: [32, 53], Oman: [21, 57], Germany: [51, 10] } as Record<string, [number, number]>)[c] ?? null;
  it("a country lists the board areas holding its centre and the straits it borders", () => {
    const r = relatedPlaces({ aor: "CENTCOM", country: "Iran", leaf: null }, board, cen)!;
    expect(r.title).toBe("Areas touching it");
    expect(r.items.map((i) => i.label)).toEqual(["I&W · Iran", "Strait of Hormuz"]);
    expect(r.items[1].place).toEqual({ aor: "CENTCOM", country: null, leaf: { kind: "strait", id: "hormuz" } });
  });
  it("a country with no centre joins no box, and says so", () => {
    const r = relatedPlaces({ aor: "CENTCOM", country: "Nowhere", leaf: null }, board, cen)!;
    expect(r.items).toEqual([]);
    expect(r.empty).toMatch(/never guessed/);
  });
  it("a board lists the countries inside its box; unwatched reads UNKNOWN", () => {
    const r = relatedPlaces({ aor: "CENTCOM", country: null, leaf: { kind: "board", id: "mp-iran" } }, board, cen)!;
    expect(r.items.map((i) => `${i.label}:${i.tone}`)).toEqual(["Jordan:a", "Iran:u", "Oman:g"]);
  });
  it("a strait names what it touches; a country off the board is not a door", () => {
    const r = relatedPlaces({ aor: "CENTCOM", country: null, leaf: { kind: "strait", id: "hormuz" } }, board, cen)!;
    expect(r.items.map((i) => [i.label, !!i.place])).toEqual([["Iran", true], ["Oman", true], ["United Arab Emirates", false]]);
  });
  it("the world, a command and an airfield have no related list", () => {
    expect(relatedPlaces({ aor: null, country: null, leaf: null }, board, cen)).toBeNull();
    expect(relatedPlaces({ aor: "CENTCOM", country: null, leaf: null }, board, cen)).toBeNull();
    expect(relatedPlaces({ aor: "EUCOM", country: "Germany", leaf: { kind: "field", id: "ETAD" } }, board, cen)).toBeNull();
  });
});
