import { describe, it, expect } from "vitest";
import { commandBoard, type CommandInput, type CbPosture, type CbSitrep, type CbBoard } from "@/lib/commandBoard";
import { EMPTY_MUST_TRACK } from "@/lib/missionProfile";
import {
  WORLD, asCommand, parseAtParam, atParam, placeFromRoomParam, placeRoom, placeFromDoor,
  resolvePlace, upPlace, placeLevel, samePlace, placeCrumbs, type Place,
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
  it("a command alone is a place even when quiet; a strait needs its command", () => {
    expect(resolvePlace(cb, P("AFRICOM"))).toEqual(P("AFRICOM"));
    expect(resolvePlace(cb, WORLD)).toEqual(WORLD);
    expect(resolvePlace(cb, P("CENTCOM", null, { kind: "strait", id: "hormuz" }))).toEqual(P("CENTCOM", null, { kind: "strait", id: "hormuz" }));
    expect(resolvePlace(cb, P(null, null, { kind: "strait", id: "hormuz" }))).toBeNull();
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
