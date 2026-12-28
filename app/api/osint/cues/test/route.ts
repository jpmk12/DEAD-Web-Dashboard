import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getOwnSourcePool } from "@/lib/warningSensors";
import { getOwnPlaces } from "@/lib/ownPlaces";
import { buildCueSpec, cuePlaces, explainCue, isCueTemplate, sanitizeCueConfig, CUE_TEMPLATE_LABEL } from "@/lib/cueGrammar";
import { readCueDetector } from "@/lib/cueLadder";
import { withTimeout } from "@/lib/withTimeout";

export const dynamic = "force-dynamic";

// The detector editor's live test: what this template + your additions
// would have caught in the 14-day pool — fires, refusals by reason, near
// misses, unknown places, and the groups it would show. Read-only, no
// series written, no model call. POST {template, name?, config?}.

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.accessToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !isCueTemplate(body.template)) return NextResponse.json({ error: `template must be one of: ${Object.keys(CUE_TEMPLATE_LABEL).join(", ")}.` }, { status: 422 });
  const [pool, own] = await Promise.all([withTimeout(getOwnSourcePool(), 15_000), withTimeout(getOwnPlaces(), 4_000)]);
  if (!pool || !pool.answered) return NextResponse.json({ error: "Your sources did not answer — the test is UNKNOWN, not empty.", unavailable: true }, { status: 503 });
  const now = Date.now();
  const spec = buildCueSpec(body.template, sanitizeCueConfig(body.config), typeof body.id === "string" ? body.id.slice(0, 40) : "test", typeof body.name === "string" ? body.name.slice(0, 40) : CUE_TEMPLATE_LABEL[body.template]);
  const explain = explainCue(pool.window, spec, now, cuePlaces(own ?? []));
  const read = readCueDetector(pool.window, spec, { nowMs: now, ownPlaces: own ?? [] });
  return NextResponse.json({
    items: pool.window.length,
    explain,
    state: read.state,
    groups: read.groups.slice(0, 8).map((g) => ({ key: g.key, label: g.label, state: g.state, why: g.why, aor: g.aor, authors: g.authors.length, lastMs: g.lastMs })),
    hits72: read.hits72,
    older: read.older,
  });
}
