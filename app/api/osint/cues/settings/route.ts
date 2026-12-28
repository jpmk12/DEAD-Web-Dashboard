import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { normEmail } from "@/lib/allowlist";
import { listRotations, upsertRotation, deleteRotation, setTierOverride, setCueFeedback, TIER_VALUES, type CueVerdict } from "@/lib/cueStore";
import { resetCuesCache } from "@/lib/cuesAssemble";
import type { AuthorTier } from "@/lib/cueGrammar";

export const dynamic = "force-dynamic";

// The crew's say on the cue detectors — shared, attributed by email (the
// osint_cues model; any allowlisted member):
//   GET                                      → your known rotations
//   POST {op:"rotation", id?, label, place, assets?, until?} → add / edit one
//   POST {op:"rotation", id, remove:true}    → remove one
//   POST {op:"tier", author, tier|null}      → set / clear an author's tier
//   POST {op:"feedback", detectorId, itemId, verdict:"right"|"wrong"|null}
// Every write drops the cue cache so the board follows at once.

export async function GET() {
  const session = await auth();
  if (!session?.accessToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const rotations = await listRotations();
  if (rotations === null) return NextResponse.json({ error: "unavailable", rotations: null }, { status: 503 });
  return NextResponse.json({ rotations });
}

export async function POST(req: Request) {
  const session = await auth();
  const email = normEmail(session?.user?.email);
  if (!session?.accessToken || !email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  try {
    if (body.op === "rotation") {
      const id = typeof body.id === "string" ? body.id : undefined;
      if (body.remove === true) {
        if (!id || !(await deleteRotation(id))) return NextResponse.json({ error: "Unknown rotation id." }, { status: 422 });
        resetCuesCache();
        return NextResponse.json({ ok: true, removed: id });
      }
      const r = await upsertRotation(body, email, id);
      if (typeof r === "string") return NextResponse.json({ error: r }, { status: 422 });
      resetCuesCache();
      return NextResponse.json({ ok: true, rotation: r });
    }
    if (body.op === "tier") {
      const author = typeof body.author === "string" ? body.author : "";
      const tier = body.tier === null ? null : (TIER_VALUES as readonly string[]).includes(String(body.tier)) ? (body.tier as AuthorTier) : undefined;
      if (!author || tier === undefined) return NextResponse.json({ error: `tier must be one of ${TIER_VALUES.join(", ")} or null.` }, { status: 422 });
      if (!(await setTierOverride(author, tier, email))) return NextResponse.json({ error: "Not an author name." }, { status: 422 });
      resetCuesCache();
      return NextResponse.json({ ok: true });
    }
    if (body.op === "feedback") {
      const detectorId = typeof body.detectorId === "string" ? body.detectorId : "";
      const itemId = typeof body.itemId === "string" ? body.itemId : "";
      const verdict = body.verdict === null ? null : body.verdict === "right" || body.verdict === "wrong" ? (body.verdict as CueVerdict) : undefined;
      if (verdict === undefined || !(await setCueFeedback(detectorId, itemId, verdict, email))) return NextResponse.json({ error: "Needs detectorId, itemId and verdict right | wrong | null." }, { status: 422 });
      resetCuesCache();
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "op must be rotation, tier or feedback." }, { status: 422 });
  } catch (e) {
    console.error("[cues/settings]", e);
    return NextResponse.json({ error: "The store did not answer — nothing was saved." }, { status: 503 });
  }
}
