import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { anthropic } from "@/lib/claude";
import { logCall } from "@/lib/anthropicLog";
import { normEmail } from "@/lib/allowlist";
import { getUserPrefs } from "@/lib/userPrefs";
import { isFeatureEnabled } from "@/lib/aiFeatures";
import { assembleSitrep } from "@/lib/sitrep";
import { fallbackCommanderRead, upcomingClosureLine } from "@/lib/limfac";
import { parseModelJson } from "@/lib/aiJson";
import { fieldGpsLine, prnLine } from "@/lib/gpsNotams";
import { planView } from "@/lib/opsTimeline";
import { timelineClosures } from "@/lib/sitrepSignals";
import { rememberSitrepRead } from "@/lib/readMemo";

export const dynamic = "force-dynamic";

// POST { icao } → the Commander's Read: a BLUF + watch items synthesized from
// the assembled SITREP (server-side — the payload comes from the same 10-min
// cache the pane reads, so this costs one model call, not a re-fetch fan-out).
// Gated on the chat AI feature; cached 15 min per base + status fingerprint.
//
// NEVER blank: if AI is off or the model call fails, we return a DETERMINISTIC
// read built from the mission picture (ai:false), so leadership always sees a
// BLUF. Only a failure to assemble the SITREP itself is a hard error.
const TTL = 15 * 60 * 1000;
const cache = new Map<string, { bluf: string[]; watch: string[]; asks: string[]; expires: number }>();

// Fast model for the structured BLUF — this route must return well inside the
// platform gateway timeout, and haiku completes in seconds.
const READ_MODEL = "claude-haiku-4-5";

// Reject if `p` hasn't settled within `ms` — a hard ceiling on the model call so
// a hung request can't idle the origin into a gateway 502.
function withDeadline<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`model deadline ${ms}ms exceeded`)), ms);
  });
  return Promise.race([p, deadline]).finally(() => clearTimeout(timer)) as Promise<T>;
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.accessToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const prefs = await getUserPrefs().catch(() => null);
  const aiKey = Boolean(process.env.ANTHROPIC_API_KEY);
  const featureOn = !prefs || isFeatureEnabled("chat", prefs);

  let body: { icao?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const icao = String(body.icao ?? "").trim().toUpperCase();
  const base = prefs?.sitrepBases.find((b) => b.icao === icao);
  if (!base) return NextResponse.json({ error: "Base not configured" }, { status: 404 });

  let s;
  try { s = await assembleSitrep(base); }
  catch (err) {
    console.error("sitrep read — assembly failed:", err);
    return NextResponse.json({ error: "SITREP assembly failed — see the server log" }, { status: 500 });
  }

  // AI off (no key or feature disabled) → deterministic read, never a blank card.
  if (!aiKey || !featureOn) {
    return NextResponse.json({ ...fallbackCommanderRead(s.mission, base.icao), ai: false, reason: aiKey ? "feature-off" : "no-key" });
  }
  const fingerprint = [
    s.status.wx, s.status.ops, s.status.threat, s.status.infra,
    s.mission.state, s.mission.limfacs.length, s.mission.ccir.length, s.mission.upcoming?.window ?? "-", s.ops.runwayCount,
    s.weather.tafWorst?.worst ?? "-", s.weather.icing?.level ?? "-", s.weather.crosswind?.level ?? "-", s.weather.turbulence?.level ?? "-", s.weather.outlook72?.flagged ?? "-", s.weather.timeline72?.windows.length ?? "-",
    s.ops.notamCount, s.threats.news.length, s.threats.disasters.length,
  ].join("|");
  const cacheKey = `${icao}|${fingerprint}`;
  const hit = cache.get(cacheKey);
  if (hit && hit.expires > Date.now()) return NextResponse.json({ bluf: hit.bluf, watch: hit.watch, asks: hit.asks, ai: true, cached: true });

  const lines: string[] = [];
  lines.push(`BASE: ${base.icao} — ${base.label}`);
  // Mission-impact picture leads — the read is FOR LEADERSHIP.
  const mi = s.mission;
  lines.push(`AIRFIELD MISSION CAPABILITY: ${mi.state.toUpperCase()}`);
  for (const c of mi.ccir) lines.push(`CCIR: ${c.text}`);
  for (const f of mi.functions) if (f.capability !== "fmc") lines.push(`FUNCTION ${f.label}: ${f.capability.toUpperCase()} — ${f.driver}${f.window ? ` (${f.window})` : ""}`);
  for (const l of mi.limfacs) {
    lines.push(`LIMFAC ${l.id} [${l.capability.toUpperCase()}/${l.source}] ${l.fnLabel}${l.window ? ` (${l.window})` : ""}: ${l.driver}. IMPACT: ${l.impact}${l.mitigation ? ` MITIGATION: ${l.mitigation}` : ""}${l.ask ? ` ASK: ${l.ask}` : ""}`);
  }
  const w = s.weather;
  lines.push(`WEATHER NOW: ${w.now ? `${w.now.flightCategory}, wind ${w.now.windKt ?? "?"}kt${w.now.gustKt ? `G${w.now.gustKt}` : ""}, vis ${w.now.visMi ?? "?"}mi, ceiling ${w.now.ceilingFt ?? "none"}` : "UNKNOWN"}`);
  if (w.metarRaw) lines.push(`METAR: ${w.metarRaw}`);
  if (w.tafWorst) lines.push(`TAF WORST (24h): ${w.tafWorst.worst}${w.tafWorst.fromISO ? ` from ${w.tafWorst.fromISO}` : ""}`);
  for (const a of w.alerts) lines.push(`WX ALERT: [${a.severity}${a.lifeThreatening ? "/LIFE-THREAT" : ""}] ${a.event} — ${a.headline.slice(0, 140)}`);
  for (const d of w.outlook) lines.push(`OUTLOOK ${d.date}: ${d.hiF ?? "?"}/${d.loF ?? "?"}F, precip ${d.precipPct ?? "?"}%, wind ${d.windMph ?? "?"}mph`);
  const o = s.ops;
  lines.push(`AIRFIELD: ${o.fieldClosed ? "CLOSED NOW (NOTAM)" : o.closure?.next ? `OPEN NOW — closure scheduled ${o.closure.next}` : o.closure?.indeterminate ? "OPEN? — AD closure NOTAM with an unparsed schedule" : o.limiting ? "LIMITED" : o.configured && o.live ? "OPEN" : "STATUS UNKNOWN"} · ${o.notamCount} active NOTAMs${o.capability ? ` · longest rwy ${o.capability.lengthFt}ft ${o.capability.surface} (${o.capability.cls})` : ""}`);
  // The runway count, stated: without it a model reading "RWY 01/19 CLSD"
  // supplies a second runway and calls a sole-runway field "single-runway".
  lines.push(`RUNWAYS AT FIELD: ${o.runwayCount > 0 ? `${o.runwayCount}${o.runwayCount === 1 ? " — the ONLY runway; closing it closes the field for that window" : ""}` : "UNKNOWN (OurAirports did not answer)"}`);
  if (mi.upcoming) lines.push(`NEXT RUNWAY CLOSURE (not started): ${upcomingClosureLine(mi.upcoming)}`);
  for (const g of o.groups) for (const n of g.items.slice(0, 3)) lines.push(`NOTAM [${g.label}${n.amber ? "/LIMITING" : ""}]: ${n.text.slice(0, 160)}`);
  const xo = w.crosswind;
  if (xo) {
    // The BEST runway is what limits the field — say it, then the 24-h peak.
    lines.push(`CROSSWIND NOW (best runway, advisory): ${xo.now ? `RWY ${xo.now.ident} cross ${xo.now.crossKt}kt${xo.now.gustCrossKt ? ` gust ${xo.now.gustCrossKt}` : ""}, ${xo.now.headKt >= 0 ? `head ${xo.now.headKt}` : `tail ${-xo.now.headKt}`}kt` : xo.runwaysKnown ? "wind calm/variable or no METAR" : "UNKNOWN — runway headings unavailable"}`);
    lines.push(`CROSSWIND 24H (${xo.source ?? "no forecast wind"}): ${xo.summary}`);
  } else {
    const xw = o.runwayWinds.filter((r) => r.flag !== "g");
    if (xw.length > 0) lines.push(`CROSSWIND (advisory): ${xw.map((r) => `RWY ${r.ident} cross ${r.crossKt}kt${r.gustCrossKt ? ` gust ${r.gustCrossKt}` : ""}`).join("; ")}`);
    else if (o.runwayWinds.length > 0) lines.push(`CROSSWIND: all runway ends within advisory limits (best headwind RWY ${o.runwayWinds[0].ident})`);
  }
  const ic = w.icing;
  if (ic) {
    lines.push(`ICING (field + approach to ${"10,000"} ft AGL): ${ic.level === "u" ? "UNKNOWN" : ic.level === "r" ? "OBSERVED / WARNED" : ic.level === "a" ? "EXPECTED / LIKELY" : "none indicated"} — ${ic.summary}`);
    for (const d of ic.drivers.slice(0, 5)) lines.push(`ICING [${d.source}${d.tone === "r" ? "/RED" : d.tone === "a" ? "/AMBER" : "/NOTE"}]: ${d.text.slice(0, 220)}`);
    if (ic.militaryTaf && !(ic.tafGroups ?? []).length) lines.push("TAF ICING GROUPS: military TAF — the forecaster wrote no icing group for the next 24 h");
    if (ic.freezingLevel) lines.push(`FREEZING LEVEL (model): ${ic.freezingLevel.msl} ft MSL (${ic.freezingLevel.agl} ft AGL)`);
    if (ic.sources.pirep === false) lines.push("PIREPS: AWC PIREP feed UNREACHABLE — UNKNOWN");
    else if (ic.sources.pirep && !ic.pireps.length) lines.push("PIREPS: no icing PIREPs within 60 NM in 3 h (sparse outside the U.S. — not evidence of no icing)");
  }
  const tb = w.turbulence;
  if (tb) {
    lines.push(`TURBULENCE / WIND SHEAR (field + approach): ${tb.level === "u" ? "UNKNOWN" : tb.level === "r" ? "OBSERVED / WARNED" : tb.level === "a" ? (tb.drivers.some((d) => d.tone === "a" && d.source === "PIREP") ? "REPORTED BY A PILOT" : "FORECAST") : "none indicated"} — ${tb.summary}`);
    for (const d of tb.drivers.slice(1, 4)) lines.push(`TURBULENCE [${d.source}${d.tone === "r" ? "/RED" : d.tone === "a" ? "/AMBER" : "/NOTE"}]: ${d.text.slice(0, 220)}`);
  }
  const o72 = w.outlook72;
  if (o72) lines.push(`OUTLOOK 72H (model planning-grade; TAF categories inside the TAF): ${o72.summary}`);
  // The 72-h ops timeline's limiting windows, NOTAM closures folded in (lib/opsTimeline).
  const tl72 = w.timeline72;
  if (tl72) {
    if (!tl72.live) lines.push(`LIMITING WINDOWS 72H: ${tl72.summary}`);
    else {
      const v = planView(tl72, timelineClosures(o.groups.flatMap((g) => g.items), Date.parse(s.generatedAt), 72));
      const nw = v.windows;
      for (const x of v.standing) lines.push(`STANDING LIMIT 72H (${x.hours >= tl72.hours ? "all period" : `${x.hours} of ${tl72.hours} h`}${x.proc ? `, ${x.proc === "gen" ? "generation" : "launch & recovery"}` : ""}): ${x.detail.slice(0, 240)}`);
      for (const p of ["gen", "launch"] as const) {
        const b = v.best[p][0];
        lines.push(`BEST ${p === "gen" ? "GENERATION" : "LAUNCH & RECOVERY"} WINDOW 72H: ${b ? b.text : "none of 3 h or more clear"}`);
      }
      if (!nw.length) lines.push(`LIMITING WINDOWS 72H: none time-bound — ${tl72.summary.replace(/^Next 72 h: no limiting window — /, "")}`);
      for (const x of nw.slice(0, 6)) lines.push(`LIMITING WINDOW 72H: ${x.text.slice(0, 320)}`);
    }
    if (tl72.temp.crossings.length) lines.push(`0 °C CROSSINGS (model): ${tl72.temp.crossings.slice(0, 4).map((c) => `${c.dir === "down" ? "falls below" : "rises above"} ${new Date(c.t).toISOString().slice(8, 13).replace("T", " ")}Z`).join(", ")}`);
  }
  const gn = s.spectrum?.pnt.notams;
  if (gn) {
    if (!gn.live) lines.push("GPS NOTAMS: DAIP GPS/WAAS list UNREACHABLE — UNKNOWN");
    else if (!gn.items.length) lines.push("GPS NOTAMS: none reach this field");
    for (const n of gn.items.slice(0, 4)) lines.push(`GPS NOTAM${n.amber ? " [IN EFFECT AT APPROACH LEVEL]" : ""}: ${fieldGpsLine(n).slice(0, 220)}`);
    const pl = prnLine(gn.prns);
    if (pl) lines.push(`GPS CONSTELLATION: ${pl}`);
  }
  if (o.fuel) lines.push(`FUEL NOTAMS: ${o.fuel.live ? (o.fuel.items.length ? o.fuel.items.join(" | ").slice(0, 300) : "none referencing this field") : "feed UNREACHABLE — UNKNOWN"}`);
  lines.push(`ASTRO: civil dawn ${s.astro.civilDawnZ?.slice(11, 16) ?? "—"}Z sunrise ${s.astro.sunriseZ?.slice(11, 16) ?? "—"}Z sunset ${s.astro.sunsetZ?.slice(11, 16) ?? "—"}Z civil dusk ${s.astro.civilDuskZ?.slice(11, 16) ?? "—"}Z · moon ${s.astro.moon.illumPct}% ${s.astro.moon.phaseName}`);
    if (o.center) {
    lines.push(`CENTER (${o.center.code} ARTCC): ${o.center.live ? `${o.center.count} active enroute NOTAMs` : "UNREACHABLE — UNKNOWN"}`);
    for (const n of o.center.items.slice(0, 4)) lines.push(`CENTER NOTAM${n.amber ? " [SIGNIFICANT]" : ""}: ${n.text.slice(0, 160)}`);
  }
  const inf = s.infra;
  lines.push(`INTERNET (${inf.internet.entity ?? "region"}): ${inf.internet.live ? (inf.internet.led === "g" ? "no macro degradation (IODA)" : inf.internet.series.filter((x) => (x.dropPct ?? 0) >= 50).map((x) => `${x.label} down ~${x.dropPct}%`).join(", ") || "minor variation") : "IODA UNREACHABLE — UNKNOWN"}`);
  if (inf.nas) {
    lines.push(`FAA NAS: ${inf.nas.live ? `${inf.nas.counts.groundStops} ground stops / ${inf.nas.counts.groundDelays} ground delays / ${inf.nas.counts.closures} closures nationally` : "UNREACHABLE — UNKNOWN"}`);
    for (const p of inf.nas.nearby.slice(0, 4)) lines.push(`NAS NEARBY (${p.km}km): ${p.kind === "groundStop" ? "GROUND STOP" : p.kind === "closure" ? "CLOSURE" : p.kind === "groundDelay" ? "ground delay" : "delay"} at ${p.airport} — ${p.reason}${p.detail ? ` (${p.detail})` : ""}`);
  }
  if (inf.powerNews.length > 0) lines.push(`POWER (news-derived, unverified): ${inf.powerNews.map((n) => n.title.slice(0, 100)).join(" | ")}`);
  if (inf.commsNews.length > 0) lines.push(`COMMS (news-derived, unverified): ${inf.commsNews.map((n) => n.title.slice(0, 100)).join(" | ")}`);
  if (s.threats.fp) {
    lines.push(`FORCE PROTECTION: ${s.threats.fp.composite.toUpperCase()} — ${s.threats.fp.topDriver}`);
    for (const ax of s.threats.fp.axes) if (ax.severity !== "green") lines.push(`FP AXIS ${ax.key}: ${ax.severity} — ${ax.summary.slice(0, 120)}`);
  }
  for (const d of s.threats.disasters) lines.push(`DISASTER ${d.km}km: [${d.severity}] ${d.type} — ${d.title.slice(0, 120)}`);
  for (const n of s.threats.news) lines.push(`LOCAL NEWS (${n.matched.join(",")}): ${n.title.slice(0, 140)}`);

  const prompt =
    `You are writing the leadership BLUF of a mobility squadron airfield SITREP about ${base.label} (${base.icao}). ` +
    `The audience is the commander briefing UP the chain. Frame everything as MISSION IMPACT and LIMITING FACTORS (LIMFACs), not raw data. ` +
    `Return ONLY JSON: {"bluf":["...","...","..."],"watch":["...","..."],"asks":["..."]}. ` +
    `bluf = exactly 3 short bullets: (1) the airfield mission-capability call (FMC/PMC/NMC) and whether it supports operations now and through the next 24h, naming the driving LIMFAC(s) and window; ` +
    `(2) the single greatest mission impact and the recommended action; (3) projected recovery — when the LIMFACs clear and capability is restored. ` +
    `asks = 0-3 explicit requests for leadership decision/resources, each with a deadline in Z if time-sensitive (pull from the LIMFAC ASK fields; omit if none). ` +
    `watch = 0-3 items to re-check later. Be concrete: times in Z, runway numbers, capability terms (FMC/PMC/NMC). No hedging boilerplate; if the airfield is FMC say so plainly. ` +
    `Runways: use RUNWAYS AT FIELD exactly — never say "single-runway operations" for a field with one runway (closing its only runway closes the field for that window), and never assume a second runway when the count is unknown. ` +
    `A scheduled or works closure (construction, maintenance, a recurring NOTAM schedule) is routine: state the window plainly and recommend planning movements outside it; raise an ask only when the closure is NOT routine or the field is closed NOW. ` +
    `Icing: ICING lines marked [model] are planning-grade conditions (temperature and humidity), not observed icing — say "conducive / likely", never "icing reported"; only METAR freezing precipitation, a SIGMET or a PIREP is observed or warned icing. An ICING [TAF] line quoting a military icing group is the base weather flight's own FORECAST — say "forecast", give its layer and window, and prefer it to the model where they disagree. Give the altitude band and window. ` +
    `Turbulence: a [TAF] turbulence or wind-shear line is a FORECAST — say "forecast" with its layer and window; only a SIGMET in effect or wind shear reported in the METAR is warned / observed; a civil TAF carries no turbulence groups, so do not call the air smooth from its silence. Outlook 72h: mention it only when a block is flagged, as planning-grade. ` +
    `Limiting windows 72h: these are the deterministic ops timeline (TAF in its window, model beyond, NOTAM closures folded in) — when any exist, name the first one or two with their Z window and the factor that drives them (de-ice / anti-ice, runway contamination or refreeze, IFR, crosswind, lightning holds) in the BLUF or watch; model-only factors are planning-grade, say so. ` +
    `Standing limits and best windows 72h: a STANDING LIMIT is in effect most of the period — say it once, never as a window; the BEST GENERATION and BEST LAUNCH & RECOVERY windows are the longest clear stretches for each process (generation = de-ice, refuelling, loading, maintenance on the ramp; launch & recovery = sky, runway, crosswind, icing aloft, runway / airfield NOTAMs) — when leadership is choosing when to generate, name the best window for each with its Z times; never claim a window is clear beside a standing limit without naming the limit. ` +
    `Crosswind: judge the field by the BEST runway's crosswind (CROSSWIND NOW / 24H); the bands are advisory planning numbers, never flight-manual limits; a crosswind on a contaminated (icy / freezing-precipitation) runway is the combination to call out. ` +
    `Data marked UNKNOWN means the source was unreachable — say "unknown", never assume clear or FMC.\n\n${lines.join("\n")}`;

  try {
    const modelStart = Date.now();
    // Hard-bound the model call. This route is a SINGLE non-streaming request, so
    // the platform gateway (Cloudflare → GoDaddy airo) sees no bytes until the
    // model finishes; a slow call — or the SDK's default 2 backoff retries — lets
    // the origin idle past the gateway timeout and surfaces as a 502, before our
    // catch/fallback can run. maxRetries:0 + an explicit SDK timeout + a hard
    // race deadline guarantee we return (fallback if needed) inside the window.
    // claude-haiku-4-5 keeps the structured BLUF fast (seconds, not tens).
    const resp = await withDeadline(
      anthropic.messages.create(
        { model: READ_MODEL, max_tokens: 500, messages: [{ role: "user", content: prompt }] },
        { timeout: 12_000, maxRetries: 0 },
      ),
      14_000,
    );
    logCall({ route: "sitrep_read", model: READ_MODEL, usage: resp.usage, durationMs: Date.now() - modelStart , user: normEmail(session.user?.email) }).catch(() => {});
    const textBlock = resp.content.find((b) => b.type === "text");
    const raw = textBlock?.type === "text" ? textBlock.text : "{}";
    let bluf: string[] = [];
    let watch: string[] = [];
    let asks: string[] = [];
    try {
      const p = parseModelJson(raw).value as { bluf?: unknown[]; watch?: unknown[]; asks?: unknown[] };
      bluf = Array.isArray(p.bluf) ? p.bluf.map((x) => String(x).slice(0, 300)).slice(0, 3) : [];
      watch = Array.isArray(p.watch) ? p.watch.map((x) => String(x).slice(0, 200)).slice(0, 3) : [];
      asks = Array.isArray(p.asks) ? p.asks.map((x) => String(x).slice(0, 250)).slice(0, 3) : [];
    } catch { /* fall through to empty */ }
    // Model returned nothing parseable → deterministic fallback, not a blank card.
    if (bluf.length === 0) {
      console.error("sitrep read — model returned no usable JSON:", raw.slice(0, 300));
      return NextResponse.json({ ...fallbackCommanderRead(s.mission, base.icao), ai: false, reason: "model-empty" });
    }
    // Expired reads are dropped as new ones land (review 2026-12-21: the key
    // carries a status fingerprint, so the map only ever grew).
    if (cache.size > 200) { const now = Date.now(); for (const [k, v] of cache) if (v.expires <= now) cache.delete(k); }
    cache.set(cacheKey, { bluf, watch, asks, expires: Date.now() + TTL });
    rememberSitrepRead(base.icao, { bluf, watch, asks });
    return NextResponse.json({ bluf, watch, asks, ai: true });
  } catch (err) {
    console.error("sitrep read — model call failed:", err);
    // The model is unreachable/erroring — fall back so leadership still gets a read.
    return NextResponse.json({ ...fallbackCommanderRead(s.mission, base.icao), ai: false, reason: "model-error" });
  }
}
