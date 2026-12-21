// Why a headline is on Glance's Breaking & critical list (Glance redesign
// phase 4: "Nothing says why a headline is critical").
//
// PURE, client-safe, tested (tests/breakingWhy.test.ts). In order, the first
// that holds wins — the most specific reason a headline is yours:
//   1. it names a field of yours (hub / spokes / TDY)       → "your field: OJAQ"
//   2. it hits a watch term you declared                   → "watch: Hormuz"
//   3. it belongs to one of today's news threads            → "thread: CHINA WATCH"
//   4. the news curation called it critical                 → "critical: cyber"
//   5. otherwise it is simply the latest                     → "latest"
// A reason is never invented: no match is "latest", said as such.

export type WhyKind = "mine" | "watch" | "thread" | "critical" | "latest";
export interface BreakingWhy { kind: WhyKind; label: string; title: string }

export interface WhyArticle { id: string; title: string; summary?: string; category?: string }
export interface WhyContext {
  /** Today's news threads with the article ids each holds. */
  threads: { label: string; articleIds?: string[] }[];
  watch: string[];
  /** Names of your fields (labels, ICAOs) and the TDY place. */
  mine: string[];
  /** The list came from the news curation's critical call. */
  curated: boolean;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Word-bounded, any case; a short ICAO-like token must be in capitals. */
function named(text: string, term: string): boolean {
  const t = term.trim();
  if (t.length < 3) return false;
  const icao = /^[A-Z0-9]{4}$/.test(t);
  return new RegExp(`(?<![A-Za-z0-9])${esc(t)}(?![A-Za-z0-9])`, icao ? "" : "i").test(text);
}

const CATEGORY_WORD: Record<string, string> = {
  overview: "world", defense: "defense", strategic: "strategic", domestic: "domestic", space: "space", cyber: "cyber", local: "local",
};

export function breakingWhy(a: WhyArticle, ctx: WhyContext): BreakingWhy {
  const text = `${a.title} ${a.summary ?? ""}`;
  const mine = ctx.mine.find((m) => named(text, m));
  if (mine) return { kind: "mine", label: `your field: ${mine}`, title: `Names ${mine}, a field you declared or your TDY location` };
  const watch = ctx.watch.find((w) => named(text, w));
  if (watch) return { kind: "watch", label: `watch: ${watch}`, title: `Hits "${watch}" on your watchlist` };
  const th = ctx.threads.find((t) => t.articleIds?.includes(a.id));
  if (th) return { kind: "thread", label: `thread: ${th.label}`, title: `Part of today's "${th.label}" thread on News` };
  if (ctx.curated) {
    const cat = a.category ? CATEGORY_WORD[a.category] ?? a.category : null;
    return { kind: "critical", label: cat ? `critical: ${cat}` : "critical", title: "The news curation called it critical today" };
  }
  return { kind: "latest", label: "latest", title: "No curation today — the newest headlines" };
}
