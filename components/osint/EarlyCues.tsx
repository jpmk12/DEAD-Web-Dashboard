"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { relTime } from "@/lib/relTime";
import { toast } from "@/lib/feedback";
import {
  CUE_TEMPLATES, CUE_TEMPLATE_LABEL, CUE_FALSIFIER, EMPTY_CUE_CONFIG,
  type CueTemplate, type CueConfig, type CueHit, type CueRow, type CueExplain,
} from "@/lib/cueGrammar";
import { CUE_STATE_LABEL, CUE_CHAINS, type CueState, type CueGroup, type CueDetectorRead } from "@/lib/cueLadder";
import type { CuesBody } from "@/lib/cuesAssemble";

// Early cues — what spotters and your sensors are seeing before it is news
// (docs/mockups/themes-v2.html). A cue is read as aircraft + movement +
// place (lib/cueGrammar) and climbs a ladder (lib/cueLadder): lead on the
// first specific post, corroborated on a second independent author,
// confirmed only when a sensor agrees. Routine is shown, never counted.
// No data is never quiet. Nothing here calls a model.

const STATE_CHIP: Record<CueState, string> = {
  confirmed: "bg-red-500/15 text-red-200 border-red-500/50",
  corroborated: "bg-amber-500/15 text-amber-200 border-amber-500/50",
  lead: "bg-sky-500/10 text-sky-200 border-sky-500/45",
  routine: "text-slate-400 border-slate-600",
  quiet: "text-slate-500 border-slate-700",
  unknown: "text-slate-300 border-dashed border-slate-500",
};
const CELL: Record<CueState, { cls: string; t: string }> = {
  confirmed: { cls: "bg-red-500/25 text-red-100 border-red-500/60", t: "C" },
  corroborated: { cls: "bg-amber-500/20 text-amber-100 border-amber-500/55", t: "2" },
  lead: { cls: "bg-sky-500/15 text-sky-100 border-sky-500/45", t: "1" },
  routine: { cls: "text-slate-400 border-slate-600", t: "R" },
  quiet: { cls: "border-slate-800 text-slate-700", t: "" },
  unknown: { cls: "border-dashed border-slate-600 text-slate-400", t: "?" },
};
const TEMPLATE_GLYPH: Record<string, string> = { tanker_bridge: "✈", bomber: "◆", fighter_drag: "➶", airlift: "▣", isr: "◎", airspace: "⛔", carrier: "⚓", drawdown: "⚑" };
const TOKEN_CLS: Record<string, string> = { asset: "bg-yellow-400/20 text-yellow-100", move: "bg-cyan-400/20 text-cyan-100", place: "bg-violet-400/25 text-violet-100", count: "bg-red-400/25 text-red-100" };
const lit = (s: CueState) => s === "lead" || s === "corroborated" || s === "confirmed";

function Chip({ s }: { s: CueState }) {
  return <span className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded border ${STATE_CHIP[s]}`}>{CUE_STATE_LABEL[s]}</span>;
}

/** The post with the grammar's tokens highlighted (aircraft · movement · place · count). */
function Highlighted({ hit }: { hit: CueHit }) {
  const text = hit.text;
  const toks = [...(hit.tokens ?? [])].filter((t) => t.start >= 0 && t.end <= text.length && t.end > t.start).sort((a, b) => a.start - b.start);
  const out: React.ReactNode[] = [];
  let at = 0;
  toks.forEach((t, i) => {
    if (t.start < at) return;
    if (t.start > at) out.push(text.slice(at, t.start));
    out.push(<mark key={i} className={`rounded px-0.5 ${TOKEN_CLS[t.kind]}`}>{text.slice(t.start, t.end)}</mark>);
    at = t.end;
  });
  out.push(text.slice(at));
  return <span className="text-slate-200">“{out}”</span>;
}

function useCues(active: boolean) {
  const [body, setBody] = useState<CuesBody | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "pending" | "ok" | "error">("idle");
  const tries = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const load = useCallback(async (refresh = false) => {
    setStatus((s) => (s === "ok" ? s : "loading"));
    try {
      const r = await fetch(`/api/osint/cues${refresh ? "?refresh=1" : ""}`, { cache: "no-store" });
      const j = (await r.json().catch(() => null)) as CuesBody | null;
      if (!j || !Array.isArray(j.detectors)) { setStatus("error"); return; }
      if (j.detectors.length || !j.pending) setBody(j);
      if (r.status === 202 || j.pending) {
        setStatus(j.detectors.length ? "ok" : "pending");
        if (tries.current < 10) {
          tries.current++;
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => { if (activeRef.current && document.visibilityState === "visible") load(); }, 6_000);
        }
        return;
      }
      tries.current = 0;
      setStatus("ok");
    } catch { setStatus("error"); }
  }, []);
  useEffect(() => {
    if (!active) return;
    load();
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, 5 * 60_000);
    return () => clearInterval(id);
  }, [active, load]);
  return { body, status, load };
}

async function postJson(url: string, body: unknown, method = "POST"): Promise<{ ok: boolean; j: Record<string, unknown> | null }> {
  try {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: method === "DELETE" ? undefined : JSON.stringify(body) });
    return { ok: r.ok, j: await r.json().catch(() => null) };
  } catch { return { ok: false, j: null }; }
}

export default function EarlyCues({ active = true }: { active?: boolean }) {
  const { body, status, load } = useCues(active);
  const [openDet, setOpenDet] = useState<string | null>(null);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ template: CueTemplate; row: CueRow | null } | null>(null);
  const [gallery, setGallery] = useState(false);
  const [showRoutine, setShowRoutine] = useState(false);

  const detectors = body?.detectors ?? [];
  const byId = useMemo(() => new Map(detectors.map((d) => [d.id, d])), [detectors]);
  const rows = useMemo(() => {
    const all = detectors.flatMap((d) => d.groups.map((g) => ({ d, g })));
    const rank: Record<CueState, number> = { confirmed: 5, corroborated: 4, lead: 3, routine: 1, quiet: 0, unknown: 0 };
    return all
      .filter(({ g }) => (lit(g.state) && !g.returning) || (showRoutine && (g.state === "routine" || g.returning)))
      .sort((a, b) => rank[b.g.state] - rank[a.g.state] || b.g.lastMs - a.g.lastMs);
  }, [detectors, showRoutine]);
  const quietCount = detectors.flatMap((d) => d.groups).filter((g) => g.state === "routine" || g.returning).length;
  const templates = useMemo(() => [...new Set([...CUE_TEMPLATES, ...detectors.map((d) => d.template)])] as CueTemplate[], [detectors]);

  const det = openDet ? byId.get(openDet) ?? null : null;
  const refresh = () => load(true);

  if (editing) {
    return <CueEditor template={editing.template} row={editing.row} onClose={(saved) => { setEditing(null); if (saved) refresh(); }} />;
  }

  return (
    <section className="bg-slate-900/50 border border-slate-800 rounded-xl p-3 space-y-3" aria-label="Early cues" data-early-cues>
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">Early cues</h2>
        <span className="text-[11px] text-slate-500">what spotters and your sensors are seeing before it is news</span>
        <span className="ml-auto flex items-center gap-2">
          <button onClick={() => setGallery((v) => !v)} className="text-[11px] px-2 py-0.5 rounded border border-slate-600 text-slate-200 hover:border-sky-500">＋ Detector</button>
          <button onClick={refresh} className="text-[11px] text-slate-400 hover:text-slate-200" aria-label="Re-read the cues">↻</button>
        </span>
      </header>
      <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5" data-cue-meta>
        {body ? (
          <>
            <span>pool {body.pool.items.toLocaleString()} items · {body.pool.answered ? "answered" : <b className="text-slate-300">did not answer</b>}</span>
            <span>{body.pool.spotters} spotter handle{body.pool.spotters === 1 ? "" : "s"} · {body.pool.aggregators} aggregators</span>
            <span>ADS-B {body.sensors?.adsb ? `live (${body.sensors.aircraft} aircraft)` : <b className="text-slate-300">did not answer — legs UNKNOWN</b>}</span>
            <span>read {relTime(body.generatedAt)}</span>
            {status === "pending" && <span className="text-sky-300">reading…</span>}
          </>
        ) : status === "error" ? <span className="text-amber-300">The cue read did not answer — UNKNOWN, not quiet. ↻ to retry.</span> : <span>reading your sources…</span>}
      </div>
      {body?.note && <p className="text-[11px] text-amber-300/90">{body.note}</p>}
      {body && body.pool.answered && body.pool.spotters === 0 && (
        <p className="text-[11px] text-slate-400 border border-slate-700 rounded p-2">No spotter handles in your sources yet — every detector here is only as good as the pool. Add two or three spotter lists (people who post designators and callsigns) to the capture extension.</p>
      )}

      {gallery && <TemplateGallery onPick={(t) => { setGallery(false); setEditing({ template: t, row: null }); }} />}

      {body && <PrecursorBoard body={body} templates={templates} onOpen={(aor, t) => {
        const d = detectors.find((x) => x.template === t);
        if (d) { setOpenDet(d.id); const g = d.groups.find((x) => x.aor === aor && !x.returning); setOpenGroup(g?.key ?? null); }
      }} />}

      {det ? (
        <DetectorView det={det} body={body!} openGroup={openGroup} setOpenGroup={setOpenGroup} onClose={() => { setOpenDet(null); setOpenGroup(null); }}
          onEdit={() => setEditing({ template: det.template, row: body?.register?.find((r) => r.id === det.id) ?? null })} onChanged={refresh} />
      ) : (
        <div className="space-y-2" data-cue-rows>
          {body && body.pool.answered && !rows.length && (
            <p className="text-[12px] text-slate-400">Nothing lit in the last 72 h — your sources answered and no detector fired. Absence of reporting, not evidence of calm.</p>
          )}
          {rows.slice(0, 12).map(({ d, g }) => <CueRowView key={g.key} d={d} g={g} onOpen={() => { setOpenDet(d.id); setOpenGroup(g.key); }} />)}
          {quietCount > 0 && (
            <button onClick={() => setShowRoutine((v) => !v)} className="text-[11px] text-slate-500 hover:text-slate-300">
              {showRoutine ? "hide" : "show"} {quietCount} routine or returning {showRoutine ? "▴" : "▾"}
            </button>
          )}
          {!!detectors.length && (
            <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
              {detectors.map((d) => (
                <button key={d.id} onClick={() => { setOpenDet(d.id); setOpenGroup(null); }} className="px-2 py-0.5 rounded border border-slate-700 text-slate-300 hover:border-sky-500">
                  {TEMPLATE_GLYPH[d.template] ?? "·"} {d.name} <span className="text-slate-500">· {CUE_STATE_LABEL[d.state]}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <details className="text-[11px] text-slate-500">
        <summary className="cursor-pointer hover:text-slate-300">How a cue earns its colour ▾</summary>
        <ul className="mt-1 space-y-0.5 list-disc pl-4">
          <li><b className="text-sky-300">Lead</b> on the first specific post: aircraft + movement + place.</li>
          <li><b className="text-amber-300">Corroborated</b> on a second independent author. Reposts and quotes are folded; two aggregators alone are not two sources.</li>
          <li><b className="text-red-300">Confirmed</b> only when a sensor agrees (military ADS-B against its own normal). A sensor that sees nothing never lowers a cue — many aircraft fly dark.</li>
          <li><b className="text-slate-300">Routine</b>: an announced rotation or exercise — shown, never counted. <b className="text-slate-300">No data</b> is never quiet.</li>
        </ul>
      </details>
    </section>
  );
}

function PrecursorBoard({ body, templates, onOpen }: { body: CuesBody; templates: CueTemplate[]; onOpen: (aor: string, t: CueTemplate) => void }) {
  return (
    <div className="overflow-x-auto" data-precursor-board>
      <table className="text-[11px] min-w-[420px] w-full border-separate border-spacing-y-0.5">
        <caption className="text-left text-[10px] uppercase tracking-wider text-slate-400 pb-1">Precursor board · last 72 h <span className="normal-case tracking-normal text-slate-500">— a command lights when several different kinds of cue appear there</span></caption>
        <thead>
          <tr className="text-slate-500">
            <th className="text-left font-normal pr-2">Command</th>
            {templates.map((t) => <th key={t} className="font-normal px-1" title={CUE_TEMPLATE_LABEL[t]}>{TEMPLATE_GLYPH[t] ?? "·"}<span className="hidden sm:inline"> {CUE_TEMPLATE_LABEL[t].split(" ")[0]}</span></th>)}
          </tr>
        </thead>
        <tbody>
          {body.board.map((r) => (
            <tr key={r.aor}>
              <td className="pr-2 whitespace-nowrap"><span className="text-slate-200">{r.aor}</span> <span className={r.kinds >= 2 ? "text-amber-300" : "text-slate-500"}>{r.kinds} of {templates.length}</span></td>
              {templates.map((t) => {
                const s = (r.cells as Record<string, CueState>)[t] ?? "quiet";
                return (
                  <td key={t} className="px-1 text-center">
                    <button onClick={() => onOpen(r.aor, t)} disabled={!lit(s) && s !== "routine"} aria-label={`${r.aor} ${CUE_TEMPLATE_LABEL[t]}: ${CUE_STATE_LABEL[s]}`}
                      className={`w-7 h-6 rounded border text-[11px] font-semibold ${CELL[s].cls}`}>{CELL[s].t}</button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[10px] text-slate-500 mt-1">C confirmed by a sensor · 2 ≥ 2 independent authors · 1 one specific sighting · R routine · ? no data (never “quiet”)</p>
    </div>
  );
}

function CueRowView({ d, g, onOpen }: { d: CueDetectorRead; g: CueGroup; onOpen: () => void }) {
  const spotters = g.authors.filter((a) => a.tier === "spotter").length;
  return (
    <article className={`rounded-lg border p-2 ${g.state === "confirmed" ? "border-red-500/40" : g.state === "corroborated" ? "border-amber-500/35" : "border-slate-800"}`} data-cue-row={g.state}>
      <div className="flex flex-wrap items-center gap-2">
        <Chip s={g.state} />
        <span className="text-[11px] text-slate-500">{relTime(new Date(g.lastMs).toISOString())}{g.firstMs !== g.lastMs ? ` · first ${relTime(new Date(g.firstMs).toISOString())}` : ""}</span>
        {g.mine && <span className="text-[10px] px-1 rounded border border-violet-500/50 text-violet-300">mine</span>}
      </div>
      <h3 className="text-sm text-slate-100 mt-1">{TEMPLATE_GLYPH[d.template] ?? "·"} {d.name} · {g.label}</h3>
      <p className="text-[12px] text-slate-300 mt-0.5">{g.why}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[11px] text-slate-500">
        <span>{g.authors.length} author{g.authors.length === 1 ? "" : "s"}{spotters ? ` · ${spotters} spotter${spotters === 1 ? "" : "s"}` : ""}{g.copies ? ` · ${g.copies} reposts folded` : ""}</span>
        {g.sensor && <span className={g.sensor.agree ? "text-red-300" : "text-slate-500"}>{g.sensor.text}</span>}
        <button onClick={onOpen} className="ml-auto text-sky-300 hover:text-sky-200">open detector →</button>
      </div>
    </article>
  );
}

function BridgeDiagram({ g, legs }: { g: CueGroup; legs: CuesBody["sensors"]["legs"] }) {
  const chain = CUE_CHAINS.find((c) => c.id === g.bridge?.chainId);
  if (!chain || !g.bridge) return null;
  const reached = new Map(g.bridge.reached.map((r) => [r.id, r]));
  const leg = legs[`bridge:${chain.id}`];
  return (
    <div className="space-y-1" data-bridge-diagram>
      <div className="text-[10px] uppercase tracking-wider text-slate-400">The chain <span className="normal-case tracking-normal text-slate-500">· schematic, not to scale · filled = reported · {g.bridge.direction === "away" ? "heading home" : `toward ${chain.endName}`}</span></div>
      <ol className="flex flex-col sm:flex-row gap-1 sm:gap-0 sm:items-stretch">
        {chain.waypoints.map((w, i) => {
          const r = reached.get(w.id);
          return (
            <li key={w.id} className="flex sm:flex-1 items-center gap-1 min-w-0">
              <div className={`flex-1 min-w-0 rounded border px-1.5 py-1 text-[11px] ${r ? "border-amber-500/50 bg-amber-500/10" : "border-slate-700"}`}>
                <div className={r ? "text-amber-100" : "text-slate-400"}>{w.name}</div>
                <div className="text-[10px] text-slate-500 truncate" title={w.forms.join(" · ")}>{w.forms.slice(0, 3).join(" · ")}</div>
                <div className="text-[10px] text-slate-400">{r ? `${new Date(r.firstMs).toISOString().slice(5, 16).replace("T", " ")}Z · ${r.authors.length} author${r.authors.length === 1 ? "" : "s"}` : i === chain.waypoints.length - 1 ? "end of chain" : "nothing reported"}</div>
              </div>
              {i < chain.waypoints.length - 1 && <span className="text-slate-600 hidden sm:inline px-0.5">{g.bridge!.direction === "away" ? "←" : "→"}</span>}
            </li>
          );
        })}
      </ol>
      {leg && <p className={`text-[11px] ${leg.agree ? "text-red-300" : "text-slate-500"}`}>{leg.text}</p>}
    </div>
  );
}

function DetectorView({ det, body, openGroup, setOpenGroup, onClose, onEdit, onChanged }: {
  det: CueDetectorRead; body: CuesBody; openGroup: string | null; setOpenGroup: (k: string | null) => void;
  onClose: () => void; onEdit: () => void; onChanged: () => void;
}) {
  const g = det.groups.find((x) => x.key === openGroup) ?? null;
  const fb = body.feedback ?? {};
  const [busy, setBusy] = useState<string | null>(null);
  const mark = async (h: CueHit, verdict: "right" | "wrong" | null) => {
    setBusy(h.itemId);
    const { ok, j } = await postJson("/api/osint/cues/settings", { op: "feedback", detectorId: det.id, itemId: h.itemId, verdict });
    setBusy(null);
    if (!ok) { toast.warn(String(j?.error ?? "Could not save — the store did not answer.")); return; }
    toast.ok(verdict === "wrong" ? "Marked ✕ — no longer counted" : verdict === "right" ? "Marked ✓" : "Cleared");
    onChanged();
  };
  const addCallsign = async (cs: string) => {
    const row = body.register?.find((r) => r.id === det.id);
    const config: CueConfig = { ...(row?.config ?? EMPTY_CUE_CONFIG) };
    if (config.callsigns.includes(cs)) return;
    config.callsigns = [...config.callsigns, cs];
    const { ok, j } = await postJson("/api/osint/cues", { id: det.id, template: det.template, name: det.name, config });
    if (!ok) { toast.warn(String(j?.error ?? "Could not save the detector.")); return; }
    toast.ok(`Callsign family “${cs}” added to ${det.name}`);
    onChanged();
  };
  const fals = (CUE_FALSIFIER as Record<string, { dismiss: string; strengthen: string }>)[det.template];
  return (
    <div className="space-y-3 border-t border-slate-800 pt-3" data-detector-view={det.id}>
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={g ? () => setOpenGroup(null) : onClose} className="text-[11px] text-slate-400 hover:text-slate-200">← {g ? det.name : "Early cues"}</button>
        <h3 className="text-sm text-slate-100">{TEMPLATE_GLYPH[det.template] ?? "·"} {det.name}{g ? ` · ${g.label}` : ""}</h3>
        <Chip s={g ? g.state : det.state} />
        <span className="ml-auto flex gap-2 text-[11px]">
          <button onClick={onEdit} className="text-slate-300 hover:text-sky-300">✎ edit</button>
        </span>
      </div>
      {!g && (
        <>
          <p className="text-[11px] text-slate-500">{det.hits72} post{det.hits72 === 1 ? "" : "s"} matched in 72 h · {det.older} older in 14 d{det.observed ? "" : " · your sources did not answer — UNKNOWN"}</p>
          {det.groups.length ? (
            <div className="overflow-x-auto">
              <table className="text-[11px] w-full min-w-[520px]">
                <thead><tr className="text-slate-500 text-left"><th className="font-normal py-1">State</th><th className="font-normal">Group</th><th className="font-normal">Command</th><th className="font-normal">Authors</th><th className="font-normal">Sensor</th></tr></thead>
                <tbody>
                  {det.groups.map((x) => (
                    <tr key={x.key} className="border-t border-slate-800/70 align-top cursor-pointer hover:bg-slate-800/30" onClick={() => setOpenGroup(x.key)}>
                      <td className="py-1 pr-2"><Chip s={x.state} />{x.returning && <span className="block text-[10px] text-slate-500">returning</span>}</td>
                      <td className="pr-2 text-slate-200">{x.label}<div className="text-slate-500">{x.why}</div></td>
                      <td className="pr-2 text-slate-300">{x.aor}</td>
                      <td className="pr-2 text-slate-300">{x.authors.length}</td>
                      <td className={x.sensor?.agree ? "text-red-300" : "text-slate-500"}>{x.sensor ? x.sensor.text : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="text-[12px] text-slate-400">{det.observed ? "Nothing matched in 72 h — absence of reporting, not evidence of calm." : "Your sources did not answer — UNKNOWN."}</p>}
          {det.template === "bomber" && <RotationsEditor body={body} onChanged={onChanged} />}
        </>
      )}
      {g && (
        <>
          <p className="text-[12px] text-slate-300">{g.why}</p>
          {g.bridge && <BridgeDiagram g={g} legs={body.sensors?.legs ?? {}} />}
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">Evidence, newest first <span className="normal-case tracking-normal text-slate-500">· <mark className={`rounded px-0.5 ${TOKEN_CLS.asset}`}>aircraft</mark> <mark className={`rounded px-0.5 ${TOKEN_CLS.move}`}>movement</mark> <mark className={`rounded px-0.5 ${TOKEN_CLS.place}`}>place</mark> <mark className={`rounded px-0.5 ${TOKEN_CLS.count}`}>count</mark></span></div>
            <ul className="space-y-2">
              {g.hits.map((h) => {
                const v = fb[`${det.id}|${h.itemId}`];
                const tier = body.tiers?.[h.author]?.tier ?? "general";
                const cs = h.text.match(/\b([A-Z]{3,8})\s?\d{2}\b/)?.[1];
                return (
                  <li key={h.id} className="rounded border border-slate-800 p-2 text-[12px]" data-cue-evidence>
                    <div className="flex flex-wrap gap-x-2 text-[11px] text-slate-500">
                      <span className="text-slate-300">{h.author}</span>
                      <span className={tier === "spotter" ? "text-emerald-300" : tier === "aggregator" ? "text-slate-500" : "text-slate-400"}>{tier}</span>
                      <span>{relTime(h.pubDate)}</span>
                      {h.fromQuote && <span>relaying a quote</span>}
                      {h.routine && <span className="text-slate-400">routine: {h.routine}</span>}
                      {h.link && <a href={h.link} target="_blank" rel="noreferrer" className="ml-auto text-sky-400 hover:text-sky-300">source ↗</a>}
                    </div>
                    <div className="mt-1"><Highlighted hit={h} /></div>
                    <div className="mt-1 text-[11px] text-slate-500">read: {h.assets.join(" / ")}{h.count ? ` ×${h.count}` : ""}{h.origin ? ` · from ${h.origin}` : ""} · {h.place ?? "no place named"}{h.icao ? ` (${h.icao})` : ""} · {h.aor} · {h.direction}</div>
                    <div className="mt-1 flex flex-wrap gap-2 text-[11px]">
                      <button disabled={busy === h.itemId} onClick={() => mark(h, v === "right" ? null : "right")} className={`px-1.5 rounded border ${v === "right" ? "border-emerald-500 text-emerald-300" : "border-slate-700 text-slate-400 hover:text-slate-200"}`} aria-pressed={v === "right"}>✓ right</button>
                      <button disabled={busy === h.itemId} onClick={() => mark(h, v === "wrong" ? null : "wrong")} className={`px-1.5 rounded border ${v === "wrong" ? "border-red-500 text-red-300" : "border-slate-700 text-slate-400 hover:text-slate-200"}`} aria-pressed={v === "wrong"}>✕ not this</button>
                      {cs && !h.callsign && <button onClick={() => addCallsign(cs)} className="px-1.5 rounded border border-slate-700 text-slate-400 hover:text-sky-300">＋ callsign family “{cs}”</button>}
                    </div>
                  </li>
                );
              })}
            </ul>
            {g.copies > 0 && <p className="text-[11px] text-slate-500 mt-1">{g.copies} reposts and quotes folded — shown for context, they add nothing to the count.</p>}
          </div>
          <div className="text-[12px] space-y-1">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Sensor leg</div>
            <p className={g.sensor?.agree ? "text-red-300" : "text-slate-400"}>{g.sensor ? g.sensor.text : "No sensor applies to this group (no command placed, or no ADS-B class for this detector)."}</p>
          </div>
          {fals && (
            <div className="text-[12px] space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">What would change the call</div>
              <p className="text-slate-300"><b className="text-slate-200">Dismiss</b>: {fals.dismiss}.</p>
              <p className="text-slate-300"><b className="text-slate-200">Strengthen</b>: {fals.strengthen}.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function RotationsEditor({ body, onChanged }: { body: CuesBody; onChanged: () => void }) {
  const rots = body.sensors?.rotations ?? [];
  const [label, setLabel] = useState("");
  const [place, setPlace] = useState("");
  const [assets, setAssets] = useState("");
  const [until, setUntil] = useState("");
  const save = async () => {
    const { ok, j } = await postJson("/api/osint/cues/settings", { op: "rotation", label, place, assets: assets.split(/[,;]/).map((s) => s.trim()).filter(Boolean), until: until || null });
    if (!ok) { toast.warn(String(j?.error ?? "Could not save the rotation.")); return; }
    setLabel(""); setPlace(""); setAssets(""); setUntil("");
    toast.ok("Rotation saved — matching posts now read routine");
    onChanged();
  };
  const remove = async (id: string) => {
    const { ok, j } = await postJson("/api/osint/cues/settings", { op: "rotation", id, remove: true });
    if (!ok) { toast.warn(String(j?.error ?? "Could not remove it.")); return; }
    onChanged();
  };
  return (
    <div className="text-[12px] space-y-1.5 border-t border-slate-800 pt-2" data-rotations>
      <div className="text-[10px] uppercase tracking-wider text-slate-400">Known rotations <span className="normal-case tracking-normal text-slate-500">· posts at these places read routine — shown, never counted</span></div>
      {!body.sensors?.rotationsStore && <p className="text-[11px] text-amber-300">Your rotations list did not answer this pass — none applied.</p>}
      <ul className="space-y-0.5">
        {rots.map((r) => (
          <li key={r.id} className="flex flex-wrap gap-2 text-slate-300">
            <span>{r.label}</span><span className="text-slate-500">at {r.place}{r.assets.length ? ` · ${r.assets.join(", ")}` : ""}{r.until ? ` · until ${r.until}` : ""} · {r.source === "official" ? "from an official release" : "yours"}</span>
            {r.source === "yours" && <button onClick={() => remove(r.id)} className="text-slate-500 hover:text-red-300" aria-label={`Remove ${r.label}`}>✕</button>}
          </li>
        ))}
        {!rots.length && <li className="text-slate-500">None — and no official release announcing one in your sources (21 d).</li>}
      </ul>
      <div className="flex flex-wrap gap-1.5">
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="label (BTF 26-1)" className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[12px] w-32" />
        <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="place (Fairford)" className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[12px] w-32" />
        <input value={assets} onChange={(e) => setAssets(e.target.value)} placeholder="aircraft (B-52)" className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[12px] w-28" />
        <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[12px]" aria-label="until" />
        <button onClick={save} disabled={label.trim().length < 3 || place.trim().length < 3} className="px-2 rounded border border-slate-600 text-slate-200 disabled:opacity-40">＋ add</button>
      </div>
    </div>
  );
}

const TEMPLATE_BLURB: Record<string, { what: string; sensors: string }> = {
  tanker_bridge: { what: "KC-135 / KC-46 / KC-10 / MRTT at consecutive waypoints of a chain within 72 h, or “air bridge”, “tanker drag”, “Coronet”.", sensors: "ADS-B tankers at waypoints · hub tanker series" },
  bomber: { what: "U.S., Russian and Chinese bombers arriving at a forward location; routine rotations filed apart.", sensors: "ADS-B bombers (confirm only)" },
  fighter_drag: { what: "Fighter cells crossing an ocean with tankers: “drag”, “Coronet”, 6x F-15E + 2x KC-46, oceanic, eastbound.", sensors: "ADS-B fighters" },
  airlift: { what: "C-17 / C-5 / REACH stream into a region — the lift-chatter grammar as one detector among many.", sensors: "ADS-B airlifters · hub mob series" },
  isr: { what: "RC-135, E-3, E-7, P-8, RQ-4, MQ-9 orbiting near a country — new or repeated orbits.", sensors: "ADS-B ISR types" },
  airspace: { what: "Airspace closed, airlines rerouting, a conflict-zone notice, GPS jamming new in the area.", sensors: "conflict zones · GPS NOTAMs" },
  carrier: { what: "CVN / ARG / MEU “transited Suez / Gibraltar / Malacca”, “departed Norfolk early”.", sensors: "none open — chatter and wires" },
  drawdown: { what: "Ordered departure, non-essential staff told to leave, embassies closing, airlines suspending flights.", sensors: "State Dept advisories" },
};

function TemplateGallery({ onPick }: { onPick: (t: CueTemplate) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2" data-template-gallery>
      {(CUE_TEMPLATES as readonly CueTemplate[]).map((t) => (
        <button key={t} onClick={() => onPick(t)} className="text-left rounded-lg border border-slate-700 hover:border-sky-500 p-2">
          <div className="text-[13px] text-slate-100">{TEMPLATE_GLYPH[t] ?? "·"} {CUE_TEMPLATE_LABEL[t]}</div>
          <div className="text-[11px] text-slate-400">{TEMPLATE_BLURB[t]?.what}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">sensors: {TEMPLATE_BLURB[t]?.sensors ?? "—"}</div>
        </button>
      ))}
    </div>
  );
}

const SKIP_WORD: Record<string, string> = {
  "no-asset": "no aircraft named", gated: "generic word without aviation context", "wrong-side": "a side this detector does not read",
  support: "fighters / bombers with tankers in support", "no-move": "no movement phrase", "far-move": "movement too far from the aircraft",
  requirement: "missing the detector's requirement (e.g. a drag word)", not: "an exclusion matched", "outside-window": "older than 14 days",
};

type SlotKey = "callsigns" | "assets" | "moves" | "not" | "routine";
const SLOTS: { key: SlotKey; title: string; hint: string }[] = [
  { key: "assets", title: "1 · What — more aircraft words", hint: "Added to the template's designators (B-52 / BUFF, KC-46…). Phrases of 2–60 characters." },
  { key: "callsigns", title: "What — callsign families", hint: "Capital letters, 3–8 (GOLD reads GOLD 51 / GOLD51 / GOLD 51-54)." },
  { key: "moves", title: "2 · Doing — more movement phrases", hint: "Must sit within 150 characters of the aircraft." },
  { key: "not", title: "Not — exclusions", hint: "A post matching one is refused, with the reason." },
  { key: "routine", title: "Routine when it says", hint: "Shown, never counted (an exercise name, a rotation)." },
];

interface TestReply { items: number; explain: CueExplain; state: CueState; groups: { key: string; label: string; state: CueState; why: string; aor: string; authors: number }[]; hits72: number; older: number; error?: string }

function CueEditor({ template, row, onClose }: { template: CueTemplate; row: CueRow | null; onClose: (saved: boolean) => void }) {
  const [name, setName] = useState(row?.name ?? CUE_TEMPLATE_LABEL[template]);
  const [config, setConfig] = useState<CueConfig>(row?.config ?? EMPTY_CUE_CONFIG);
  const [inputs, setInputs] = useState<Record<SlotKey, string>>({ callsigns: "", assets: "", moves: "", not: "", routine: "" });
  const [test, setTest] = useState<TestReply | null>(null);
  const [testErr, setTestErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const builtIn = !row || row.builtIn || row.id === template;

  useEffect(() => {
    let dead = false;
    const t = setTimeout(async () => {
      const { ok, j } = await postJson("/api/osint/cues/test", { template, name, config, id: row?.id });
      if (dead) return;
      if (!ok) { setTestErr(String(j?.error ?? "The test did not answer.")); setTest(null); return; }
      setTestErr(null);
      setTest(j as unknown as TestReply);
    }, 600);
    return () => { dead = true; clearTimeout(t); };
  }, [template, name, config, row?.id]);

  const add = (k: SlotKey) => {
    const v = inputs[k].trim();
    if (!v) return;
    const val = k === "callsigns" ? v.toUpperCase() : v;
    if (k === "callsigns" && !/^[A-Z]{3,8}$/.test(val)) { toast.warn("A callsign family is 3–8 capital letters."); return; }
    if (k !== "callsigns" && (val.length < 2 || val.length > 60)) { toast.warn("A phrase is 2–60 characters."); return; }
    if (config[k].includes(val) || config[k].length >= 20) return;
    setConfig({ ...config, [k]: [...config[k], val] });
    setInputs({ ...inputs, [k]: "" });
  };
  const drop = (k: SlotKey, v: string) => setConfig({ ...config, [k]: config[k].filter((x) => x !== v) });
  const save = async (enabled = true) => {
    setSaving(true);
    const { ok, j } = await postJson("/api/osint/cues", { id: row?.id ?? (builtIn && !row ? undefined : undefined), template, name, config, enabled });
    setSaving(false);
    if (!ok) { toast.warn(String(j?.error ?? "Could not save the detector.")); return; }
    toast.ok(enabled ? "Detector saved" : "Detector switched off");
    onClose(true);
  };
  const remove = async () => {
    if (!row) return;
    const { ok, j } = await postJson(`/api/osint/cues?id=${encodeURIComponent(row.id)}`, null, "DELETE");
    if (!ok) { toast.warn(String(j?.error ?? "Could not remove it.")); return; }
    toast.ok(row.id === template ? "Built-in detector switched off" : "Detector removed");
    onClose(true);
  };
  const ex = test?.explain;
  const refusedTotal = ex ? Object.values(ex.refused).reduce((a, b) => a + (b ?? 0), 0) : 0;

  return (
    <section className="bg-slate-900/50 border border-slate-800 rounded-xl p-3 space-y-3" aria-label="Edit detector" data-cue-editor>
      <header className="flex flex-wrap items-center gap-2">
        <button onClick={() => onClose(false)} className="text-[11px] text-slate-400 hover:text-slate-200">← Early cues</button>
        <h2 className="text-sm text-slate-100">{row ? "Edit" : "New"} detector · {TEMPLATE_GLYPH[template]} {CUE_TEMPLATE_LABEL[template]}</h2>
      </header>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-3 min-w-0">
          <label className="block text-[11px] text-slate-400">Name
            <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} className="mt-0.5 w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[13px] text-slate-100" />
          </label>
          <p className="text-[11px] text-slate-500">The template already carries its aircraft, movement phrases, places and exclusions ({TEMPLATE_BLURB[template]?.what}). Add only what your sources say that it misses.</p>
          {SLOTS.map((s) => (
            <div key={s.key} className="space-y-1">
              <div className="text-[11px] text-slate-300">{s.title}</div>
              <div className="flex flex-wrap gap-1">
                {config[s.key].map((v) => (
                  <span key={v} className="text-[11px] px-1.5 rounded border border-slate-600 text-slate-200">{v} <button onClick={() => drop(s.key, v)} aria-label={`Remove ${v}`} className="text-slate-500 hover:text-red-300">✕</button></span>
                ))}
                <input value={inputs[s.key]} onChange={(e) => setInputs({ ...inputs, [s.key]: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(s.key); } }}
                  placeholder="＋ add" className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[12px] w-32" />
              </div>
              <div className="text-[10px] text-slate-500">{s.hint}</div>
            </div>
          ))}
          <p className="text-[11px] text-slate-500 border border-slate-800 rounded p-2">fires when AIRCRAFT ∧ MOVEMENT (≤ 150 chars) ∧ PLACE ∧ ¬NOT · lead → 1 author · corroborated → ≥ 2 independent authors · confirmed → + a sensor. A post with no place stays a lead.</p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => save(true)} disabled={saving || name.trim().length < 2} className="px-3 py-1 rounded bg-sky-600 text-white text-[12px] disabled:opacity-50">{saving ? "Saving…" : "Save detector"}</button>
            {row && <button onClick={remove} className="px-3 py-1 rounded border border-slate-600 text-slate-300 text-[12px]">{row.id === template ? "Switch off" : "Remove"}</button>}
            {row && !row.enabled && <button onClick={() => save(true)} className="px-3 py-1 rounded border border-emerald-600 text-emerald-300 text-[12px]">Switch on</button>}
          </div>
        </div>
        <div className="space-y-2 min-w-0" data-cue-test>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Test against your last 14 days <span className="normal-case tracking-normal text-slate-500">· live as you edit</span></div>
          {testErr && <p className="text-[12px] text-amber-300">{testErr}</p>}
          {!test && !testErr && <p className="text-[12px] text-slate-500">testing…</p>}
          {ex && (
            <>
              <div className="grid grid-cols-3 gap-1.5 text-center">
                <div className="rounded border border-slate-700 p-1"><div className="text-lg text-slate-100 tabular-nums">{ex.fires}</div><div className="text-[10px] text-slate-500">would fire</div></div>
                <div className="rounded border border-slate-700 p-1"><div className="text-lg text-slate-100 tabular-nums">{refusedTotal}</div><div className="text-[10px] text-slate-500">named an aircraft, refused</div></div>
                <div className="rounded border border-slate-700 p-1"><div className="text-lg text-slate-100 tabular-nums">{ex.nearMisses.length}</div><div className="text-[10px] text-slate-500">near misses</div></div>
              </div>
              <p className="text-[11px] text-slate-500">{test!.items} items read · {ex.routine} routine · {ex.unplaced} unplaced · {ex.fromQuote} only through a quote · now: {CUE_STATE_LABEL[test!.state]}</p>
              {refusedTotal > 0 && (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Why they were refused</div>
                  <ul className="text-[11px] text-slate-300">
                    {Object.entries(ex.refused).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).map(([k, v]) => <li key={k}>{SKIP_WORD[k] ?? k} <span className="text-slate-500 tabular-nums">{v}</span></li>)}
                    {Object.entries(ex.notLabels).map(([k, v]) => <li key={k} className="text-slate-500">· not: {k} {v}</li>)}
                  </ul>
                </div>
              )}
              {ex.nearMisses.length > 0 && (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Near misses — look at these</div>
                  <ul className="space-y-1">
                    {ex.nearMisses.slice(0, 6).map((n, i) => (
                      <li key={i} className="text-[11px] border border-slate-800 rounded p-1.5"><span className="text-slate-200">“{n.text}”</span><div className="text-slate-500">{n.author} · {SKIP_WORD[n.note] ?? n.note}</div></li>
                    ))}
                  </ul>
                </div>
              )}
              {ex.unknownPlaces.length > 0 && (
                <p className="text-[11px] text-slate-400">Places named in unplaced fires that the place list does not know: {ex.unknownPlaces.slice(0, 8).map((p) => `${p.phrase} (${p.count})`).join(", ")}.</p>
              )}
              {ex.fireExamples.length > 0 && (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Would fire</div>
                  <ul className="space-y-1">
                    {ex.fireExamples.slice(0, 5).map((n, i) => <li key={i} className="text-[11px] border border-slate-800 rounded p-1.5"><span className="text-slate-200">“{n.text}”</span><div className="text-slate-500">{n.author} · {n.note}</div></li>)}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
