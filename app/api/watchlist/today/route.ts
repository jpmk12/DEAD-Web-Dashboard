import { NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { auth } from "@/lib/auth";
import { normEmail } from "@/lib/allowlist";
import { getUserPrefs } from "@/lib/userPrefs";
import { getDb } from "@/lib/db";
import { getOwnSourcePool } from "@/lib/warningSensors";
import { withTimeout } from "@/lib/withTimeout";
import { isOwner } from "@/lib/allowlist";
import { termKey, hitsTerm, poolKind, spellingHint, type HitItem } from "@/lib/watchlistToday";

export const dynamic = "force-dynamic";

// "Your watchlist today" (Glance redesign phase 4). Deterministic, no model
// call, no new fetch: the trend store's `watch` series for each term (30 d)
// and the hits in the user's OWN sources over the last 24 h (the pool the
// I&W sensors and themes read, cached 60 s). The client adds the news
// articles it already holds and builds the rows (lib/watchlistToday, pure).
//
// The series is UNKNOWN when the database does not answer (`seriesLive:
// false`) and the pool when no own-source door answered (`poolLive: false`)
// — never "no hits".

const DAY = 86_400_000;
const PER_TERM = 12;
const CACHE_MS = 2 * 60_000;
const cache = new Map<string, { at: number; body: unknown }>();

export async function GET() {
  const session = await auth();
  const email = normEmail(session?.user?.email);
  if (!session?.accessToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const hit = cache.get(email);
  if (hit && Date.now() - hit.at < CACHE_MS) return NextResponse.json(hit.body);

  const prefs = await getUserPrefs(email).catch(() => null);
  const terms = Array.from(new Set((prefs?.watchlist ?? []).map((t) => t.trim()).filter((t) => t.length >= 2))).slice(0, 30);
  if (terms.length === 0) {
    const body = { terms: [], series: {}, hits: [], hints: {}, seriesLive: true, poolLive: true };
    cache.set(email, { at: Date.now(), body });
    return NextResponse.json(body);
  }

  const now = Date.now();
  const since = new Date(now - 30 * DAY).toISOString().slice(0, 10);
  const keys = terms.map(termKey);

  const seriesP = (async () => {
    const pool = await getDb();
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT date, term, count FROM signal_daily_counts WHERE kind = 'watch' AND term IN (?) AND date >= ?",
      [keys, since],
    );
    const out: Record<string, Record<string, number>> = {};
    for (const r of rows) {
      const k = String(r.term);
      (out[k] ??= {})[String(r.date)] = Number(r.count) || 0;
    }
    return out;
  })().catch(() => null);

  const [series, pool] = await Promise.all([seriesP, withTimeout(getOwnSourcePool(), 4_000)]);

  // The pool is the OWNER's own sources; a crew member's watchlist must not
  // surface the owner's newsletter subjects (personal inbox).
  const crew = !isOwner(email);
  const poolItems = (pool?.window ?? []).filter((it) => !(crew && it.source.startsWith("✉")));
  const cutoff = now - DAY;
  const weekCut = now - 7 * DAY;
  const hits: (HitItem & { term: string })[] = [];
  const hintTexts: string[] = [];
  for (const it of poolItems) {
    const t = Date.parse(it.pubDate);
    if (!Number.isFinite(t) || t < weekCut) continue;
    const text = `${it.title} ${it.summary ?? ""}`;
    hintTexts.push(it.title);
    if (t < cutoff) continue;
    for (const term of terms) {
      if (!hitsTerm(term, text)) continue;
      if (hits.filter((h) => h.term === term).length >= PER_TERM * 4) continue;
      hits.push({ term, kind: poolKind(it.source), title: it.title.slice(0, 240), link: /^https?:\/\//.test(it.link) ? it.link : "", source: it.source, pubDate: it.pubDate });
    }
  }
  // Spelling hints only for a term the series AND the pool never saw.
  const hints: Record<string, { word: string; count: number }> = {};
  for (const term of terms) {
    const s = series?.[termKey(term)];
    const seen = (s && Object.values(s).some((n) => n > 0)) || hits.some((h) => h.term === term);
    if (seen) continue;
    const h = spellingHint(term, hintTexts);
    if (h) hints[term] = h;
  }

  const body = {
    terms,
    series: series ?? {},
    hits,
    hints,
    seriesLive: series !== null,
    poolLive: !!pool && pool.answered > 0,
  };
  cache.set(email, { at: Date.now(), body });
  return NextResponse.json(body);
}
