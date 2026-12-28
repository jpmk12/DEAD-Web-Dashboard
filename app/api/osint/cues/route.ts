import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { normEmail, isOwner } from "@/lib/allowlist";
import { getCue, upsertCue, deleteCue, isCustomCueId } from "@/lib/cueStore";
import { getCueReads, resetCuesCache, diagnoseCues } from "@/lib/cuesAssemble";
import { isCueTemplate, sanitizeCueConfig, CUE_TEMPLATE_LABEL } from "@/lib/cueGrammar";
import { cueSummaryLines, cuePatterns } from "@/lib/cueWiring";

export const dynamic = "force-dynamic";

// Cue detectors — early OSINT signs read as aircraft + movement + place
// (lib/cueGrammar) on a lead → corroborated → confirmed ladder
// (lib/cueLadder). Shared and crew-maintained (any allowlisted member),
// attributed by email — the osint_themes model.
//   GET              → register + detector reads + the precursor board (202 pending on a cold start)
//   GET ?refresh=1   → re-read now
//   GET ?map=1       → the reads without evidence, for the Crisis-map layer
//   GET ?summary=1   → corroborated / confirmed lines only (Glance), bounded 3 s
//   GET ?diag=1      → owner-only tuning read: fires, refusals by reason,
//                      near misses, unknown places, author tiers
//   POST {id?, template, name?, config?, enabled?} → create / update one
//                      detector (id = a template name edits that built-in;
//                      absent = a new detector of your own on that template)
//   DELETE ?id=      → a built-in is switched off; your own is removed

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.accessToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  if (url.searchParams.get("diag") === "1") {
    if (!isOwner(session.user?.email)) return NextResponse.json({ error: "Owner only" }, { status: 403 });
    return NextResponse.json(await diagnoseCues());
  }
  if (url.searchParams.get("summary") === "1") {
    const b = await getCueReads({ maxWaitMs: 3_000 });
    const ready = b.detectors.length > 0;
    return NextResponse.json({
      lines: ready ? cueSummaryLines(b.detectors) : [],
      patterns: ready ? cuePatterns(b.detectors).map((p) => `${p.aor}: ${p.kinds.length} kinds of cue`) : [],
      observed: b.pool.answered, pending: !ready || !!b.pending, generatedAt: b.generatedAt,
    }, { status: ready ? 200 : 202 });
  }
  if (url.searchParams.get("map") === "1") {
    // The Crisis map's layer: the reads without the evidence (it draws
    // groups, not posts).
    const b = await getCueReads({ maxWaitMs: 4_000 });
    const detectors = b.detectors.map((d) => ({ ...d, groups: d.groups.map((g) => ({ ...g, hits: [] })) }));
    return NextResponse.json({ detectors, observed: b.pool.answered, pending: !b.detectors.length || !!b.pending, generatedAt: b.generatedAt }, { status: b.detectors.length ? 200 : 202 });
  }
  const body = await getCueReads({ maxWaitMs: 8_000, force: url.searchParams.get("refresh") === "1" });
  return NextResponse.json(body, { status: body.pending ? 202 : 200 });
}

export async function POST(req: Request) {
  const session = await auth();
  const email = normEmail(session?.user?.email);
  if (!session?.accessToken || !email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  const id = typeof body.id === "string" ? body.id : undefined;
  if (id && !isCueTemplate(id) && !isCustomCueId(id)) return NextResponse.json({ error: "Unknown detector id." }, { status: 422 });
  if (id && isCustomCueId(id) && !(await getCue(id))) return NextResponse.json({ error: "No such detector." }, { status: 404 });
  const template = id && isCueTemplate(id) ? id : body.template;
  if (!isCueTemplate(template)) return NextResponse.json({ error: `Template must be one of: ${Object.keys(CUE_TEMPLATE_LABEL).join(", ")}.` }, { status: 422 });
  const row = await upsertCue({
    id, template,
    name: typeof body.name === "string" ? body.name : undefined,
    config: sanitizeCueConfig(body.config),
    enabled: body.enabled === false ? false : true,
  }, email);
  if (!row) return NextResponse.json({ error: "Could not save the detector — the store did not answer." }, { status: 503 });
  resetCuesCache();
  return NextResponse.json({ ok: true, detector: row });
}

export async function DELETE(req: Request) {
  const session = await auth();
  const email = normEmail(session?.user?.email);
  if (!session?.accessToken || !email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (isCueTemplate(id)) {
    const existing = await getCue(id);
    const row = await upsertCue({ id, template: id, name: existing?.name, config: existing?.config, enabled: false }, email);
    if (!row) return NextResponse.json({ error: "Could not switch the detector off — the store did not answer." }, { status: 503 });
    resetCuesCache();
    return NextResponse.json({ ok: true, switchedOff: id });
  }
  if (!isCustomCueId(id)) return NextResponse.json({ error: "Unknown detector id." }, { status: 422 });
  const ok = await deleteCue(id);
  if (!ok) return NextResponse.json({ error: "No such detector, or the store did not answer." }, { status: 404 });
  resetCuesCache();
  return NextResponse.json({ ok: true, removed: id });
}
