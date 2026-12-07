import { describe, it, expect } from "vitest";
import {
  renderSnapshotHtml, snapshotEmailHtml, snapshotEmailText, snapshotSubject, snapshotCounts, snapshotFilename,
  sanitizeSections, ALL_SNAPSHOT_SECTIONS, confirmEmail, type SnapshotInput,
} from "@/lib/snapshotExport";
import { buildMime, encodeHeader, isEmailAddress, toBase64Url } from "@/lib/mime";
import { fitView, snapshotMapSvg, type MapFeature } from "@/lib/snapshotMap";
import type { CommandWxSummary } from "@/lib/commandWx";

const AT = "2026-12-07T06:00:00.000Z";
const wx: CommandWxSummary = {
  band: Array.from({ length: 24 }, () => ["VFR", "IFR"]), bandStartMs: Date.parse(AT), trend: "worsening", tone: "a",
  lead: "Worsening from 08Z", detail: "1 field below VFR now, 2 at worst 10–14Z.", issues: [
    { kind: "dust", tone: "a", label: "Blowing dust / sand", fields: ["OKAS"], sources: ["METAR"], now: true, fromMs: null, toMs: null, when: "now" },
  ], fields: 2, tafs: 2, unknownNow: [], newestObsMs: Date.parse(AT), unread: ["Iran"],
};

function input(over: Partial<SnapshotInput> = {}): SnapshotInput {
  return {
    atISO: AT, preparedBy: "ops@example.com", ao: ["hub OJAQ", "AOI Iran & Hormuz"], sections: [...ALL_SNAPSHOT_SECTIONS],
    posture: { red: 1, amber: 2, green: 3, unknown: 1 },
    brief: { headline: "Jordan posture red", keyDevelopments: ["Strike near Azraq"], focus: ["Watch OJAQ"], topStories: ["Story <b>one</b>"], generatedAt: AT },
    changes: { line: "since your last look 3h ago", worse: ["Jordan amber → red"], better: ["ETAR red → amber"], fresh: [] },
    alerts: [{ severity: "red", title: "Force posture RED — Jordan", sub: "conflict news" }],
    primer: { items: [{ tone: "red", subject: "CENTCOM › Jordan", text: "escalated to RED today", note: "★ hub" }], footer: "EUCOM quiet — absence of signal, not evidence of calm." },
    commands: [{ label: "USCENTCOM", tone: "r", why: "Jordan red", iw: "WARNING", posture: "1 red", demand: "RISE", events: 4 }],
    boards: [{ label: "CENTCOM · Iran", level: "warning", trajectory: "deteriorating", anomaly: 0.42, learning: false, drivers: ["Escalatory strikes"] }],
    events: [{ title: "Strike <script>alert(1)</script>", kind: "kinetic", severity: "red", aor: "CENTCOM", when: "2026-12-06" }],
    functional: [{ label: "USTRANSCOM", tone: "a", why: "Demand rising", cells: [{ label: "Demand 7 d", tone: "a", text: "CENTCOM RISE" }] }],
    movement: { moves: ["US deploys bombers to Qatar"], chatter: [], themes: [] },
    straits: [{ name: "Strait of Hormuz", tone: "a", line: "declared threat (MARAD)" }],
    fields: [
      { icao: "OJAQ", label: "King Hussein", role: "hub", star: false, country: "Jordan", aor: "CENTCOM", leds: { wx: "g", ops: "a", threat: "r", infra: "g", spectrum: "g" }, driver: "runway works 1400–1700Z" },
      { icao: "OKAS", label: "Ali Al Salem", role: null, star: true, country: "Kuwait", aor: "CENTCOM", leds: null, driver: "" },
    ],
    sitreps: [{ icao: "OJAQ", label: "King Hussein", html: `<div class="wrap">SITREP BODY</div>`, read: "deterministic" }],
    sitrepsUnavailable: ["KWRI"],
    lines: ["Tue 08 · C-17 · KDOV → OJAQ — AMBER"],
    demand: [{ aor: "CENTCOM", direction: "rise", confidence: "high", line: "I&W warning" }],
    demandSkill: null,
    crew: { headline: "2 of 8 crews available (thin)", mismatches: ["CENTCOM demand likely to RISE"], stale: false, declared: true },
    weather: [{ aor: "CENTCOM", label: "USCENTCOM", summary: wx, fields: [{ icao: "OKAS", cat: "MVFR", metar: "OKAS 070550Z …", taf: null }] }],
    spaceWx: "No impact today.",
    threats: [],
    map: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>`,
    threads: { date: "2026-12-07", throughLine: "Gulf pressure builds", threads: [{ label: "IRAN WAR", trend: "rising", headline: "h", summary: "s", amc: "lift into the Gulf", sources: ["Reuters"] }] },
    newsletters: [{ source: "AXIOS", subject: "Axios AM", bullets: ["one"], date: "2026-12-07" }],
    calendar: [{ day: "Mon 07", time: "0900", title: "Stand-up", location: null }],
    economy: { read: "Iran pressure on shipping", fallback: false, calls: [{ actor: "Iran", level: "watch", call: "shipping harassment" }], actors: [{ label: "Iran", level: "watch", why: "Shipping watching" }], energy: ["Brent 74.2 (+1.1%)"] },
    reference: { lunar: [{ place: "OJAQ", rows: [{ date: "2026-12-07", illum: 42, dark: "11.2 h", moonFree: "6.0 h", eent: "1530Z", bmnt: "0250Z" }] }], days: [{ date: "2026-12-07", weekday: "Mon", jd: "341", yyddd: "26341" }] },
    sources: [{ name: "Force posture", ok: true }, { name: "IODA", ok: false, note: "timeout" }],
    ...over,
  };
}

describe("snapshot counts and subject", () => {
  it("counts posture and airfield reds and UNKNOWNs, changes and sources down", () => {
    expect(snapshotCounts(input())).toEqual({ red: 2, unknown: 2, changes: 2, alerts: 1, down: 1, postureBlind: false, changesBlind: false, alertsBlind: false });
  });
  it("a read that did not answer is said, never counted as zero", () => {
    const i = input({ posture: null, changes: null, alerts: null, primer: null });
    const c = snapshotCounts(i);
    expect(c.postureBlind && c.changesBlind && c.alertsBlind).toBe(true);
    expect(snapshotSubject(i)).toContain("posture UNAVAILABLE · changes UNAVAILABLE");
    const html = renderSnapshotHtml(i);
    expect(html).toContain("Force posture — UNAVAILABLE");
    expect(html).toContain("alerts UNAVAILABLE");
    expect(html).not.toContain("0 changes");
    expect(snapshotEmailHtml(i, "f.html")).toContain("Where to look first — UNAVAILABLE");
    expect(snapshotEmailText(i, "f.html")).toContain("Where to look first — UNAVAILABLE");
  });
  it("the subject is the summary, Zulu-stamped, with the Julian day", () => {
    expect(snapshotSubject(input())).toBe("DEAD daily · Mon 07 Dec · JD 341 · 2 red · 2 UNKNOWN · 2 changes · 1 source down · as of 0600Z");
  });
  it("names the file by its Zulu time", () => {
    expect(snapshotFilename(AT)).toBe("DEAD-snapshot-2026-12-07-0600Z.html");
  });
});

describe("renderSnapshotHtml", () => {
  const html = renderSnapshotHtml(input());
  it("is self-contained: no script, no external source or link", () => {
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/\s(src|href)="https?:/i);
    expect(html).toContain("SNAPSHOT AS OF 2026-12-07 06:00Z — NOT LIVE");
  });
  it("escapes external text", () => {
    expect(html).not.toContain("<b>one</b>");
    expect(html).toContain("Story &lt;b&gt;one&lt;/b&gt;");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
  it("carries the SITREP body as given and says why a base is missing", () => {
    expect(html).toContain(`<div class="wrap">SITREP BODY</div>`);
    expect(html).toContain("SITREP not assembled this pass: KWRI");
    expect(html).toContain("deterministic (no recent AI read)");
  });
  it("an unanswered section reads UNAVAILABLE, never blank", () => {
    const h = renderSnapshotHtml(input({ commands: null, threads: null, alerts: null }));
    expect(h).toContain("The command board — UNAVAILABLE this pass (not clear).");
    expect(h).toContain("Today&#39;s threads — UNAVAILABLE this pass (not clear).");
  });
  it("an airfield with no SITREP slot is UNKNOWN, not green", () => {
    expect(html).toMatch(/OKAS[\s\S]*?ss-u/);
  });
  it("leaves out unchosen sections and their contents entry", () => {
    const h = renderSnapshotHtml(input({ sections: ["bottom", "sources"] }));
    expect(h).not.toContain('id="osint"');
    expect(h).not.toContain('href="#news"');
    expect(h).toContain('id="bottom"');
  });
  it("names followed countries without a field, never forecasts them", () => {
    expect(html).toContain("Also followed: Iran");
  });
});

describe("the email body", () => {
  it("HTML for Outlook: tables and inline styles, no details or script", () => {
    const h = snapshotEmailHtml(input(), "f.html");
    expect(h).not.toMatch(/<details|<script|display:grid|display:flex/);
    expect(h).toContain("SNAPSHOT AS OF 2026-12-07 06:00Z — NOT LIVE");
    expect(h).toContain("f.html");
  });
  it("plain text says what was not read", () => {
    const t = snapshotEmailText(input(), "f.html");
    expect(t).toContain("NOT READ THIS PASS: IODA");
    expect(t).toContain("- OKAS: U U U U U — no SITREP slot");
  });
});

describe("sanitizeSections", () => {
  it("keeps known keys in canonical order; junk or empty means everything", () => {
    expect(sanitizeSections(["weather", "bottom", "family"])).toEqual(["bottom", "weather"]);
    expect(sanitizeSections(null)).toEqual(ALL_SNAPSHOT_SECTIONS);
    expect(sanitizeSections([])).toEqual(ALL_SNAPSHOT_SECTIONS);
  });
});

describe("confirmEmail", () => {
  it("carries the code and escapes the sender", () => {
    const c = confirmEmail("482913", "a<b>@x.com");
    expect(c.subject).toContain("482913");
    expect(c.html).toContain("a&lt;b&gt;@x.com");
  });
});

describe("buildMime", () => {
  it("builds multipart mixed with alternative text + html and a base64 attachment", () => {
    const m = buildMime({ to: "you@work.example", subject: "DEAD daily · Mon", text: "hi", html: "<p>hi</p>", attachments: [{ filename: "a.html", contentType: "text/html", content: "<b>x</b>" }], boundarySeed: "t", date: new Date(Date.parse(AT)) });
    expect(m).toContain("To: you@work.example\r\n");
    expect(m).toContain('Content-Type: multipart/mixed; boundary="=_dead_1_t"');
    expect(m).toContain('Content-Disposition: attachment; filename="a.html"');
    expect(m).toContain(Buffer.from("<b>x</b>").toString("base64"));
    expect(m.endsWith("--=_dead_1_t--\r\n")).toBe(true);
    expect(m).toMatch(/Subject: =\?UTF-8\?B\?/);
  });
  it("refuses a header with a line break and a bad address", () => {
    expect(() => buildMime({ to: "you@work.example\r\nBcc: x@y.z", subject: "s", text: "", html: "" })).toThrow();
    expect(() => buildMime({ to: "you@work.example", subject: "s\r\nBcc: x@y.z", text: "", html: "" })).toThrow();
    expect(() => buildMime({ to: "not an address", subject: "s", text: "", html: "" })).toThrow();
  });
  it("encodes non-ASCII headers and keeps ASCII as is", () => {
    expect(encodeHeader("plain")).toBe("plain");
    expect(encodeHeader("é")).toBe("=?UTF-8?B?w6k=?=");
  });
  it("base64 lines are at most 76 characters", () => {
    const m = buildMime({ to: "a@b.co", subject: "s", text: "x".repeat(500), html: "", boundarySeed: "t" });
    const lines = m.split("\r\n").filter((l) => /^[A-Za-z0-9+/=]+$/.test(l));
    expect(lines.length).toBeGreaterThan(1);
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(76);
  });
  it("validates addresses and makes base64url", () => {
    expect(isEmailAddress("first.last@mail.mil")).toBe(true);
    expect(isEmailAddress("a b@c.com")).toBe(false);
    expect(toBase64Url("??>")).not.toMatch(/[+/=]/);
  });
});

describe("snapshotMapSvg", () => {
  const square = (lon: number, lat: number): MapFeature["geometry"] => ({ type: "Polygon", coordinates: [[[lon, lat], [lon + 2, lat], [lon + 2, lat + 2], [lon, lat + 2], [lon, lat]]] });
  const features: MapFeature[] = [
    { properties: { name: "Jordan", admin: "Jordan", a2: "JO", a3: "JOR" }, geometry: square(35, 30) },
    { properties: { name: "Brazil", admin: "Brazil", a2: "BR", a3: "BRA" }, geometry: square(-50, -10) },
  ];
  it("fits the view to the points with a minimum span", () => {
    const v = fitView([{ lat: 31, lon: 36, label: "OJAQ", kind: "field", tone: "a" }]);
    expect(v.lonMax - v.lonMin).toBeGreaterThanOrEqual(40);
    expect(v.latMax - v.latMin).toBeGreaterThanOrEqual(24);
  });
  it("tints a watched country, leaves the rest plain, and drops countries out of view", () => {
    const svg = snapshotMapSvg({ features, postures: [{ kind: "country", label: "Jordan", country: "Jordan", composite: "red" }], points: [{ lat: 31, lon: 36, label: "OJ<AQ", kind: "field", tone: "r" }] });
    expect(svg).toContain('fill="#ef4444"');
    expect(svg).not.toContain("Brazil");
    expect(svg).toContain("OJ&lt;AQ");
    expect(svg).not.toMatch(/<script/i);
  });
  it("no points → a world view", () => {
    expect(fitView([]).lonMin).toBeLessThan(-100);
  });
});
