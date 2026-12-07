// The newest model reads the routes already produced, kept in process so the
// daily snapshot can reuse them instead of paying for new ones (server-only,
// in memory — a restart forgets them and the snapshot says so):
//  - the Commander's Read per SITREP base (/api/sitrep/read)
//  - the day's Economic Warfare Read (/api/markets/brief)

export interface MemoSitrepRead { bluf: string[]; watch: string[]; asks: string[]; at: number }
export interface MemoMarketsRead {
  read: string;
  actors: { actor: string; level: string; call: string }[];
  fuelLogistics: string;
  fallback: boolean;
  at: number;
}

const sitrepReads = new Map<string, MemoSitrepRead>();
let marketsRead: MemoMarketsRead | null = null;

export function rememberSitrepRead(icao: string, r: { bluf: string[]; watch: string[]; asks: string[] }): void {
  sitrepReads.set(icao.toUpperCase(), { ...r, at: Date.now() });
}

/** The newest read for a base, if younger than `maxAgeMs`. */
export function peekSitrepRead(icao: string, maxAgeMs = 6 * 3_600_000): MemoSitrepRead | null {
  const r = sitrepReads.get(icao.toUpperCase());
  return r && Date.now() - r.at <= maxAgeMs ? r : null;
}

export function rememberMarketsRead(r: Omit<MemoMarketsRead, "at">): void {
  marketsRead = { ...r, at: Date.now() };
}

export function peekMarketsRead(maxAgeMs = 24 * 3_600_000): MemoMarketsRead | null {
  return marketsRead && Date.now() - marketsRead.at <= maxAgeMs ? marketsRead : null;
}
