import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getCueReads } from "@/lib/cuesAssemble";
import { getXItemsWindow } from "@/lib/xStore";
import { getSensorSeriesMany } from "@/lib/sensorStore";
import { getWarningLevelHistory } from "@/lib/warningStore";
import { activeWarningProblems } from "@/lib/warningProblems";
import { sourceRows, blindSpots, suggestHandles, scoreCues, levelUpDays } from "@/lib/cueSources";
import { CUE_BOARD_AORS } from "@/lib/cueLadder";
import type { Aor } from "@/lib/aor";
import { withTimeout } from "@/lib/withTimeout";

export const dynamic = "force-dynamic";

// OSINT › Sources › Who feeds your cues (lib/cueSources, PURE): author
// tiers with the crew's overrides, blind spots by command, handles your
// sources quote, and how each detector has done. No model call. Every read
// bounded; a dead store or pool is said, never an empty table.

export async function GET() {
  const session = await auth();
  if (!session?.accessToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await getCueReads({ maxWaitMs: 8_000 });
  if (!body.detectors.length) return NextResponse.json({ pending: true, note: body.note ?? "reading your sources" }, { status: 202 });
  const keys = body.detectors.flatMap((d) => CUE_BOARD_AORS.map((a) => `cue:${d.id.toLowerCase()}:${a.toLowerCase()}`));
  const [xs, series, history, problems] = await Promise.all([
    withTimeout(getXItemsWindow(), 6_000),
    withTimeout(getSensorSeriesMany(keys, 120), 6_000),
    withTimeout(getWarningLevelHistory(120), 6_000),
    withTimeout(activeWarningProblems(), 6_000),
  ]);
  const aorOf: Record<string, Aor | undefined> = {};
  for (const p of problems ?? []) aorOf[p.def.id] = p.geo.aor;
  const rows = sourceRows(body.tiers ?? {}, body.detectors);
  const known = new Set(Object.keys(body.tiers ?? {}));
  return NextResponse.json({
    generatedAt: body.generatedAt,
    observed: body.pool.answered,
    rows: rows.slice(0, 60),
    totals: { authors: rows.length, spotters: rows.filter((r) => r.tier === "spotter").length, aggregators: rows.filter((r) => r.tier === "aggregator").length },
    blind: blindSpots(body.detectors, body.pool.answered),
    suggestions: xs ? suggestHandles(xs.map((x) => ({ handle: x.handle, text: x.text, quoted: x.quoted ? { handle: x.quoted.handle, text: x.quoted.text } : null })), known) : null,
    scores: series ? scoreCues(body.detectors.map((d) => d.id), series, history && problems ? levelUpDays(history, aorOf) : {}) : null,
    names: Object.fromEntries(body.detectors.map((d) => [d.id, d.name])),
  });
}
