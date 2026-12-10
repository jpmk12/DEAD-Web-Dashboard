"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openTrackPicker, postTrack, roleBody, untrackAirfieldBody, untrackCountryBody, type TrackResponse } from "@/lib/trackClient";
import { lazyClient } from "@/lib/lazyClient";
import { takeDoor } from "@/lib/doorBuffer";
import ErrorBoundary from "@/components/ErrorBoundary";
import RoomBody from "@/components/osint/RoomBody";
import ChokepointBoard from "@/components/markets/ChokepointBoard";
import CommandAirfields from "@/components/osint/CommandAirfields";
import { Leds, Dot, Star, Untrack, Band72, LVL_CHIP, TRAJ, type EditOps } from "@/components/osint/boardBits";
import { getForceProtectionData } from "@/lib/forceProtectionClient";
import type { ForceAssessment } from "@/lib/forceProtection";
import type { CommandsBody } from "@/lib/commandsAssemble";
import type { CommandRow, CountryRow, CbBoard, FieldRow, Led } from "@/lib/commandBoard";
import EventsPanel from "@/components/osint/EventsPanel";
import type { MapEvents, MapPick } from "@/components/osint/CrisisMap";
import type { EventRow, EventScope } from "@/lib/eventGroups";
import { countryCentroid } from "@/lib/countryCentroids";
import { CHOKEPOINTS } from "@/lib/chokepoints";
import type { PrimerDoor, PrimerItem } from "@/lib/primer";
import { toggleMustTrack, SITREP_MAX, type MustTrack } from "@/lib/missionProfile";
import { AOR_LABELS, type Aor } from "@/lib/aor";
import { roomSiblings, sameRoom, findField, findCountry, fieldWorst, type RoomRef } from "@/lib/room";
import { WORLD, parseAtParam, atParam, placeFromRoomParam, placeFromRoom, placeRoom, placeFromDoor, resolvePlace, placeCrumbs, placeLevel, samePlace, upPlace, domainPlace, straitsIn, straitName, straitAor, shortcutStrip, levelBands, type Place } from "@/lib/osintPlace";
import FunctionalCommands from "./FunctionalCommands";
import { FC_LABELS, type FcDoor, type FunctionalCommand } from "@/lib/functionalCommands";
import { noteOpen } from "@/lib/noteOpenClient";
import { toast } from "@/lib/feedback";

// The OSINT command board — option A of the OSINT reorganization: the page
// reads BIG TO SMALL. ONE selection — the place (lib/osintPlace.ts) — and the
// LEVEL PANEL renders that place's page (phase 2; the room drawer is gone):
//
//   world     where to look first · your airfields (the shortcut strip) ·
//             combatant commands · domains · all airfields (folded)
//   command   the command's numbers · needs you here · I&W boards ·
//             countries · airfields · straits · events · Δ since your look
//   country / airfield / I&W board   the room body (tabs), inline
//   strait    the chokepoint read for that strait (Economy's own board)
//   domain    one functional command, open
//
// The map is a sticky column beside the panel on a wide screen (xl) and
// follows the place; at the airfield level the panel goes wide and the map
// narrows, with a swap button. The breadcrumb at the top is every level as a
// door; Esc goes up one level, ← → walk the siblings of a room or a strait.
// The place is in the URL as `?at=CENTCOM/Jordan/OJAQ` (the old
// `?room=country:Germany` still opens the same place) so ⌘K, the primer's
// doors, Glance's tiles and a pasted link all land on the same page.
//
// Mount contract: the parent keeps this hidden-mounted after first activation
// so the map does not re-fetch its ~15 sources on every pane hop; the board
// arms itself lazily on first activation (all tabs mount at app load).
//
// Every ★ is a Mission Profile write (owner) through PATCH /api/mission-profile
// — the board never keeps its own tracking state. Add / remove / hub·spoke
// go through the ONE Track door (`postTrack` → /api/track): ＋ Track… opens
// the picker prefilled; ✕ on an airfield or country row is a full untrack (a
// hub/spoke loses its role on the same write); the hub/spoke switch is op
// "role". Every write returns the server's `undo`, shown in a strip for a
// few seconds; the board reloads on `tracking:changed`.

// `lazyClient`, not `next/dynamic` (lib/lazyClient.tsx: a resolved lazy
// chunk waited for an unrelated re-render before it rendered).
const CrisisMap = lazyClient(() => import("@/components/osint/CrisisMap"), () => (
  <div className="h-[420px] bg-slate-900/60 border border-slate-800 rounded-xl animate-pulse flex items-center justify-center text-xs text-slate-600 font-mono uppercase tracking-wider">
    Loading crisis map…
  </div>
));

type Body = CommandsBody & { canEdit?: boolean };

const DEMAND_CLASS: Record<string, string> = { rise: "text-amber-300", hold: "text-slate-400", fall: "text-emerald-400" };
const TONE_RING: Record<string, string> = { red: "border-red-500/50 text-red-300", amber: "border-amber-500/50 text-amber-300", slate: "border-slate-700 text-slate-400" };
const short = (aor: Aor) => AOR_LABELS[aor].replace(/^US/, "");
const lc = (s: string) => s.trim().toLowerCase();
const AF_KEY = "commands.allAirfieldsOpen";
/** How many of your airfields the shortcut strip shows before "+N ▾". */
const STRIP_CAP = 8;

/** The URL half of the place: `?at=` (removed at the world); the old `?room=` is dropped once read. */
function writePlaceParam(p: Place) {
  try {
    const u = new URL(window.location.href);
    const at = atParam(p);
    if (at) u.searchParams.set("at", at); else u.searchParams.delete("at");
    u.searchParams.delete("room");
    window.history.replaceState(null, "", u.toString());
  } catch { /* ignore */ }
}

/** A door parked until the board lands: a partial place, or "the worst board". */
type Parked = { place: Place } | { worstBoard: true };

export default function CommandBoard({ active }: { active: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (active && !armed) setArmed(true); }, [active, armed]);

  const [data, setData] = useState<Body | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingNote, setPendingNote] = useState<string | null>(null);
  const sinceRef = useRef<number | null>(null);
  const pollTries = useRef(0);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dataRef = useRef<Body | null>(null);
  dataRef.current = data;
  // The ONE selection. The open command row, the room and the map all derive from it.
  const [place, setPlaceState] = useState<Place>(WORLD);
  const room = useMemo(() => placeRoom(place), [place]);
  const level = placeLevel(place);
  // A domain is a place too (TRANSCOM…); the map turns its layers on.
  const openFc: FunctionalCommand | null = place.leaf?.kind === "domain" ? (place.leaf.id as FunctionalCommand) : null;
  const [othersOpen, setOthersOpen] = useState(false);
  // The airfield level: the panel goes wide, the map narrows — swap flips it.
  const [mapWide, setMapWide] = useState(false);
  // Below xl the map is a strip on TOP of the panel; it can be folded away (per browser).
  const [mapFolded, setMapFolded] = useState(false);
  const [allAfOpen, setAllAfOpen] = useState(false);
  const [stripMore, setStripMore] = useState(false);
  const panelTop = useRef<HTMLElement | null>(null);
  const [mtPanel, setMtPanel] = useState(false);
  const [primerOpen, setPrimerOpen] = useState(true);
  const [mineOpen, setMineOpen] = useState(true);
  const [aiText, setAiText] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [forces, setForces] = useState<ForceAssessment[]>([]);
  const [mtBusy, setMtBusy] = useState(false);
  const [trkBusy, setTrkBusy] = useState(false);
  const [undoBar, setUndoBar] = useState<{ text: string; body: Record<string, unknown> } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const parked = useRef<Parked | null>(null);
  const [doorTick, setDoorTick] = useState(0); // bumps when a door is parked so the resolver re-runs

  useEffect(() => {
    try {
      setPrimerOpen(localStorage.getItem("commands.primerOpen") !== "0");
      setMineOpen(localStorage.getItem("commands.mineOpen") !== "0");
      setAllAfOpen(localStorage.getItem(AF_KEY) === "1");
      setMapFolded(localStorage.getItem("commands.mapFolded") === "1");
    } catch { /* ignore */ }
  }, []);
  useEffect(() => { try { localStorage.setItem("commands.primerOpen", primerOpen ? "1" : "0"); } catch { /* ignore */ } }, [primerOpen]);
  useEffect(() => { try { localStorage.setItem("commands.mineOpen", mineOpen ? "1" : "0"); } catch { /* ignore */ } }, [mineOpen]);
  useEffect(() => { try { localStorage.setItem(AF_KEY, allAfOpen ? "1" : "0"); } catch { /* ignore */ } }, [allAfOpen]);
  const toggleMapFold = () => {
    setMapFolded((v) => {
      const next = !v;
      try { localStorage.setItem("commands.mapFolded", next ? "1" : "0"); } catch { /* ignore */ }
      // Leaflet measured a hidden container as 0×0 — make it look again.
      if (!next) setTimeout(() => window.dispatchEvent(new Event("resize")), 30);
      return next;
    });
  };

  // ── Load (bounded; a 202 means the shared assembly is still cold → poll) ──
  const load = useCallback(() => {
    const qs = sinceRef.current ? `?since=${sinceRef.current}` : "";
    fetch(`/api/commands${qs}`)
      .then(async (r) => ({ status: r.status, body: (await r.json()) as Body & { error?: string } }))
      .then(({ status, body }) => {
        if (status === 401) { setError("signed out — sign in again"); return; }
        if (body.error && !body.board) { setError(body.error); return; }
        if (sinceRef.current == null && typeof body.sinceMs === "number") sinceRef.current = body.sinceMs;
        // A pending / failed reply with an EMPTY board never replaces a board
        // we already hold: the server answers a stub while it re-assembles
        // after a tracking write, and swapping it in blanked every section
        // for ten seconds (bug report 2026-10-07). Keep the picture, note
        // that it is refreshing, and let the poll bring the new one.
        const empty = !body.board?.rows?.length && !body.board?.myFields?.length;
        const held = dataRef.current;
        // The quick tier (your airfields only) never replaces a whole board we
        // already hold — it is the first answer on a cold server, not news.
        const stale = !!held && (((body.pending || body.error) && empty) || (!!body.partial && !held.partial));
        if (!stale) setData(body);
        setError(stale ? null : body.error ?? null);
        if (status === 202 || body.pending) {
          const shown = stale ? held : body;
          setPendingNote(
            shown?.partial ? "your airfields and their SITREPs are ready — assembling posture, boards, demand and events…"
            : shown && !empty ? `showing the picture from ${shown.generatedAt.slice(11, 16)}Z — refreshing…`
            : "assembling the command picture — first load takes a moment");
          if (pollTimer.current) clearTimeout(pollTimer.current);
          // 5 s between polls (the route answers in ~3 s now), for up to ~3 min.
          if (pollTries.current < 36) { pollTries.current += 1; pollTimer.current = setTimeout(load, 5_000); }
        } else { setPendingNote(null); pollTries.current = 0; }
      })
      .catch(() => setError("could not reach /api/commands"));
  }, []);
  // The 5-min refresh runs only while the pane is shown and the window is
  // visible — once armed it used to poll forever and keep the whole commands
  // gather warm for nobody (code review 2026-10-28). Returning to the pane or
  // the window catches up at once.
  const activeRef = useRef(active);
  useEffect(() => { activeRef.current = active; }, [active]);
  useEffect(() => { if (armed && active) load(); }, [armed, active, load]);
  useEffect(() => {
    if (!armed) return;
    const onVis = () => { if (document.visibilityState === "visible" && activeRef.current) load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [armed, load]);
  useEffect(() => {
    if (!armed) return;
    const id = setInterval(() => { if (activeRef.current && document.visibilityState === "visible") load(); }, 5 * 60 * 1000);
    // A Track anywhere (picker, Weather ✕, Preferences, this board) drops the
    // server's commands cache; re-read so the strip and the rows agree.
    window.addEventListener("tracking:changed", load);
    return () => {
      clearInterval(id);
      if (pollTimer.current) { clearTimeout(pollTimer.current); pollTimer.current = null; }
      window.removeEventListener("tracking:changed", load);
    };
  }, [armed, load]);

  // Force assessments (shared client cache — the map pulls the same) for the
  // country situation room, which needs the full category breakdown.
  useEffect(() => {
    if (!armed) return;
    let cancel = false;
    getForceProtectionData().then((d) => { if (!cancel) setForces(d.assessments ?? []); }).catch(() => {});
    const onChange = () => getForceProtectionData(true).then((d) => { if (!cancel) setForces(d.assessments ?? []); }).catch(() => {});
    window.addEventListener("force-locations:changed", onChange);
    return () => { cancel = true; window.removeEventListener("force-locations:changed", onChange); };
  }, [armed]);

  // ── The place: one setter for every way in ──
  const setPlace = useCallback((p: Place) => {
    setPlaceState((cur) => (samePlace(cur, p) ? cur : p));
    if (p.leaf?.kind === "field") noteOpen("base", p.leaf.id);
    else if (p.leaf?.kind === "board") noteOpen("board", p.leaf.id);
    // (a country notes itself when its dossier mounts)
    writePlaceParam(p);
  }, []);
  /** Resolve a partial place against the board when it can; keep it as given when the board cannot say. */
  const settle = useCallback((p: Place): Place => (dataRef.current ? resolvePlace(dataRef.current.board, p) ?? p : p), []);

  // ── The room: a view of the place (a field, a board, else the country) ──
  const openRoom = useCallback((ref: RoomRef) => {
    const p = placeFromRoom(ref);
    const resolved = dataRef.current ? resolvePlace(dataRef.current.board, p) : null;
    setPlace(resolved ?? { ...p, aor: place.aor });
  }, [place.aor, setPlace]);
  // Up one level (Esc, untracking the field whose page is open).
  const goUp = useCallback(() => setPlace(upPlace(place)), [place, setPlace]);
  const setOpenAor = useCallback((a: Aor | null) => setPlace(a ? { aor: a, country: null, leaf: null } : WORLD), [setPlace]);
  const setDomain = useCallback((d: FunctionalCommand | null) => setPlace(d ? domainPlace(d) : WORLD), [setPlace]);
  // A place opened before the board landed (a field with no command yet) is completed once it does.
  useEffect(() => {
    if (!data) return;
    const r = resolvePlace(data.board, place);
    if (r && !samePlace(r, place)) setPlace(r);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Doors in: a primer door, watch:focus {kind, id}, regional:select, ?at= / ?room= ──
  // A door names its deepest level; the place opens there, its command row
  // drills open behind it and is flashed.
  const go = useCallback((door: PrimerDoor) => {
    setPlace(settle(placeFromDoor(door)));
  }, [settle, setPlace]);

  useEffect(() => {
    const onFocus = (e: Event) => {
      const d = (e as CustomEvent<{ kind?: string; id?: string }>).detail;
      if (!d || (d.kind !== "sitrep" && d.kind !== "iw")) return;
      const id = typeof d.id === "string" ? d.id.trim() : "";
      parked.current = d.kind === "sitrep"
        ? { place: { aor: null, country: null, leaf: { kind: "field", id: id.toUpperCase() } } }
        : id ? { place: { aor: null, country: null, leaf: { kind: "board", id } } } : { worstBoard: true };
      setArmed(true); setDoorTick((t) => t + 1);
    };
    const onSel = (e: Event) => {
      const c = (e as CustomEvent<string>).detail;
      if (typeof c !== "string" || !c) return;
      parked.current = { place: { aor: null, country: c, leaf: null } };
      setArmed(true); setDoorTick((t) => t + 1);
    };
    window.addEventListener("watch:focus", onFocus);
    window.addEventListener("regional:select", onSel);
    // A pasted / reloaded link — ?at= first, the old ?room= second — parked like any other door.
    try {
      const qs = new URLSearchParams(window.location.search);
      const p = parseAtParam(qs.get("at")) ?? placeFromRoomParam(qs.get("room"));
      if (p) { parked.current = { place: p }; setArmed(true); }
    } catch { /* ignore */ }
    // A door fired before this board's chunk arrived (it is lazy inside the
    // OSINT tab) was parked by the shell — take the newer of the two now.
    const f = takeDoor("watch:focus"), sel = takeDoor("regional:select");
    if (f && typeof f === "object") onFocus(new CustomEvent("watch:focus", { detail: f }));
    else if (typeof sel === "string") onSel(new CustomEvent("regional:select", { detail: sel }));
    return () => { window.removeEventListener("watch:focus", onFocus); window.removeEventListener("regional:select", onSel); };
  }, []);
  useEffect(() => {
    if (!data || !parked.current) return;
    const req = parked.current;
    if ("worstBoard" in req) {
      parked.current = null;
      const worst = data.board.rows.find((r) => r.iw);
      if (worst) go({ aor: worst.aor });
      return;
    }
    const resolved = resolvePlace(data.board, req.place);
    if (resolved) {
      parked.current = null;
      setPlace(resolved);
    } else if (!data.pending && !data.partial) {
      parked.current = null;
      const named = req.place.leaf?.id || req.place.country || req.place.aor || "that place";
      toast.info(`${named} is not on the board`);
    }
  }, [data, doorTick, go, setPlace]);

  // ── Must-tracks: optimistic, owner-gated at the route ──
  const mustTrack: MustTrack = data?.mustTrack ?? { aors: [], countries: [], icaos: [] };
  const canEdit = !!data?.canEdit;
  const star = async (kind: "aor" | "country" | "icao", value: string) => {
    if (!data) return;
    if (!canEdit) { toast.info("Must-tracks are team config — the owner sets them"); return; }
    const next = toggleMustTrack(mustTrack, kind, value);
    setData({ ...data, mustTrack: next });
    setMtBusy(true);
    try {
      const r = await fetch("/api/mission-profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mustTrack: next }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || `HTTP ${r.status}`);
      window.dispatchEvent(new CustomEvent("force-locations:changed"));
      load();
    } catch (e) {
      setData((d) => (d ? { ...d, mustTrack } : d));
      toast.error(`Could not save that ★ — ${e instanceof Error ? e.message : "try again"}`);
    } finally { setMtBusy(false); }
  };

  // ── Track / untrack / role: the ONE door, with the server's undo shown briefly ──
  const showUndo = useCallback((d: TrackResponse, what: string) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    if (!d.changes?.length || !d.undo) { setUndoBar(null); return; }
    setUndoBar({ text: `${what} — ${d.changes.join(" · ")}`, body: d.undo });
    undoTimer.current = setTimeout(() => setUndoBar(null), 20_000);
  }, []);
  const track = useCallback(async (body: Record<string, unknown>, what: string) => {
    if (!data?.canEdit) { toast.info("Tracking is team config — the owner changes it"); return; }
    setTrkBusy(true);
    try {
      const d = await postTrack(body);
      if (!d.error) showUndo(d, what);
    } finally { setTrkBusy(false); }
  }, [data?.canEdit, showUndo]);
  const undoTrack = useCallback(async () => {
    if (!undoBar) return;
    const body = undoBar.body;
    setUndoBar(null);
    setTrkBusy(true);
    try {
      const d = await postTrack(body, { quiet: true });
      if (d.error) toast.error("Could not undo", d.error);
      else toast.ok("Undone", d.changes?.join(" · "));
    } finally { setTrkBusy(false); }
  }, [undoBar]);
  const setRole = (icao: string, role: "hub" | "spoke" | null) => track(roleBody(icao, role), role ? `${icao} → ${role}` : `${icao} role cleared`);
  const untrackField = (icao: string, own: "hub" | "spoke" | null) => {
    if (room?.kind === "field" && room.id === icao) goUp();
    return track(untrackAirfieldBody(icao, own), `${icao} untracked`);
  };
  const untrackCountry = (country: string) => track(untrackCountryBody(country), `${country} untracked`);
  const editOps: EditOps | null = data?.canEdit ? { busy: trkBusy, setRole, untrackField, untrackCountry } : null;

  const runRead = () => {
    setAiBusy(true); setAiText(null);
    fetch("/api/commands/read", { method: "POST" })
      .then(async (r) => ({ ok: r.ok, status: r.status, d: (await r.json().catch(() => null)) as { text?: string; disabled?: boolean; error?: string } | null }))
      .then(({ ok, status, d }) => setAiText(d?.disabled ? "AI is off (no API key or the chat feature is disabled)." : ok && d?.text ? d.text : `Read failed (HTTP ${status}${d?.error ? ` — ${d.error}` : ""}).`))
      .catch(() => setAiText("Read failed — the board may be assembling."))
      .finally(() => setAiBusy(false));
  };

  // ── Derived ──
  const rows = data?.board.rows ?? [];
  const shownRows = rows.filter((r) => !r.quiet);
  const quietRows = rows.filter((r) => r.quiet);
  const starAors = mustTrack.aors;
  const commandRowsForMap = useMemo(() => data?.board.rows ?? [], [data]);
  const iwBoardsForMap = useMemo(() => Object.values(data?.board.details ?? {}).flatMap((d) => d.boards), [data]);
  const myFieldsForMap = useMemo(() => (data?.board.myFields ?? []).flatMap((f) => {
    const p = f.posture; const o = data?.ownFields.find((x) => x.icao === f.icao);
    const lat = p?.lat ?? o?.lat; const lon = p?.lon ?? o?.lon;
    return lat != null && lon != null && !(lat === 0 && lon === 0) ? [{ icao: f.icao, label: f.label, lat, lon, worst: fieldWorst(f), role: f.role, star: f.star }] : [];
  }), [data]);
  const strip = useMemo(() => shortcutStrip(data?.board.myFields ?? [], STRIP_CAP), [data]);
  // The open airfield's position — the map's extent at the airfield level.
  // Posture or the declared own-force coordinates; none known → the map
  // falls back to the country, never a guessed point.
  const fieldId = place.leaf?.kind === "field" ? place.leaf.id : null;
  const fieldAt = useMemo(() => {
    if (!fieldId || !data) return null;
    const f = findField(data.board, fieldId);
    const o = data.ownFields.find((x) => x.icao === fieldId);
    const lat = f?.posture?.lat ?? o?.lat; const lon = f?.posture?.lon ?? o?.lon;
    return lat != null && lon != null && !(lat === 0 && lon === 0) ? { lat, lon } : null;
  }, [fieldId, data]);
  // The board's ↻ refreshes the map's feeds too.
  const [mapTick, setMapTick] = useState(0);
  const refreshAll = () => { load(); setMapTick((t) => t + 1); };
  // The map's search selects a PLACE when the board holds it: an ICAO, a
  // country, a command — else the map flies to an AMC hub by name.
  const onMapSearch = (raw: string): boolean => {
    const d = dataRef.current; if (!d) return false;
    const q = raw.trim();
    const cmd = (Object.keys(AOR_LABELS) as Aor[]).find((a) => a.toLowerCase() === q.toLowerCase() || AOR_LABELS[a].toLowerCase() === q.toLowerCase() || `us${a}`.toLowerCase() === q.toLowerCase());
    if (cmd) { setOpenAor(cmd); return true; }
    if (/^[a-z0-9]{4}$/i.test(q) && findField(d.board, q)) { openRoom({ kind: "field", id: q.toUpperCase() }); return true; }
    const c = findCountry(d.board, q);
    if (c) { openRoom({ kind: "country", id: c.country }); return true; }
    return false;
  };
  // The mobility-DEMAND read (one model call, on tap — where airlift / HADR /
  // NEO demand is emerging). It moved off the map's toolbar to the board.
  // …and the MOBILITY read (where to focus to protect your jets and crews —
  // it was the posture rail's button beside the map; phase 4 moved it here).
  // One strip, whichever read was asked last; each is one model call, on tap.
  const [readStrip, setReadStrip] = useState<{ kind: "demand" | "mobility"; text: string } | null>(null);
  const [readBusy, setReadBusy] = useState<"demand" | "mobility" | null>(null);
  const runBoardRead = (kind: "demand" | "mobility") => {
    setReadBusy(kind); setReadStrip({ kind, text: "Reading the board…" });
    fetch(kind === "demand" ? "/api/crisis-read" : "/api/force-read")
      .then(async (r) => ({ ok: r.ok, status: r.status, d: (await r.json().catch(() => null)) as { text?: string; disabled?: boolean } | null }))
      .then(({ ok, status, d }) => setReadStrip({ kind, text: d?.disabled ? "AI features are off (no API key configured)." : ok && d?.text ? d.text : `Read failed (HTTP ${status}).` }))
      .catch(() => setReadStrip({ kind, text: "Read failed — a data feed may be unavailable." }))
      .finally(() => setReadBusy(null));
  };

  // ── Events (phase 4): the map reports them, the panel lists them by place ──
  const [mapEvents, setMapEvents] = useState<MapEvents | null>(null);
  const [selEvent, setSelEvent] = useState<string | null>(null);
  const [hoverEvt, setHoverEvt] = useState<{ lat: number; lon: number } | null>(null);
  const [hoverCountry, setHoverCountry] = useState<string | null>(null);
  const [focusEvt, setFocusEvt] = useState<{ id: string; lat: number; lon: number; key: number } | null>(null);
  const focusOnMap = useCallback((r: EventRow) => { setFocusEvt({ id: r.id, lat: r.lat, lon: r.lon, key: Date.now() }); }, []);
  const hoverOnMap = useCallback((r: EventRow | null) => setHoverEvt(r ? { lat: r.lat, lon: r.lon } : null), []);
  // A row unmounts without a mouseleave when the place changes.
  const placeKeyStr = atParam(place);
  useEffect(() => { setHoverEvt(null); setHoverCountry(null); }, [placeKeyStr]);
  // Click = pick: a feature on the map opens its place — only one the board holds.
  const onMapPick = (p: MapPick): boolean => {
    const d = dataRef.current; if (!d) return false;
    if (p.kind === "strait") { const a = straitAor(p.id); if (!a) return false; setPlace({ aor: a, country: null, leaf: { kind: "strait", id: p.id } }); return true; }
    if (p.kind === "country") { const c = findCountry(d.board, p.id); if (!c) return false; openRoom({ kind: "country", id: c.country }); return true; }
    if (p.kind === "field") { if (!findField(d.board, p.id)) return false; openRoom({ kind: "field", id: p.id.toUpperCase() }); return true; }
    if (p.kind === "board") { if (!Object.values(d.board.details).some((x) => x.boards.some((b) => b.problemId === p.id))) return false; openRoom({ kind: "board", id: p.id }); return true; }
    return false;
  };
  const mapAor = place.aor;
  const airfieldLevel = level === "airfield";

  // ── Keys: Esc up one level, ← → the siblings of a room or a strait ──
  const placeRef = useRef(place);
  placeRef.current = place;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable || t.closest?.(".leaflet-container"))) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return; // a modal owns the keys
      const cur = placeRef.current;
      const d = dataRef.current;
      if (e.key === "Escape") { if (placeLevel(cur) !== "world") setPlace(upPlace(cur)); return; }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const step = e.key === "ArrowLeft" ? -1 : 1;
      const r = placeRoom(cur);
      if (r && d) {
        const sib = roomSiblings(d.board, r);
        const ix = sib.findIndex((x) => sameRoom(x, r));
        const to = ix >= 0 ? sib[ix + step] : undefined;
        if (to) openRoom(to);
      } else if (cur.leaf?.kind === "strait" && cur.aor) {
        const ids = straitsIn(cur.aor).map((x) => x.id);
        const ix = ids.indexOf(cur.leaf.id);
        const to = ix >= 0 ? ids[ix + step] : undefined;
        if (to) setPlace({ aor: cur.aor, country: null, leaf: { kind: "strait", id: to } });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, setPlace, openRoom]);

  // A new place starts at the top of its page (when the page top is scrolled away).
  const firstPlace = useRef(true);
  useEffect(() => {
    if (firstPlace.current) { firstPlace.current = false; return; }
    const el = panelTop.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
  }, [place]);
  // Leaving the airfield level puts the map back to its normal width.
  useEffect(() => { if (!airfieldLevel) setMapWide(false); }, [airfieldLevel]);
  // The map's column changed width — Leaflet measures on window resize.
  useEffect(() => {
    const id = requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    return () => cancelAnimationFrame(id);
  }, [airfieldLevel, mapWide]);

  if (!armed) return null;

  // The quick tier: My airfields and the rooms are real; the rest is assembling.
  const partial = !!data?.partial;
  const crumbs = placeCrumbs(place, {
    aor: (a) => AOR_LABELS[a],
    board: (id) => Object.values(data?.board.details ?? {}).flatMap((d) => d.boards).find((b) => b.problemId === id)?.label,
    strait: straitName,
    domain: (id) => FC_LABELS[id as FunctionalCommand],
  });
  const bands = levelBands(crumbs, data && !partial ? data.board : null, data && !partial ? data.primer : null);
  const detail = place.aor && data ? data.board.details[place.aor] ?? null : null;
  const cmdRow = place.aor ? rows.find((r) => r.aor === place.aor) ?? null : null;
  const grid = airfieldLevel
    ? (mapWide ? "xl:grid-cols-[360px_minmax(0,1fr)]" : "xl:grid-cols-[minmax(0,1fr)_360px]")
    : "xl:grid-cols-[440px_minmax(0,1fr)]"; // the design: a narrow panel, the map the rest

  const sourcesLine = data && (
    <p className="text-[9px] text-slate-600 font-mono px-1">
      as of {data.generatedAt.slice(11, 16)}Z · sources: {Object.entries(data.board.sources).map(([k, v]) => `${k}${v ? "" : " ✕"}`).join(" · ")}{data.primer.sourcesDown.length ? ` · down: ${data.primer.sourcesDown.join(", ")}` : ""} · UNKNOWN is never folded into green
    </p>
  );

  const primerRow = (it: PrimerItem, i: number) => (
    <div key={it.key} className="grid grid-cols-[26px_1fr] gap-3 items-start px-3.5 py-2 border-t border-slate-800/70 first:border-t-0">
      <span className={`w-[22px] h-[22px] rounded-md border flex items-center justify-center text-[11px] font-extrabold font-mono ${TONE_RING[it.tone]}`}>{i + 1}</span>
      <div className="min-w-0 text-[12.5px] text-slate-300 leading-snug">
        <b className="text-slate-100">{it.subject}</b> {it.text}
        <span className="flex items-center gap-2 flex-wrap mt-1">
          <button onClick={() => go(it.door)} className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border border-sky-500/40 text-sky-300 hover:bg-sky-500/10 max-w-full truncate" title="Open exactly this level">{it.doorLabel}</button>
          <span className={`text-[10px] ${it.star ? "text-amber-300" : "text-slate-500"}`}>{it.note}</span>
        </span>
      </div>
    </div>
  );

  // ── The level's events: scope by place (lib/eventGroups) ──
  const evScope: { scope: EventScope; label: string } | null = (() => {
    const lf = place.leaf;
    if (level === "world") return { scope: { kind: "world" }, label: "the world · grouped by place" };
    if (level === "command" && place.aor) return { scope: { kind: "command", aor: place.aor }, label: AOR_LABELS[place.aor] };
    if (lf?.kind === "strait") {
      const cp = CHOKEPOINTS.find((x) => x.id === lf.id);
      return cp ? { scope: { kind: "point", lat: cp.lat, lon: cp.lon, radiusKm: cp.radiusKm ?? 400 }, label: `within ${cp.radiusKm ?? 400} km of ${cp.name}` } : null;
    }
    if (lf?.kind === "board") {
      const b = iwBoardsForMap.find((x) => x.problemId === lf.id);
      return b?.bbox ? { scope: { kind: "box", ...b.bbox }, label: `inside the ${b.label} board's area` } : null;
    }
    if (lf?.kind === "field") {
      if (fieldAt) return { scope: { kind: "point", lat: fieldAt.lat, lon: fieldAt.lon, radiusKm: 600 }, label: `within 600 km of ${lf.id}` };
    }
    if (place.country) {
      const c = countryCentroid(place.country);
      return { scope: { kind: "country", country: place.country, centroid: c ? { lat: c[0], lon: c[1] } : null }, label: place.country };
    }
    return null;
  })();
  const eventsPanel = evScope && level !== "domain" ? (
    <EventsPanel
      rows={mapEvents?.rows ?? null} allDisasters={mapEvents?.allDisasters ?? []}
      scope={evScope.scope} scopeLabel={evScope.label}
      myFields={myFieldsForMap} sinceMs={data?.sinceMs ?? 0}
      fetchedAt={mapEvents?.fetchedAt ?? null} loading={mapEvents?.loading ?? true} windowNote={mapEvents?.windowNote ?? null}
      windowLabel={mapEvents?.windowLabel} showAll={mapEvents?.showAll}
      selectedId={selEvent} onFocus={focusOnMap} onHover={hoverOnMap}
      onOpenCountry={(c) => onMapPick({ kind: "country", id: c })}
      canOpenCountry={(c) => !!data && !!findCountry(data.board, c) && !(level === "country" && place.country && lc(place.country) === lc(c))}
    />
  ) : null;

  // ── World: where to look first → your airfields → commands → domains → all airfields ──
  const worldPage = (
    <>
      <section className="border border-emerald-500/30 rounded-xl bg-slate-900/40 overflow-hidden">
        <div className="px-3.5 py-2 border-b border-slate-800 flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-300">⌖ Where to look first</span>
          <span className="text-[10px] text-slate-500">ranked from the posture, boards, bases, demand and your last look · nothing paid</span>
          <span className="flex-1" />
          <button onClick={() => setPrimerOpen((v) => !v)} className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-1 rounded border border-slate-700 text-slate-400 hover:text-slate-200">{primerOpen ? "fold ▴" : "unfold ▾"}</button>
        </div>
        {!data && !error && <p className="px-3.5 py-3 text-[11px] text-slate-500">Assembling…</p>}
        {partial && <p className="px-3.5 py-3 text-[11px] text-slate-500">Ranking needs the posture, boards and demand — still assembling. Your airfields and their SITREPs are ready below.</p>}
        {data && !partial && !primerOpen && (
          <p className="px-3.5 py-2 text-[11px] text-slate-400 truncate">
            {data.primer.items.length ? `${data.primer.items.length} to look at — ${data.primer.items[0].subject} ${data.primer.items[0].text}` : data.primer.footer}
          </p>
        )}
        {data && !partial && primerOpen && (
          <>
            {data.primer.items.length === 0 && <p className="px-3.5 py-3 text-[11.5px] text-slate-400">Nothing to drill into first. {data.primer.footer}</p>}
            {data.primer.items.map(primerRow)}
            {aiText !== null && (
              <div className="px-3.5 py-2.5 border-t border-emerald-500/20 bg-emerald-500/[0.04]">
                <p className="text-[9px] font-bold uppercase tracking-wider text-emerald-400 mb-1">✦ AI read · one call, cached 15 min</p>
                <pre className="text-[12px] text-slate-300 whitespace-pre-wrap font-sans leading-relaxed">{aiText}</pre>
              </div>
            )}
            <p className="px-3.5 py-1.5 border-t border-slate-800 text-[10px] text-slate-500">{data.primer.footer}</p>
          </>
        )}
      </section>


      {/* ── Your airfields: the shortcut strip (own force + ★), worst first, scales with "+N ▾" ── */}
      {data && (data.board.myFields.length > 0 || canEdit) && (
        <section aria-label="Your airfields" className="border border-slate-800 rounded-xl bg-slate-900/40 overflow-hidden">
          <div className="px-3.5 py-2 border-b border-slate-800 flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold uppercase tracking-widest text-slate-300">✈ Your airfields</span>
            <span className="text-[10px] text-slate-500">hubs · spokes · ★ fields — worst first · a SITREP one click away</span>
            <span className="flex-1" />
            {canEdit && (
              <button onClick={() => openTrackPicker({ kind: "airfield" })} title="Track an airfield (search by ICAO, name or country); then set hub / spoke on its page" className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-1 rounded border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10">＋ Track…</button>
            )}
            <button onClick={() => setMineOpen((v) => !v)} className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-1 rounded border border-slate-700 text-slate-400 hover:text-slate-200">{mineOpen ? "fold ▴" : "unfold ▾"}</button>
          </div>
          {data.board.myFields.length === 0 && (
            <p className="px-3.5 py-3 text-[11px] text-slate-500">No own-force airfield declared. <button type="button" onClick={() => openTrackPicker({ kind: "airfield" })} className="text-emerald-400 hover:underline">＋ Track…</button> a field, then mark it <b>hub</b> or <b>spoke</b> on its page — or declare them in Preferences → Mission Profile.</p>
          )}
          {!mineOpen && data.board.myFields.length > 0 && (
            <p className="px-3.5 py-2 text-[11px] text-slate-400 flex flex-wrap gap-x-3 gap-y-1">
              {strip.shown.concat(strip.more.flatMap((g) => g.fields)).map((f) => <button key={f.icao} onClick={() => openRoom({ kind: "field", id: f.icao })} className="flex items-center gap-1.5 hover:text-sky-200"><span className="font-mono font-bold text-slate-200">{f.icao}</span>{f.sitrep ? <Leds status={f.sitrep.status} /> : <Dot sev={f.posture?.composite ?? null} />}</button>)}
            </p>
          )}
          {mineOpen && data.board.myFields.length > 0 && (
            <>
              {/* Sideways on a phone, wrapping on a wide screen. */}
              <div className="px-3.5 py-2.5 flex gap-2 overflow-x-auto sm:flex-wrap sm:overflow-visible">
                {strip.shown.map((f) => <FieldCard key={f.icao} f={f} partial={partial} onOpen={() => openRoom({ kind: "field", id: f.icao })} star={() => star("icao", f.icao)} mtBusy={mtBusy} />)}
              </div>
              {strip.moreCount > 0 && (
                <div className="border-t border-slate-800">
                  <button onClick={() => setStripMore((v) => !v)} aria-expanded={stripMore} className="w-full text-left px-3.5 py-1.5 text-[11px] text-slate-400 hover:bg-slate-800/40 flex items-center gap-2">
                    <b className="text-slate-300">+{strip.moreCount} more</b>
                    <span className="text-slate-500 truncate">{strip.more.map((g) => `${g.aor === "UNKNOWN" ? "—" : short(g.aor)} ${g.fields.length}`).join(" · ")}</span>
                    <span className="ml-auto text-[9.5px] font-bold uppercase tracking-wider">{stripMore ? "▴" : "▾"}</span>
                  </button>
                  {stripMore && strip.more.map((g) => (
                    <div key={g.aor} className="px-3.5 pb-2">
                      <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-500 mb-1">{g.aor === "UNKNOWN" ? "No command" : AOR_LABELS[g.aor]} · {g.fields.length}</p>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                        {g.fields.map((f) => <button key={f.icao} onClick={() => openRoom({ kind: "field", id: f.icao })} className="flex items-center gap-1.5 text-slate-300 hover:text-sky-200"><span className="font-mono font-bold">{f.icao}</span>{f.role && <span className="text-[8px] uppercase tracking-widest text-slate-500">{f.role}</span>}{f.sitrep ? <Leds status={f.sitrep.status} /> : <Dot sev={f.posture?.composite ?? null} />}</button>)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* ── Combatant commands: one row each; a row is the door to the command's page ── */}
      <section aria-label="Combatant commands" className="border border-slate-800 rounded-xl bg-slate-900/40 overflow-hidden">
        <div className="px-3.5 py-2 border-b border-slate-800 flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold uppercase tracking-widest text-slate-300">◆ Combatant commands</span>
          <span className="text-[10px] text-slate-500">★ must-tracks first, then worst · a row opens the command →</span>
          <span className="flex-1" />
          <button onClick={() => setMtPanel((v) => !v)} className={`text-[9.5px] font-bold uppercase tracking-wider px-2 py-1 rounded border ${mtPanel ? "border-amber-500/50 text-amber-300 bg-amber-500/10" : "border-slate-700 text-slate-400 hover:text-slate-200"}`}>★ Must-tracks {mtPanel ? "▴" : "▾"}</button>
        </div>

        {mtPanel && data && (
          <div className="px-3.5 py-2.5 border-b border-slate-800 bg-slate-950/40 text-[11px] space-y-1.5">
            <p className="text-[10px] text-slate-500">A ★ orders and pins — it never adds tracking. ★ commands sort first; ★ countries lead their command; ★ airfields take the full-SITREP slots ({SITREP_MAX}, hubs first). {canEdit ? "Saved to the Mission Profile." : "Owner-set team config — read-only for crew."}</p>
            <div className="flex flex-wrap items-center gap-1.5"><span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 w-20">Commands</span>
              {rows.map((r) => <button key={r.aor} onClick={() => star("aor", r.aor)} disabled={mtBusy} className={`text-[10px] font-mono rounded px-1.5 py-0.5 border ${r.star ? "border-amber-500/50 text-amber-300 bg-amber-500/10" : "border-slate-700 text-slate-400 hover:text-slate-200"}`}>{r.star ? "★" : "☆"} {r.aor}</button>)}
            </div>
            <div className="flex flex-wrap items-center gap-1.5"><span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 w-20">Countries</span>
              {mustTrack.countries.length === 0 && <span className="text-slate-600">none — ★ a country on its command page</span>}
              {mustTrack.countries.map((c) => <button key={c} onClick={() => star("country", c)} disabled={mtBusy} className="text-[10px] rounded px-1.5 py-0.5 border border-amber-500/50 text-amber-300 bg-amber-500/10">★ {c}</button>)}
            </div>
            <div className="flex flex-wrap items-center gap-1.5"><span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 w-20">Airfields</span>
              {mustTrack.icaos.length === 0 && <span className="text-slate-600">none — ★ an airfield on its page</span>}
              {mustTrack.icaos.map((i) => <button key={i} onClick={() => star("icao", i)} disabled={mtBusy} className="text-[10px] font-mono rounded px-1.5 py-0.5 border border-amber-500/50 text-amber-300 bg-amber-500/10">★ {i}</button>)}
            </div>
          </div>
        )}

        {(partial || (!data && !error)) && <p className="px-3.5 py-4 text-[11px] text-slate-500">Assembling the command picture…{partial ? " (posture, boards, demand and events — your airfields are ready above)" : ""}</p>}
        {data && !partial && shownRows.length === 0 && quietRows.length === rows.length && (
          <p className="px-3.5 py-4 text-[11.5px] text-slate-400">Nothing is watched yet. Declare a hub, spokes and an AOI in <b>Preferences → Mission Profile</b>, or <button type="button" onClick={() => openTrackPicker()} className="text-emerald-400 hover:underline">track a country or airfield</button>, and the commands fill in. {quietRows.length} commands are quiet — absence of signal, not evidence of calm.</p>
        )}
        {data && !partial && shownRows.map((r) => <CommandRowLink key={r.aor} row={r} onOpen={() => setOpenAor(r.aor)} star={star} mtBusy={mtBusy} />)}
        {data && !partial && quietRows.length > 0 && (
          <div className="border-t border-slate-800">
            <button onClick={() => setOthersOpen((v) => !v)} aria-expanded={othersOpen} className="w-full text-left px-3.5 py-2 flex items-center gap-2 text-[11px] text-slate-400 hover:bg-slate-800/40">
              <b className="text-slate-300">{quietRows.length} other command{quietRows.length === 1 ? "" : "s"}</b>
              <span className="text-slate-500 truncate">{quietRows.map((q) => `${q.aor} — ${q.why}`).join(" · ")}</span>
              <span className="ml-auto text-[9.5px] font-bold uppercase tracking-wider">{othersOpen ? "hide ▴" : "show ▾"}</span>
            </button>
            {othersOpen && quietRows.map((r) => <CommandRowLink key={r.aor} row={r} onOpen={() => setOpenAor(r.aor)} star={star} mtBusy={mtBusy} />)}
          </div>
        )}
      </section>

      {/* ── Domains: functional commands — a WHAT, beside the places ── */}
      {data && (
        <FunctionalCommands rows={data.functional} open={null} onOpen={setDomain} onDoor={fcDoor} />
      )}

      {/* ── Every tracked airfield, folded: the full register ── */}
      {data && (
        <section className="border border-slate-800 rounded-xl bg-slate-900/40 overflow-hidden">
          <button onClick={() => setAllAfOpen((v) => !v)} aria-expanded={allAfOpen} className="w-full text-left px-3.5 py-2 flex items-center gap-2 hover:bg-slate-800/40">
            <span className="text-xs font-bold uppercase tracking-widest text-slate-300">✈ All airfields</span>
            <span className="text-[10px] text-slate-500">every tracked field by command — the register</span>
            <span className="ml-auto text-[9.5px] font-bold uppercase tracking-wider text-slate-400">{allAfOpen ? "fold ▴" : "unfold ▾"}</span>
          </button>
          {allAfOpen && <div className="border-t border-slate-800"><CommandAirfields board={data.board} room={room} onOpen={openRoom} star={star} mtBusy={mtBusy} edit={editOps} canEdit={canEdit} partial={partial} /></div>}
        </section>
      )}

      {data && !partial && sourcesLine}
    </>
  );

  // ── Command: its numbers → what needs you here → boards → countries → airfields → straits → events ──
  const cmdAor = place.aor;
  const needsHere = data && cmdAor ? data.primer.items.filter((it) => it.door.aor === cmdAor) : [];
  const straits = cmdAor ? straitsIn(cmdAor) : [];
  const commandPage = cmdAor && (
    <>
      <CommandHeader aor={cmdAor} row={cmdRow} partial={partial || !data} star={star} mtBusy={mtBusy} />
      {data && !partial && (
        <section aria-label="Needs you here" className="border border-emerald-500/30 rounded-xl bg-slate-900/40 overflow-hidden">
          <div className="px-3.5 py-2 border-b border-slate-800 flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold uppercase tracking-widest text-emerald-300">⌖ Needs you here</span>
            <span className="text-[10px] text-slate-500">the world list, this command only — in the same order</span>
          </div>
          {needsHere.length ? needsHere.map(primerRow) : <p className="px-3.5 py-2.5 text-[11px] text-slate-500">Nothing in {AOR_LABELS[cmdAor]} made the world list this pass — absence of signal, not evidence of calm.</p>}
        </section>
      )}
      {!data || partial ? (
        <p className="text-[11px] text-slate-500 px-1">Assembling the command picture — posture, boards and events for {AOR_LABELS[cmdAor]} arrive in a moment.</p>
      ) : (
        <>
          {detail && detail.boards.length > 0 && (
            <section aria-label="I&W boards" className="space-y-2">
              <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-slate-500 px-1">I&amp;W boards · {detail.boards.length}</p>
              <div className="flex flex-wrap gap-2">
                {detail.boards.map((b: CbBoard) => (
                  <button key={b.problemId} id={`cb-board-${b.problemId}`} onClick={() => openRoom({ kind: "board", id: b.problemId })}
                    className={`text-left rounded-xl border px-3 py-2 min-w-[220px] flex-1 max-w-[460px] bg-slate-900/40 hover:bg-slate-800/40 transition-colors ${b.level === "alert" ? "border-red-500/50" : b.level === "warning" ? "border-orange-500/50" : b.level === "watch" ? "border-amber-500/40" : "border-slate-800"}`}>
                    <div className="flex items-center gap-2">
                      <span className="text-[12.5px] font-bold text-slate-100 truncate">{b.label}</span>
                      <span className={`ml-auto text-[9px] font-bold uppercase tracking-widest border rounded px-1.5 py-0.5 ${LVL_CHIP[b.level]}`}>{b.level}</span>
                      <span className="text-[10px] font-mono text-amber-300">{b.anomaly >= 0 ? "+" : "−"}{Math.abs(b.anomaly).toFixed(2)} {TRAJ[b.trajectory]}</span>
                      <span className="text-[10px] text-slate-600">→</span>
                    </div>
                    <p className="text-[10.5px] text-slate-500 mt-0.5 truncate">{b.learning ? "learning mode — baseline forming" : b.drivers[0] ?? "no active drivers"}</p>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section aria-label="Countries" className="border border-slate-800 rounded-xl bg-slate-900/40 overflow-hidden" style={{ containerType: "inline-size", containerName: "panel" }}>
            <div className="px-3.5 py-2 border-b border-slate-800 flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-widest text-slate-300">◉ Countries · {detail?.countries.length ?? 0}</span>
              <span className="text-[10px] text-slate-500">★ first, then worst · a row opens the country →</span>
              <span className="flex-1" />
              {editOps && <button type="button" onClick={() => openTrackPicker({ kind: "country" })} className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-1 rounded border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10">＋ Track a country</button>}
            </div>
            {!detail?.countries.length && <p className="px-3.5 py-3 text-[11px] text-slate-500">Nothing watched in {AOR_LABELS[cmdAor]}. <button type="button" onClick={() => openTrackPicker()} className="text-emerald-400 hover:underline">Track a country or an airfield</button>, or ★ one from the Must-tracks panel.</p>}
            {detail?.countries.map((c: CountryRow) => <CountryRowView key={c.country} c={c} openRoom={openRoom} star={star} mtBusy={mtBusy} edit={editOps} onHover={setHoverCountry} />)}
          </section>

          <CommandAirfields board={data.board} room={room} onOpen={openRoom} star={star} mtBusy={mtBusy} edit={editOps} canEdit={canEdit} partial={partial} aor={cmdAor} />

          <section aria-label="Straits" className="border border-slate-800 rounded-xl bg-slate-900/40 overflow-hidden">
            <div className="px-3.5 py-2 border-b border-slate-800 flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-widest text-slate-300">⚓ Straits · {straits.length}</span>
              <span className="text-[10px] text-slate-500">graded interdiction read · UKMTO · MARAD · AIS transits</span>
            </div>
            {straits.length === 0 ? <p className="px-3.5 py-2.5 text-[11px] text-slate-500">No strait on the chokepoint read lies in {AOR_LABELS[cmdAor]}.</p> : (
              <div className="px-3.5 py-2.5 flex flex-wrap gap-2">
                {straits.map((x) => <button key={x.id} onClick={() => setPlace({ aor: cmdAor, country: null, leaf: { kind: "strait", id: x.id } })} className="text-[11.5px] rounded-lg border border-slate-700 px-2.5 py-1 text-slate-200 hover:border-sky-400 hover:text-sky-200">{x.name} <span className="text-slate-500">→</span></button>)}
              </div>
            )}
          </section>

          {eventsPanel}

          {detail && detail.deltas.length > 0 && (
            <p className="text-[10px] text-slate-500 font-mono px-1">Δ since your last look: {detail.deltas.map((d) => `${d.label}${d.axis ? ` ${d.axis}` : ""} ${d.from ?? "—"}→${d.to}`).join(" · ")}</p>
          )}
        </>
      )}
    </>
  );

  // ── Domain: one functional command, open ──
  const domainPage = openFc && (
    data ? <FunctionalCommands rows={data.functional ? data.functional.filter((r) => r.cmd === openFc) : null} open={openFc} onOpen={(d) => setDomain(d)} onDoor={fcDoor} />
      : <p className="text-[11px] text-slate-500 px-1">Assembling the domain picture…</p>
  );

  const page = level === "world" ? <>{worldPage}{eventsPanel}</>
    : level === "command" ? commandPage
    : level === "domain" ? domainPage
    : place.leaf?.kind === "strait" ? <><ChokepointBoard active={active} focusId={place.leaf.id} />{eventsPanel}</>
    : room && data ? <><RoomBody room={room} board={data.board} forces={forces} active={active} onOpen={openRoom} star={star} mtBusy={mtBusy} edit={editOps} />{eventsPanel}</>
    : <p className="text-[11px] text-slate-500 px-1">Assembling…</p>;

  return (
    <div className="space-y-3">
      {error && <div className="text-[11px] text-red-300 font-mono border border-red-500/40 bg-red-500/10 rounded-lg px-3 py-2">Command board: {error}</div>}
      {pendingNote && !error && <div className="text-[10px] text-slate-500 font-mono px-1">{pendingNote}</div>}

      {/* ── Where you are: the one selection, written as a breadcrumb ── */}
      <nav ref={panelTop} aria-label="Where you are on the OSINT board" className="flex items-center gap-2 flex-wrap rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-1.5 scroll-mt-2">
        <ol className="flex items-center gap-1 flex-wrap min-w-0 text-[12px]">
          {crumbs.map((c, i) => {
            const cur = i === crumbs.length - 1;
            return (
              <li key={`${c.level}-${i}`} className="flex items-center gap-1 min-w-0">
                {i > 0 && <span aria-hidden className="text-slate-600">›</span>}
                <button onClick={() => setPlace(c.place)} aria-current={cur ? "location" : undefined} disabled={cur}
                  title={cur ? `You are here — the ${c.level}` : `Back to the ${c.level}`}
                  className={`truncate max-w-[220px] rounded-md px-1.5 py-0.5 ${cur ? "bg-slate-800 text-slate-100 font-bold cursor-default" : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/60"} ${c.level === "airfield" ? "font-mono" : ""}`}>
                  {i === 0 ? "◉ " : ""}{c.label}
                </button>
              </li>
            );
          })}
        </ol>
        {level !== "world" && <span className="hidden sm:inline text-[9.5px] text-slate-600">Esc ↑ a level</span>}
        <span className="flex-1" />
        {data && <span className="text-[9.5px] font-mono text-slate-500">as of {data.generatedAt.slice(11, 16)}Z</span>}
        {(level === "world" || level === "command") && (
          <button onClick={() => runBoardRead("demand")} disabled={!!readBusy} title="Mobility-DEMAND read — one model call, on tap: where airlift / HADR / NEO demand is emerging" className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-1 rounded border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50">{readBusy === "demand" ? "Reading…" : "✦ Demand read"}</button>
        )}
        {(level === "world" || level === "command" || level === "country") && (
          <button onClick={() => runBoardRead("mobility")} disabled={!!readBusy} title="Mobility read — one model call, on tap: where to focus to protect your jets and crews across the watched bases and countries" className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-1 rounded border border-violet-500/40 text-violet-200 hover:bg-violet-500/10 disabled:opacity-50">{readBusy === "mobility" ? "Reading…" : "✦ Mobility read"}</button>
        )}
        <button onClick={refreshAll} title="Refresh the board and the map's feeds" aria-label="Refresh the board" className="text-[11px] text-slate-500 hover:text-slate-300 border border-slate-700 hover:border-slate-500 rounded-md px-2 py-0.5">↻</button>
        {airfieldLevel && (
          <button onClick={() => setMapWide((v) => !v)} title={mapWide ? "Make the SITREP wide again" : "Make the map wide (the SITREP narrows)"} className="hidden xl:inline-block text-[9.5px] font-bold uppercase tracking-wider px-2 py-1 rounded border border-slate-700 text-slate-400 hover:text-slate-200">⇄ {mapWide ? "wide SITREP" : "wide map"}</button>
        )}
        {level === "world" && (
          <button onClick={() => { setPrimerOpen(true); runRead(); }} disabled={aiBusy} className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-1 rounded border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50" title="One model call, on tap, over the deterministic board + primer">{aiBusy ? "Reading…" : "✦ Read this world"}</button>
        )}
      </nav>

      {readStrip && (
        <div className={`${readStrip.kind === "demand" ? "bg-emerald-500/[0.06] border-emerald-500/30" : "bg-violet-500/[0.06] border-violet-500/30"} border rounded-md px-3 py-2 text-[12px] text-slate-200 leading-relaxed flex items-start gap-2`} data-board-read={readStrip.kind}>
          <span className={`${readStrip.kind === "demand" ? "text-emerald-400" : "text-violet-300"} text-[10px] font-bold uppercase tracking-widest flex-shrink-0 mt-0.5`}>{readStrip.kind === "demand" ? <>Mobility<br />demand</> : <>Mobility<br />read</>}</span>
          <p className="flex-1 min-w-0 whitespace-pre-line">{readStrip.text}</p>
          <button onClick={() => setReadStrip(null)} aria-label="Dismiss the read" className="text-slate-500 hover:text-slate-300 flex-shrink-0">✕</button>
        </div>
      )}

      {/* ── Undo strip: the last tracking write, reversible for 20 s ── */}
      {undoBar && (
        <div className="flex items-center gap-3 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-[11px] text-sky-100">
          <span className="min-w-0 truncate" title={undoBar.text}>{undoBar.text}</span>
          <span className="flex-1" />
          <button onClick={undoTrack} disabled={trkBusy} className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border border-sky-400/60 text-sky-200 hover:bg-sky-500/20 disabled:opacity-50 whitespace-nowrap">↶ Undo</button>
          <button onClick={() => setUndoBar(null)} aria-label="Dismiss" className="text-slate-500 hover:text-slate-300 text-[11px]">✕</button>
        </div>
      )}

      {/* ── The level panel beside the map (a sticky column on a wide screen;
          below xl the map is a strip ON TOP and the panel follows it) ── */}
      <div className={`flex flex-col gap-4 xl:grid xl:items-start ${grid}`}>
        <div className="min-w-0 space-y-4 order-2 xl:order-none" data-level={level}>
          {bands.length > 0 && (
            <div className="xl:hidden space-y-1" aria-label="The levels above" data-level-bands>
              {bands.map((b) => (
                <button key={b.level} onClick={() => setPlace(b.place)} title={`Back to ${b.label}`}
                  className={`w-full grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2.5 items-center rounded-lg border bg-slate-900/40 px-3 py-1.5 text-left hover:bg-slate-800/40 ${BAND_BORDER[b.tone ?? "n"]}`}>
                  <span className="text-[10.5px] font-bold text-sky-300 whitespace-nowrap">{b.level === "world" ? "◉ " : ""}{b.label}</span>
                  <span className="text-[11.5px] text-slate-400 truncate">{b.text}</span>
                  <span aria-hidden className="text-slate-600 text-[11px]">↑</span>
                </button>
              ))}
            </div>
          )}
          {page}
        </div>
        <div className="min-w-0 space-y-1.5 order-1 xl:order-none xl:sticky xl:top-2 xl:max-h-[calc(100dvh-1rem)] xl:overflow-y-auto xl:pr-1">
          <div className="flex items-center gap-2">
            <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-600">Picture{mapAor ? ` — following ${short(mapAor)}` : openFc ? ` — ${FC_LABELS[openFc]} layers on` : " — the world"}</p>
            <span className="flex-1" />
            <button onClick={toggleMapFold} aria-expanded={!mapFolded} data-map-fold className="xl:hidden text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border border-slate-700 text-slate-400 hover:text-slate-200">{mapFolded ? "show map ▾" : "hide map ▴"}</button>
          </div>
          <div className={mapFolded ? "hidden xl:block" : ""}>
          <ErrorBoundary label="Crisis map" minHeight="300px">
            <CrisisMap column place={place} onEvents={setMapEvents} onPick={onMapPick} focusEvent={focusEvt} hoverEvent={hoverEvt} hoverCountry={hoverCountry} onSelectEvent={setSelEvent} fieldAt={fieldAt} refreshTick={mapTick} onSearch={onMapSearch} boardAor={mapAor} onPickAor={setOpenAor} domain={openFc} starAors={starAors} myFields={myFieldsForMap} sinceMs={data?.sinceMs ?? 0} active={active} commandRows={commandRowsForMap} onOpenRoom={openRoom} iwBoards={iwBoardsForMap} />
          </ErrorBoundary>
          </div>
        </div>
      </div>
    </div>
  );

  function fcDoor(d: FcDoor) {
    if (d.kind === "board" || d.kind === "field" || d.kind === "country") openRoom({ kind: d.kind, id: d.id });
    else window.dispatchEvent(new CustomEvent("app:navigate", { detail: d.tab }));
  }
}

// ── The world list's command row: one line of numbers and its why; the row is a door ──

function CommandRowLink({ row: r, onOpen, star, mtBusy }: {
  row: CommandRow; onOpen: () => void; star: (k: "aor" | "country" | "icao", v: string) => void; mtBusy: boolean;
}) {
  const tone = rowTone(r);
  return (
    <div id={`cb-cmd-${r.aor}`} className={`border-t border-slate-800 ${r.star ? "border-l-2 border-l-amber-400/70" : "border-l-2 border-l-transparent"}`}>
      <button onClick={onOpen} title={`Open ${AOR_LABELS[r.aor]}`} className="w-full text-left grid grid-cols-[22px_minmax(0,1fr)_16px] gap-x-2.5 gap-y-1 items-start px-3.5 py-2.5 hover:bg-slate-800/30">
        <Star on={r.star} label={r.aor} onClick={() => star("aor", r.aor)} disabled={mtBusy} />
        <span className="min-w-0">
          <span className="flex items-center gap-2 flex-wrap">
            <span className="text-[13.5px] font-extrabold tracking-wide text-slate-100">{AOR_LABELS[r.aor]}</span>
            {r.iw ? <span className={`text-[8.5px] font-bold uppercase tracking-widest border rounded px-1.5 py-px ${LVL_CHIP[r.iw.level]}`} title={`I&W: ${r.iw.worstLabel}`}>{r.iw.level}{r.iw.learning ? " · learning" : ""}</span> : <span className="text-[9px] text-slate-600 italic">no board</span>}
            <PostureDots p={r.posture} />
            {r.demand && <span className={`text-[9.5px] font-extrabold uppercase tracking-widest ${DEMAND_CLASS[r.demand.direction]}`} title={`7-day demand ${r.demand.direction} · ${r.demand.confidence}`}>demand {r.demand.direction}</span>}
            {r.events.total > 0 && <span className="text-[9.5px] font-mono text-slate-400">{r.events.kinetic} ✸ · {r.events.neo} NEO · {r.events.disaster} ●{r.events.fresh ? ` · ${r.events.fresh} new` : ""}</span>}
            {(r.delta.worse > 0 || r.delta.better > 0) && <span className="text-[9.5px] font-mono"><span className={r.delta.worse ? "text-red-300" : "text-slate-500"}>{r.delta.worse}▲</span> <span className={r.delta.better ? "text-emerald-300" : "text-slate-500"}>{r.delta.better}▼</span></span>}
          </span>
          <span className={`block text-[10.5px] leading-snug mt-0.5 ${tone === "red" ? "text-red-300/90" : tone === "amber" ? "text-amber-300/90" : "text-slate-500"}`}>{r.why}</span>
        </span>
        <span className="text-slate-600 text-[11px] justify-self-end">→</span>
      </button>
    </div>
  );
}

function rowTone(r: CommandRow): "red" | "amber" | null {
  return r.posture.worst === "red" || r.iw?.level === "alert" || r.bases.worst === "r" ? "red"
    : r.posture.worst === "amber" || r.iw?.level === "warning" || r.iw?.level === "watch" || r.bases.worst === "a" ? "amber" : null;
}

function PostureDots({ p }: { p: CommandRow["posture"] }) {
  return (
    <span className="flex gap-0.5 items-center" title={p.watched ? `${p.red} red · ${p.amber} amber · ${p.unknown} UNKNOWN · ${p.green} green${p.escalated ? ` · ${p.escalated} escalated` : ""}` : "nothing in the posture watch"}>
      {Array.from({ length: p.red }).map((_, i) => <span key={`r${i}`} className="w-2 h-2 rounded-full bg-red-500" />)}
      {Array.from({ length: p.amber }).map((_, i) => <span key={`a${i}`} className="w-2 h-2 rounded-full bg-amber-400" />)}
      {Array.from({ length: p.unknown }).map((_, i) => <span key={`u${i}`} className="w-2 h-2 rounded-full bg-slate-600" />)}
      {Array.from({ length: Math.min(p.green, 6) }).map((_, i) => <span key={`g${i}`} className="w-2 h-2 rounded-full bg-emerald-500" />)}
      {p.watched === 0 && <span className="w-2 h-2 rounded-full border border-slate-700" />}
    </span>
  );
}

// ── The command page's header: the numbers the world row carried, spelled out ──

function CommandHeader({ aor, row: r, partial, star, mtBusy }: {
  aor: Aor; row: CommandRow | null; partial: boolean; star: (k: "aor" | "country" | "icao", v: string) => void; mtBusy: boolean;
}) {
  const tone = r ? rowTone(r) : null;
  const tile = "rounded-lg border border-slate-800 bg-slate-950/40 px-2.5 py-1.5 min-w-0";
  const lab = "block text-[8.5px] font-bold uppercase tracking-[0.14em] text-slate-500";
  return (
    <section aria-label={`${AOR_LABELS[aor]} — the command`} className={`border rounded-xl bg-slate-900/40 overflow-hidden ${tone === "red" ? "border-red-500/40" : tone === "amber" ? "border-amber-500/30" : "border-slate-800"}`}>
      <div className="px-3.5 pt-2.5 pb-2 flex items-center gap-2.5 flex-wrap">
        <Star on={!!r?.star} label={aor} onClick={() => star("aor", aor)} disabled={mtBusy} />
        <h3 className="text-[19px] font-extrabold text-slate-50 leading-tight">{AOR_LABELS[aor]}</h3>
        {r && <span className={`text-[11px] leading-snug ${tone === "red" ? "text-red-300" : tone === "amber" ? "text-amber-300" : "text-slate-400"}`}>{r.why}</span>}
      </div>
      {partial || !r ? <p className="px-3.5 pb-3 text-[11px] text-slate-500">{partial ? "Assembling the command's numbers…" : "This command is not on the board this pass."}</p> : (
        <div className="px-3.5 pb-3 grid grid-cols-2 sm:grid-cols-3 gap-2">
          <span className={tile}><span className={lab}>I&amp;W</span>
            {r.iw ? <span className="flex items-center gap-1.5 flex-wrap"><span className={`text-[9px] font-bold uppercase tracking-widest border rounded px-1.5 py-px ${LVL_CHIP[r.iw.level]}`}>{r.iw.level}</span><span className="text-[10px] font-mono text-slate-400">{r.iw.anomaly >= 0 ? "+" : "−"}{Math.abs(r.iw.anomaly).toFixed(2)} {TRAJ[r.iw.trajectory]} · {r.iw.boards} board{r.iw.boards === 1 ? "" : "s"}{r.iw.learning ? " · learning" : ""}</span></span> : <span className="text-[10.5px] text-slate-600 italic">no board declared</span>}
          </span>
          <span className={tile}><span className={lab}>Posture</span>
            <span className="flex items-center gap-1.5 flex-wrap"><PostureDots p={r.posture} /><span className="text-[10px] font-mono text-slate-400">{r.posture.watched ? `${r.posture.red} red · ${r.posture.amber} amber${r.posture.unknown ? ` · ${r.posture.unknown} UNKNOWN` : ""}${r.posture.escalated ? ` · ${r.posture.escalated} ▲` : ""}` : "none watched"}</span></span>
          </span>
          <span className={tile}><span className={lab}>Bases</span>
            {r.bases.count ? <span className="flex items-center gap-1.5 flex-wrap"><span className="flex gap-0.5">{Array.from({ length: r.bases.count }).map((_, i) => <span key={i} className={`w-2 h-2 rounded-full ${i < r.bases.red ? "bg-red-500" : i < r.bases.red + r.bases.amber ? "bg-amber-400" : "bg-emerald-500"}`} />)}</span><span className="text-[10px] font-mono text-slate-400">{r.bases.count} · {r.bases.worse ? `${r.bases.worse} worse than yesterday` : "steady"}</span></span> : <span className="text-[10.5px] text-slate-600 italic">no SITREP base</span>}
          </span>
          <span className={tile}><span className={lab}>Demand · 7 d</span>
            {r.demand ? <span className="flex items-baseline gap-1.5"><span className={`text-[11px] font-extrabold uppercase tracking-widest ${DEMAND_CLASS[r.demand.direction]}`}>{r.demand.direction}</span><span className="text-[10px] font-mono text-slate-500">{r.demand.score >= 0 ? "+" : ""}{r.demand.score} · {r.demand.confidence}</span></span> : <span className="text-[10.5px] text-slate-600 italic">—</span>}
          </span>
          <span className={tile}><span className={lab}>Events</span>
            <span className="text-[10.5px] font-mono text-slate-300">{r.events.total ? `${r.events.kinetic} ✸ · ${r.events.neo} NEO · ${r.events.disaster} ●` : "none significant"}{r.events.fresh ? <span className="text-slate-500"> · {r.events.fresh} new</span> : null}</span>
          </span>
          <span className={tile}><span className={lab}>Δ since your look</span>
            <span className="text-[10.5px] font-mono"><span className={r.delta.worse ? "text-red-300 font-bold" : "text-slate-500"}>{r.delta.worse} worse</span><span className="text-slate-600"> · </span><span className={r.delta.better ? "text-emerald-300 font-bold" : "text-slate-500"}>{r.delta.better} better</span>{r.delta.fresh ? <span className="text-slate-500"> · {r.delta.fresh} new</span> : null}</span>
          </span>
        </div>
      )}
    </section>
  );
}

// ── Your airfields: one card in the shortcut strip ──

function FieldCard({ f, partial, onOpen, star, mtBusy }: { f: FieldRow; partial: boolean; onOpen: () => void; star: () => void; mtBusy: boolean }) {
  const worst = f.sitrep ? (["r", "a", "u", "g"] as Led[]).find((l) => Object.values(f.sitrep!.status).includes(l)) ?? "u" : null;
  return (
    <button id={`cb-mine-${f.icao}`} onClick={onOpen} title="Open the airfield — its SITREP" className={`text-left shrink-0 w-[210px] sm:w-auto sm:min-w-[190px] sm:flex-1 sm:max-w-[300px] rounded-xl border px-3 pt-2 pb-1.5 hover:bg-slate-800/40 ${worst === "r" ? "border-red-500/50" : worst === "a" ? "border-amber-500/40" : "border-slate-800"}`}>
      <span className="flex items-center gap-1.5">
        <Star on={f.star} label={f.icao} onClick={star} disabled={mtBusy} />
        <span className="text-[13px] font-extrabold font-mono text-slate-100">{f.icao}</span>
        {f.role && <span className={`text-[8px] font-bold uppercase tracking-widest border rounded px-1 py-px ${f.role === "hub" ? "border-sky-500/50 text-sky-300" : "border-slate-700 text-slate-400"}`}>{f.role}</span>}
        <span className="ml-auto">{f.sitrep ? <Leds status={f.sitrep.status} size="w-2 h-2" /> : <Dot sev={f.posture?.composite ?? null} />}</span>
        {f.sitrep && f.sitrep.worse.length > 0 && <span className="text-[9px] font-bold text-amber-400" title={`worse than yesterday: ${f.sitrep.worse.join(", ")}`}>▲</span>}
      </span>
      <span className={`block text-[10.5px] mt-1 truncate ${worst === "r" ? "text-red-300" : worst === "a" ? "text-amber-300" : "text-slate-400"}`}>{f.sitrep ? f.sitrep.driver : f.posture ? f.posture.topDriver : partial ? "posture assembling…" : "not watched — posture UNKNOWN"}</span>
      {f.sitrep?.band72 && <Band72 band={f.sitrep.band72} className="mt-1" />}
      <span className="block text-[9px] font-mono text-slate-600 mt-0.5 truncate">{f.aor !== "UNKNOWN" ? short(f.aor) : "—"} · {f.country || "—"} · {f.hasSitrep ? "SITREP →" : "★ to get a SITREP"}</span>
    </button>
  );
}

// ── A country on the command page; the field chips open the airfield ──
// Columns follow the PANEL width (container query) — beside the map the panel is half a screen.

const BAND_BORDER: Record<string, string> = {
  r: "border-red-500/40", a: "border-amber-500/35", u: "border-slate-600", g: "border-emerald-500/25", n: "border-slate-800",
};

const CQ_ROW = "[@container_panel_(min-width:720px)]:grid-cols-[22px_12px_1.4fr_1fr_1fr_.8fr_.8fr_20px]";

function CountryRowView({ c, openRoom, star, mtBusy, edit, onHover }: {
  c: CountryRow; openRoom: (ref: RoomRef) => void; star: (k: "aor" | "country" | "icao", v: string) => void; mtBusy: boolean; edit: EditOps | null;
  /** The pointer is on this row — the map outlines the country. */
  onHover?: (country: string | null) => void;
}) {
  const key = `cb-country-${lc(c.country).replace(/\s+/g, "-")}`;
  return (
    <div id={key} className="border-t border-slate-800/70 first:border-t-0" onMouseEnter={() => onHover?.(c.country)} onMouseLeave={() => onHover?.(null)}>
      <button onClick={() => openRoom({ kind: "country", id: c.country })} title="Open the country"
        className={`w-full text-left grid grid-cols-[22px_12px_1fr_20px] ${CQ_ROW} gap-2.5 items-center px-3.5 py-2 hover:bg-slate-800/30`}>
        <Star on={c.star} label={c.country} onClick={() => star("country", c.country)} disabled={mtBusy} />
        <Dot sev={c.worst} title={c.worst ? `${c.worst}${c.escalated ? " · escalated today" : ""}` : "not in the posture watch — UNKNOWN"} />
        <span className="min-w-0">
          <span className="text-[13px] font-semibold text-slate-100">{c.country}</span>
          {c.escalated && <span className="ml-1.5 text-[8px] font-bold uppercase tracking-wider text-red-300 border border-red-500/40 rounded px-1">▲ escalated</span>}
          {c.chronicity && c.chronicity !== "new" && c.chronicity !== "unknown" && <span className="ml-1.5 text-[8px] font-mono text-slate-500">{c.chronicity}</span>}
          {c.unwatched && <span role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); openTrackPicker({ kind: "country", country: c.country }); }} onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); openTrackPicker({ kind: "country", country: c.country }); } }} title="Not in the posture watch — click to track it" className="ml-1.5 text-[8px] font-mono text-amber-300/80 hover:text-emerald-300 underline decoration-dotted">unwatched · track</span>}
          {edit && (!c.unwatched || c.star) && <span className="ml-1.5 align-middle"><Untrack label={`${c.country} (posture watch${c.star ? " + ★" : ""})`} onClick={() => edit.untrackCountry(c.country)} disabled={edit.busy} /></span>}
          <span className="block [@container_panel_(min-width:720px)]:hidden text-[10.5px] text-slate-500 truncate">{c.topDriver || "—"}{c.fields.length ? ` · ${c.fields.map((f) => f.icao).slice(0, 3).join(" ")}` : ""}</span>
        </span>
        <span className="hidden [@container_panel_(min-width:720px)]:block text-[10.5px] text-slate-400 truncate">{c.topDriver || "—"}</span>
        <span className="hidden [@container_panel_(min-width:720px)]:flex items-center gap-1.5 text-[10px] font-mono text-slate-400 min-w-0 flex-wrap">
          {c.fields.length ? c.fields.slice(0, 3).map((f) => (
            <span key={f.icao} role="button" tabIndex={0} title={`Open ${f.icao}`}
              onClick={(e) => { e.stopPropagation(); openRoom({ kind: "field", id: f.icao }); }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); openRoom({ kind: "field", id: f.icao }); } }}
              className="inline-flex items-center gap-1 border rounded px-1.5 py-px bg-slate-950/50 border-slate-700 text-slate-300 hover:border-sky-400 hover:text-sky-200">
              {f.icao}{f.sitrep ? <Leds status={f.sitrep.status} /> : <Dot sev={f.posture?.composite ?? null} />}
            </span>
          )) : <span className="text-slate-600">no field</span>}
          {c.fields.length > 3 && <span className="text-slate-600">+{c.fields.length - 3}</span>}
        </span>
        <span className="hidden [@container_panel_(min-width:720px)]:block text-[10px] font-mono"><span className={c.delta.worse ? "text-red-300" : "text-slate-500"}>{c.delta.worse} worse</span><span className="text-slate-600"> · </span><span className={c.delta.better ? "text-emerald-300" : "text-slate-500"}>{c.delta.better} better</span></span>
        <span className="hidden [@container_panel_(min-width:720px)]:block text-[10px] font-mono text-slate-500">{c.events ? `${c.events} event${c.events === 1 ? "" : "s"}` : "—"}</span>
        <span className="text-[10px] justify-self-end text-slate-600">→</span>
      </button>
    </div>
  );
}
