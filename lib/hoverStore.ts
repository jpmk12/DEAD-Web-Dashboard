// A tiny external store for the command board's linked hover (review
// 2026-12-21). Hovering a row used to be React state on the board: every
// mouse move over the events list or the country rows re-rendered the whole
// board AND the Crisis map with its thirty layers. Now the rows write here
// and only the map's hover overlay subscribes. Client-safe, no deps.

export interface HoverState { evt: { lat: number; lon: number } | null; country: string | null }

export interface HoverStore {
  get(): HoverState;
  subscribe(fn: () => void): () => void;
  setEvt(evt: { lat: number; lon: number } | null): void;
  setCountry(country: string | null): void;
  clear(): void;
}

export function createHoverStore(): HoverStore {
  let state: HoverState = { evt: null, country: null };
  const subs = new Set<() => void>();
  const emit = (next: HoverState) => { state = next; for (const fn of subs) fn(); };
  return {
    get: () => state,
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
    setEvt(evt) {
      const cur = state.evt;
      if (cur === evt || (cur && evt && cur.lat === evt.lat && cur.lon === evt.lon)) return;
      emit({ ...state, evt });
    },
    setCountry(country) { if (state.country !== country) emit({ ...state, country }); },
    clear() { if (state.evt || state.country) emit({ evt: null, country: null }); },
  };
}
