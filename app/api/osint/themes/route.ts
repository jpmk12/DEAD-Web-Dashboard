import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { normEmail } from "@/lib/allowlist";
import { listThemes, upsertTheme, deleteTheme, getTheme } from "@/lib/themeStore";
import { getThemeReads, resetThemesCache, backfillThemeSeries, clearThemeSeries } from "@/lib/themesAssemble";
import { validateThemeDraft, normalizeThemeDraft, parsePhrasesText, THEME_MAX } from "@/lib/themes";
import { resetWarningCache } from "@/lib/warningAssess";

export const dynamic = "force-dynamic";

// Declared themes — a name and a few phrases, read against the operator's
// own sources (lib/themes). Shared and crew-maintained (any allowlisted
// member), attributed by email — the mission_lines model.
//   GET                → the register + the reads (202 pending on a cold start)
//   GET ?list=1        → the register only
//   POST {name, phrases | phrasesText, exclude?, boards?, id?} → create / update
//                      one theme; a new theme or changed phrases / exclusions
//                      rebuilds its daily series from the stored pool
//                      (`backfill` in the reply says how far it reached)
// Tuning (preview, per-phrase stats, suggestions, ✓ / ✕) is /api/osint/themes/tune.
//   DELETE ?id=        → remove a theme

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.accessToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  if (url.searchParams.get("list") === "1") {
    const themes = await listThemes();
    if (themes === null) return NextResponse.json({ error: "Themes unavailable — the store did not answer.", unavailable: true }, { status: 503 });
    return NextResponse.json({ themes });
  }
  const body = await getThemeReads({ maxWaitMs: 8_000, force: url.searchParams.get("refresh") === "1" });
  if (body.pending) return NextResponse.json(body, { status: 202 });
  return NextResponse.json(body, { status: body.themes === null ? 503 : 200 });
}

export async function POST(req: Request) {
  const session = await auth();
  const email = normEmail(session?.user?.email);
  if (!session?.accessToken || !email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  const phrases = Array.isArray(body.phrases) ? body.phrases : typeof body.phrasesText === "string" ? parsePhrasesText(body.phrasesText) : [];
  const err = validateThemeDraft({ name: body.name, phrases });
  if (err) return NextResponse.json({ error: err }, { status: 422 });
  const rawId = typeof body.id === "string" ? body.id : undefined;
  // An id names an EXISTING theme; an unknown id is a new theme and goes
  // through the register cap like any other (a client-chosen id skipped it).
  const known = rawId ? await getTheme(rawId) : null;
  const id = known ? rawId : undefined;
  if (!id) {
    const existing = await listThemes();
    if (existing === null) return NextResponse.json({ error: "Could not save the theme — the store did not answer." }, { status: 503 });
    if (existing.length >= THEME_MAX) return NextResponse.json({ error: `The register holds ${THEME_MAX} themes — remove one first.` }, { status: 422 });
  }
  const exclude = Array.isArray(body.exclude) ? body.exclude : typeof body.excludeText === "string" ? parsePhrasesText(body.excludeText) : undefined;
  const before = known;
  const draft = normalizeThemeDraft({ name: body.name, phrases, boards: body.boards, exclude: exclude ?? before?.exclude ?? [] });
  const theme = await upsertTheme(draft, email, id);
  resetWarningCache();
  if (!theme) return NextResponse.json({ error: "Could not save the theme — the store did not answer." }, { status: 503 });
  resetThemesCache();
  const same = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x, i) => x.toLowerCase() === b[i]?.toLowerCase());
  const changed = !before || !same(before.phrases, theme.phrases) || !same(before.exclude, theme.exclude);
  const backfill = changed ? await backfillThemeSeries(theme) : null;
  return NextResponse.json({ theme, backfill });
}

export async function DELETE(req: Request) {
  const session = await auth();
  const email = normEmail(session?.user?.email);
  if (!session?.accessToken || !email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id")?.trim();
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  const ok = await deleteTheme(id);
  if (!ok) return NextResponse.json({ error: "Not found, or the store did not answer." }, { status: 409 });
  await clearThemeSeries(id);
  resetThemesCache();
  resetWarningCache();
  return NextResponse.json({ ok: true });
}
