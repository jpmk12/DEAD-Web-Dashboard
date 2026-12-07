// Standalone SITREP export — renders an assembled SitrepPayload (+ optional
// Commander's Read) into ONE self-contained HTML string for sharing outside
// the dashboard: no auth, no server, no network, ZERO JavaScript and zero
// external resources, so it opens from a desktop / share drive / email
// attachment on locked-down machines and prints cleanly.
//
// PURE + client-safe (string math only; SitrepPanel imports it). Every piece
// of dynamic text goes through esc() — NOTAM text and news titles are
// external content and must never inject markup. Snapshot semantics are
// explicit: a big "AS OF …Z — NOT LIVE" stamp, per-row source tags, and the
// same UNKNOWN-≠-clear discipline as the pane.

import { wmoWordShort } from "./fieldOutlook";
import type { SitrepPayload } from "./sitrep";
import { closureWindows, timelineClosures, windowConflicts, windowRangeLabel, spectrumShort, type Led } from "./sitrepSignals";
import { planView, packRows, rangeLabel, standingLine, type OpsTimeline, type ClosureLike } from "./opsTimeline";
import type { FlightCategory } from "./types";
import { fieldGpsLine, prnLine } from "./gpsNotams";

export function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const LED_LABEL: Record<Led, string> = { g: "GREEN", a: "AMBER", r: "RED", u: "UNKNOWN" };
const CAT_CLS: Record<FlightCategory, string> = { VFR: "vfr", MVFR: "mvfr", IFR: "ifr", LIFR: "lifr", UNKNOWN: "ukn" };

const zhm = (ms: number) => new Date(ms).toISOString().slice(11, 16) + "Z";
const hh = (iso: string | null | undefined) => (iso ? iso.slice(11, 16) + "Z" : "—");

function ledDot(l: Led): string {
  return `<span class="led ${l}"></span>`;
}

function row(sev: Led | "b", body: string, src: string): string {
  return `<div class="row"><span class="dot ${sev}"></span><div>${body}</div><span class="tag">${esc(src)}</span></div>`;
}

// One HTML document. `read` is the Commander's Read if the pane has it.
const CAP_HTML: Record<string, { cls: string; label: string }> = {
  fmc: { cls: "fmc", label: "FMC" },
  pmc: { cls: "pmc", label: "PMC" },
  nmc: { cls: "nmc", label: "NMC" },
  unknown: { cls: "ukn", label: "UNK" },
};

// The 72-h ops timeline as static markup (lib/opsTimeline) — lanes of
// percentage-positioned bars, night shading, the temperature as an inline SVG
// line, and the limiting windows listed. Zero script, like the rest.
const TL_TONE: Record<string, string> = { r: "red", a: "amb", i: "sky", g: "ok", u: "sched" };
const TL_CAT: Record<string, string> = { VFR: "c-vfr", MVFR: "c-mvfr", IFR: "c-ifr", LIFR: "c-lifr" };
export function opsTimelineHtml(tl: OpsTimeline | null | undefined, closures: ClosureLike[]): string {
  if (!tl) return "";
  if (!tl.live) return `<div class="otl"><div class="tlhead">Next 72 h — ops timeline (Z)</div><div class="otl-sum">${esc(tl.summary)}</div></div>`;
  const span = tl.hours * 3_600_000;
  const pct = (ms: number) => Math.max(0, Math.min(100, ((ms - tl.startMs) / span) * 100));
  const v = planView(tl, closures);
  const { lane: notam, windows } = v;
  const ticks: string[] = [];
  for (let ms = Math.ceil(tl.startMs / 21_600_000) * 21_600_000; ms < tl.startMs + span; ms += 21_600_000) {
    const d = new Date(ms);
    const day = d.getUTCHours() === 0;
    ticks.push(`<span class="otl-tick${day ? " day" : ""}" style="left:${pct(ms).toFixed(2)}%">${day ? `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, "0")}` : `${String(d.getUTCHours()).padStart(2, "0")}Z`}</span>`);
  }
  const shade = tl.light.filter((l) => l.state !== "day")
    .map((l) => `<span class="otl-n ${l.state}" style="left:${pct(l.fromMs).toFixed(2)}%;width:${(pct(l.toMs) - pct(l.fromMs)).toFixed(2)}%"></span>`).join("");
  const laneRow = (title: string, inner: string, rowsN = 1) => `<div class="tlrow"><div class="tllab">${esc(title)}</div><div class="tltrack otl-track"${rowsN > 1 ? ` style="height:${rowsN * 13 + 2}px"` : ""}>${shade}${inner}</div></div>`;
  // Overlapping bars (several NOTAMs at once) take a row each — packRows, the panel's own rule.
  const bars = (l: OpsTimeline["lanes"][number]) => {
    const placed = packRows(l.segs);
    const stacked = placed.some((p) => p.row > 0);
    return l.segs.map((sg, i) => {
      const left = pct(sg.fromMs), width = Math.max(0.6, pct(sg.toMs) - left);
      const cls = l.key === "sky" && sg.cat ? TL_CAT[sg.cat] : TL_TONE[sg.tone];
      const pos = stacked ? `;top:${placed[i].row * 13 + 1}px;bottom:auto;height:12px` : "";
      return `<span class="bar ${cls}${sg.dashed ? " dash" : ""}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%${pos}" title="${esc(`${rangeLabel(sg.fromMs, sg.toMs)} — ${sg.detail}`)}">${!placed[i].over && width > sg.label.length * 1.2 ? esc(sg.label) : ""}</span>`;
    }).join("") || (l.unknown ? `<span class="otl-unk">${esc(l.unknown)}</span>` : "");
  };
  const laneRows = (l: OpsTimeline["lanes"][number]) => Math.max(1, ...packRows(l.segs).map((p) => p.row + 1));
  const order = ["sky", "precip", "TEMP", "deice", "runway", "icing", "xwind", "ramp"];
  const temps = tl.temps.filter((x) => x.c != null);
  let tempRow = laneRow("Temp °C", `<span class="otl-unk">UNKNOWN — the model profile did not answer</span>`);
  if (temps.length) {
    const vals = tl.temps.flatMap((x) => [x.c, x.dew]).filter((v): v is number => v != null);
    const lo = Math.min(...vals, -2), hi = Math.max(...vals, 2), Hh = 40;
    const y = (c: number) => (Hh - ((c - lo) / (hi - lo)) * Hh).toFixed(1);
    const line = (f: (q: OpsTimeline["temps"][number]) => number | null) => tl.temps.map((q, k) => { const v = f(q); return v == null ? null : `${k + 0.5},${y(v)}`; }).filter(Boolean).join(" ");
    const freeze = tl.temps.map((q, k) => (q.c != null && q.c <= 0 ? `<rect x="${k}" y="0" width="1" height="${Hh}" fill="rgba(56,189,248,.12)"/>` : "")).join("");
    const svg = `<svg viewBox="0 0 ${tl.hours} ${Hh}" preserveAspectRatio="none" class="otl-svg">${freeze}<line x1="0" x2="${tl.hours}" y1="${y(0)}" y2="${y(0)}" stroke="rgba(125,211,252,.7)" stroke-width=".6" stroke-dasharray="2 1.5" vector-effect="non-scaling-stroke"/><polyline points="${line((q) => q.dew)}" fill="none" stroke="rgba(148,163,184,.7)" stroke-width="1" stroke-dasharray="1.5 1.5" vector-effect="non-scaling-stroke"/><polyline points="${line((q) => q.c)}" fill="none" stroke="#f1f5f9" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>`;
    tempRow = `<div class="tlrow"><div class="tllab">Temp °C<br>${tl.temp.minC ?? "—"} / ${tl.temp.maxC ?? "—"}</div><div class="tltrack otl-track otl-temp">${shade}${svg}</div></div>`;
  }
  const rows = order.map((k) => (k === "TEMP" ? tempRow : (() => { const l = tl.lanes.find((x) => x.key === k); return l ? laneRow(l.title, bars(l), laneRows(l)) : ""; })())).join("") + laneRow(notam.title, bars(notam), laneRows(notam));
  const list = windows.length
    ? `<ul class="otl-win">${windows.slice(0, 10).map((w) => `<li class="${w.tone === "r" ? "r" : "a"}">${esc(w.text)}</li>`).join("")}</ul>`
    : `<div class="otl-sum">No time-bound limiting window in 72 h.</div>`;
  // The two processes as hourly strips (clear / limited / UNKNOWN), above the lanes.
  const STRIP_CLS: Record<string, string> = { g: "ok", a: "amb", r: "red", u: "sched" };
  const strip = (p: "gen" | "launch") => v.strips[p].runs.map((r) => {
    const left = pct(r.fromMs), width = Math.max(0.6, pct(r.toMs) - left);
    const txt = r.tone === "g" ? "clear" : r.tone === "u" ? "UNKNOWN" : r.why.slice(0, 2).join(" · ");
    return `<span class="bar ${STRIP_CLS[r.tone]}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%" title="${esc(`${rangeLabel(r.fromMs, r.toMs)} — ${r.tone === "g" ? "clear" : r.why.join(", ")}`)}">${width > txt.length * 1.2 ? esc(txt) : ""}</span>`;
  }).join("");
  const strips = laneRow("Generation", strip("gen")) + laneRow("Launch & rec.", strip("launch"));
  const standing = v.standing.length
    ? `<ul class="otl-win">${v.standing.map((x) => `<li class="${x.tone === "r" ? "r" : "a"}">${esc(standingLine(x, tl.hours))}</li>`).join("")}</ul>` : "";
  const bestList = (p: "gen" | "launch") => v.best[p].length
    ? v.best[p].map((b) => `<li class="g">${esc(b.text)}</li>`).join("")
    : `<li>None of 3 h or more clear in 72 h${v.strips[p].hours.some((h) => h.tone === "u") ? " (some hours UNKNOWN)" : ""}.</li>`;
  const best = `<div class="otl-best"><div><div class="tlhead">Best for generation</div><ul class="otl-win">${bestList("gen")}</ul></div><div><div class="tlhead">Best for launch &amp; recovery</div><ul class="otl-win">${bestList("launch")}</ul></div></div>`;
  return `<div class="otl"><div class="tlhead">Next 72 h — mission generation & launch timeline (Z) · model planning-grade · the TAF governs its window · dashed = model or TEMPO / PROB</div>` +
    (standing ? `<div class="tlhead">Standing — most of the period (beside every window below)</div>${standing}` : "") +
    `<div class="otl-axis">${ticks.join("")}</div>${strips}<div style="height:6px"></div>${rows}` +
    `${best}<div class="tlhead" style="margin-top:10px">Limiting windows (time-bound)</div>${list}</div>`;
}

/** The SITREP's own stylesheet — also included once by the daily snapshot
 *  (lib/snapshotExport.ts), which nests several SITREP bodies in one file. */
export const SITREP_CSS = `*{margin:0;padding:0;box-sizing:border-box}
body{background:#020617;color:#cbd5e1;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:26px 18px 50px}
.wrap{max-width:820px;margin:0 auto}
.mast{border:1px solid #1e293b;background:rgba(15,23,42,.6);border-radius:14px;padding:16px 18px;margin-bottom:14px}
.mast h1{font-size:17px;color:#f1f5f9;letter-spacing:.03em}
.mast .sub{font-size:11px;color:#64748b;margin-top:3px}
.stamp{display:inline-block;margin-top:8px;font:700 11px ui-monospace,Menlo,monospace;color:#a78bfa;border:1px solid rgba(139,92,246,.4);background:rgba(139,92,246,.08);border-radius:8px;padding:3px 10px;letter-spacing:.08em}
.leds{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}
.ledbox{flex:1 1 150px;display:flex;align-items:center;gap:9px;border:1px solid #1e293b;background:rgba(2,6,23,.5);border-radius:10px;padding:8px 11px}
.led,.dot{width:10px;height:10px;border-radius:99px;flex-shrink:0}
.dot{width:8px;height:8px;margin-top:5px}
.g{background:#34d399;box-shadow:0 0 8px rgba(52,211,153,.7)}
.a{background:#fbbf24;box-shadow:0 0 8px rgba(251,191,36,.7)}
.r{background:#ef4444;box-shadow:0 0 8px rgba(239,68,68,.7)}
.u{background:#475569}.b{background:#38bdf8}
.ledbox .k{font-size:8px;font-weight:800;letter-spacing:.16em;color:#64748b;text-transform:uppercase}
.ledbox .v{font-size:11px;color:#e2e8f0;font-weight:600}
.card{border:1px solid #1e293b;background:rgba(15,23,42,.45);border-radius:14px;margin-bottom:12px;overflow:hidden}
.card>.hd{display:flex;align-items:center;gap:9px;padding:10px 15px;border-bottom:1px solid rgba(30,41,59,.7)}
.card>.hd h2{font-size:10.5px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#cbd5e1}
.card>.hd .src{font:400 9px ui-monospace,Menlo,monospace;color:#475569}
.card>.bd{padding:12px 15px}
.row{display:flex;gap:10px;padding:6px 0;border-bottom:1px solid rgba(30,41,59,.4);font-size:12px;line-height:1.55}
.row:last-child{border-bottom:0}
.row .tag{margin-left:auto;font:400 8.5px ui-monospace,Menlo,monospace;color:#475569;flex-shrink:0;padding-top:3px}
.dim{color:#64748b}
.bluf{border:1px solid rgba(139,92,246,.35);background:rgba(139,92,246,.07);border-radius:12px;padding:12px 15px;margin-bottom:12px}
.bluf .t{font-size:9.5px;font-weight:800;letter-spacing:.16em;color:#a78bfa;text-transform:uppercase;margin-bottom:7px}
.bluf li{font-size:12.5px;color:#e2e8f0;line-height:1.6;margin-left:16px;margin-bottom:4px}
.bluf .w{font-size:11px;color:#94a3b8;margin-top:6px}
.metar{background:#020617;border:1px solid #1e293b;border-radius:8px;padding:7px 10px;font:11px ui-monospace,Menlo,monospace;color:#7dd3fc;overflow-x:auto;white-space:nowrap;margin-bottom:8px}
.tafbar{display:flex;height:20px;border-radius:6px;overflow:hidden;margin:4px 0 3px}
.seg{display:flex;align-items:center;justify-content:center;font:800 8px ui-monospace,Menlo,monospace;letter-spacing:.06em;overflow:hidden}
.vfr{background:#059669;color:#022c22}.mvfr{background:#0284c7;color:#082f49}.ifr{background:#dc2626;color:#fff}.lifr{background:#c026d3;color:#fff}.ukn{background:#334155;color:#94a3b8}
.axis{display:flex;justify-content:space-between;font:8px ui-monospace,Menlo,monospace;color:#475569;margin-bottom:6px}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.chip{font:700 10px ui-monospace,Menlo,monospace;border:1px solid #334155;color:#94a3b8;border-radius:6px;padding:3px 8px}
.chip.warn{border-color:rgba(251,191,36,.5);color:#fcd34d;background:rgba(251,191,36,.08)}
.chip.bad{border-color:rgba(239,68,68,.5);color:#fca5a5;background:rgba(239,68,68,.08)}
.tlwrap{margin-top:12px;padding-top:10px;border-top:1px solid rgba(30,41,59,.6)}
.tlhead{font-size:8.5px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#64748b;margin-bottom:6px}
.tlrow{display:grid;grid-template-columns:96px 1fr;align-items:center;margin-bottom:5px}
.tllab{font-size:9px;color:#94a3b8;padding-right:8px;text-align:right;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.tltrack{position:relative;height:15px;background:rgba(30,41,59,.35);border-radius:4px}
.bar{position:absolute;top:2px;bottom:2px;border-radius:3px;font:700 7.5px ui-monospace,Menlo,monospace;display:flex;align-items:center;padding:0 4px;white-space:nowrap;overflow:hidden}
.bar.red{background:rgba(239,68,68,.22);border:1px solid rgba(239,68,68,.55);color:#fca5a5}
.bar.amb{background:rgba(251,191,36,.2);border:1px solid rgba(251,191,36,.5);color:#fcd34d}
.bar.sky{background:rgba(56,189,248,.18);border:1px solid rgba(56,189,248,.45);color:#7dd3fc}
.bar.sched{background:transparent;border:1px dashed rgba(148,163,184,.7);color:#94a3b8}
.otl{border:1px solid #1e293b;background:rgba(15,23,42,.5);border-radius:14px;padding:12px 14px;margin-bottom:12px}
.otl-axis{position:relative;height:13px;margin-left:96px;margin-bottom:3px}
.otl-tick{position:absolute;transform:translateX(-50%);font:8px ui-monospace,Menlo,monospace;color:#475569;white-space:nowrap}
.otl-tick.day{color:#cbd5e1;font-weight:800}
.otl-track{overflow:hidden}
.otl-temp{height:40px}
.otl-best{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:10px}@media(max-width:640px){.otl-best{grid-template-columns:1fr}}
.otl-svg{position:absolute;inset:0;width:100%;height:100%}
.otl-n{position:absolute;top:0;bottom:0}
.otl-n.civil{background:rgba(30,27,75,.25)}.otl-n.nautical{background:rgba(30,27,75,.45)}.otl-n.night{background:rgba(30,27,75,.7)}
.otl-unk{position:absolute;left:6px;top:2px;font-size:8.5px;color:#64748b;font-style:italic;white-space:nowrap}
.bar.dash{border-style:dashed}
.bar.ok{background:rgba(52,211,153,.08);border:1px solid rgba(52,211,153,.3);color:#6ee7b7}
.bar.c-vfr{background:rgba(52,211,153,.18);border:1px solid rgba(52,211,153,.45);color:#a7f3d0}
.bar.c-mvfr{background:rgba(56,189,248,.28);border:1px solid rgba(56,189,248,.6);color:#e0f2fe}
.bar.c-ifr{background:rgba(239,68,68,.28);border:1px solid rgba(239,68,68,.6);color:#fee2e2}
.bar.c-lifr{background:rgba(217,70,239,.32);border:1px solid rgba(217,70,239,.65);color:#fae8ff}
.otl-sum{font-size:11.5px;color:#94a3b8}
.otl-win{margin:4px 0 0 16px;font-size:11.5px;color:#e2e8f0;line-height:1.55}
.otl-win li.a::marker{color:#fbbf24}.otl-win li.r::marker{color:#ef4444}.otl-win li.g::marker{color:#34d399}
.conflict{margin-top:8px;border:1px solid rgba(239,68,68,.35);background:rgba(239,68,68,.06);border-radius:8px;padding:7px 10px;font-size:11px;color:#fca5a5}
.foot{font:10px ui-monospace,Menlo,monospace;color:#475569;line-height:1.7;border-top:1px solid #1e293b;padding-top:12px;margin-top:18px}
.foot b{color:#94a3b8}
.mi{border:1px solid #1e293b;background:rgba(15,23,42,.5);border-radius:14px;padding:13px 15px;margin-bottom:12px}
.mi-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.mc{font:800 12px ui-monospace,Menlo,monospace;letter-spacing:.08em;padding:4px 11px;border-radius:8px}
.mc.fmc,.cappill.fmc{background:rgba(52,211,153,.15);color:#6ee7b7;border:1px solid rgba(52,211,153,.5)}
.mc.pmc,.cappill.pmc{background:rgba(251,191,36,.15);color:#fcd34d;border:1px solid rgba(251,191,36,.55)}
.mc.nmc,.cappill.nmc{background:rgba(239,68,68,.16);color:#fca5a5;border:1px solid rgba(239,68,68,.55)}
.mc.ukn,.cappill.ukn{background:rgba(71,85,105,.2);color:#94a3b8;border:1px solid #334155}
.mi-sub{font:600 10px ui-monospace,Menlo,monospace;color:#64748b}
.ccir{display:flex;flex-direction:column;gap:5px;margin:10px 0 4px}
.ccir-row{display:flex;align-items:center;gap:8px;border:1px solid rgba(239,68,68,.4);background:rgba(239,68,68,.08);border-radius:8px;padding:6px 10px;font-size:11.5px;color:#fecaca}
.ccir-row b{color:#fee2e2;font:800 8px ui-monospace,Menlo,monospace;letter-spacing:.05em;border:1px solid rgba(239,68,68,.5);border-radius:4px;padding:1px 5px}
.mi-sh{font:800 9px ui-monospace,Menlo,monospace;letter-spacing:.14em;text-transform:uppercase;color:#94a3b8;margin:12px 0 6px}
.capgrid{display:flex;flex-direction:column;gap:4px}
.caprow{display:flex;align-items:center;gap:9px;font-size:11.5px}
.cappill{font:800 8px ui-monospace,Menlo,monospace;padding:2px 6px;border-radius:5px;flex-shrink:0;width:38px;text-align:center}
.capname{font-weight:700;color:#e2e8f0;flex-shrink:0;width:180px}
.capdrv{color:#94a3b8}
.fus{color:#c4b5fd;font-weight:700}
.lf{border:1px solid #1e293b;border-radius:10px;padding:9px 11px;margin-bottom:7px}
.lf-nmc{border-left:3px solid #ef4444}.lf-pmc{border-left:3px solid #fbbf24}.lf-ukn{border-left:3px solid #475569}
.lf-h{font-size:12px;color:#f1f5f9;display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.lf-id{font:800 10px ui-monospace,Menlo,monospace;color:#64748b}
.lf-src{font:700 8px ui-monospace,Menlo,monospace;color:#7dd3fc;text-transform:uppercase;border:1px solid #334155;border-radius:4px;padding:1px 5px}
.lf-win{margin-left:auto;font:600 9.5px ui-monospace,Menlo,monospace;color:#94a3b8}
.lf-b{font-size:11.5px;color:#cbd5e1;line-height:1.5;margin-top:3px}
.lf-b b{color:#64748b;font-weight:700}
.lf-ask b,.lf-ask{color:#fcd34d}
.bluf .ask{color:#fcd34d;margin-top:5px}
.supp{font:800 9px ui-monospace,Menlo,monospace;letter-spacing:.16em;text-transform:uppercase;color:#475569;margin:16px 0 8px;border-top:1px solid #1e293b;padding-top:12px}
@media print{body{background:#fff;color:#111}.card,.mast,.bluf,.mi,.lf{border-color:#bbb;background:#fff}}`;

export function renderSitrepHtml(p: SitrepPayload, read: { bluf: string[]; watch: string[]; asks?: string[] } | null): string {
  const stamp = `${p.generatedAt.slice(0, 10)} ${p.generatedAt.slice(11, 16)}Z`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SITREP — ${esc(p.base.icao)} — ${esc(stamp)}</title>
<style>
${SITREP_CSS}
</style>
</head>
<body>
${sitrepBodyHtml(p, read)}
</body>
</html>`;
}

/** The SITREP's body — the whole report inside `<div class="wrap">`, styled
 *  by SITREP_CSS. renderSitrepHtml wraps it in a document; the snapshot
 *  nests one per base. */
export function sitrepBodyHtml(p: SitrepPayload, read: { bluf: string[]; watch: string[]; asks?: string[] } | null): string {
  const nowMs = Date.parse(p.generatedAt);
  const stamp = `${p.generatedAt.slice(0, 10)} ${p.generatedAt.slice(11, 16)}Z`;
  const mi = p.mission;
  const miState = CAP_HTML[mi.state] ?? CAP_HTML.unknown;

  // Mission-impact block — leads the leadership product.
  const ccirHtml = mi.ccir.length > 0
    ? `<div class="ccir">${mi.ccir.map((c) => `<div class="ccir-row"><b>CCIR</b> ${esc(c.text)}</div>`).join("")}</div>`
    : "";
  const capHtml = mi.functions.map((f) => {
    const cap = CAP_HTML[f.capability] ?? CAP_HTML.unknown;
    return `<div class="caprow"><span class="cappill ${cap.cls}">${cap.label}</span><span class="capname">${esc(f.label)}</span><span class="capdrv">${esc(f.driver)}${f.window ? ` · ${esc(f.window)}` : ""}${f.derived ? ' <span class="fus">◆ derived</span>' : ""}</span></div>`;
  }).join("");
  const limfacHtml = mi.limfacs.map((l) => {
    const cap = CAP_HTML[l.capability] ?? CAP_HTML.unknown;
    return `<div class="lf lf-${cap.cls}"><div class="lf-h"><span class="lf-id">${esc(l.id)}</span> <b>${esc(l.fnLabel)} — ${cap.label}</b> <span class="lf-src">${l.source === "manual" ? "commander" : "auto"}${l.ccir ? " · CCIR" : ""}</span>${l.window ? `<span class="lf-win">${esc(l.window)}${l.stale ? " ⏳ window passed" : ""}</span>` : ""}</div>`
      + `<div class="lf-b"><b>Driver:</b> ${esc(l.driver)}</div>`
      + `<div class="lf-b"><b>Impact:</b> ${esc(l.impact)}</div>`
      + (l.mitigation ? `<div class="lf-b"><b>Mitigation:</b> ${esc(l.mitigation)}</div>` : "")
      + (l.ask ? `<div class="lf-b lf-ask"><b>Ask:</b> ${esc(l.ask)}</div>` : "")
      + `</div>`;
  }).join("");
  const missionHtml = `<div class="mi">
<div class="mi-top"><span class="mc ${miState.cls}">${miState.label} · ${esc(({fmc:"Fully",pmc:"Partially",nmc:"Non-",unknown:"Status"} as Record<string,string>)[mi.state] ?? "")} Mission Capable</span>
<span class="mi-sub">${mi.limfacs.length} active LIMFAC${mi.limfacs.length === 1 ? "" : "s"}</span></div>
${ccirHtml}
<div class="mi-sh">Mission capability by function</div>
<div class="capgrid">${capHtml}</div>
${limfacHtml ? `<div class="mi-sh">LIMFAC register</div>${limfacHtml}` : ""}
</div>`;

  // ── masthead LED texts (same derivations as the pane's status strip) ──
  const wxText = p.weather.now
    ? `${p.weather.now.flightCategory}${p.weather.tafWorst && p.weather.tafWorst.worst !== p.weather.now.flightCategory ? ` → ${p.weather.tafWorst.worst} fcst` : ""}`
    : "no METAR";
  const opsText = p.ops.fieldClosed ? "FIELD CLOSED (NOTAM)"
    : p.ops.closure?.next ? `open now — closure scheduled ${p.ops.closure.next}`
    : p.ops.limiting ? "limiting NOTAM active"
    : p.ops.configured && p.ops.live ? `${p.ops.notamCount} NOTAMs, none limiting`
    : "DAIP unavailable — UNKNOWN";
  const thrText = p.threats.fp ? p.threats.fp.topDriver : "assessment unavailable";
  const infraText = !p.infra.internet.live && !p.infra.nas?.live ? "sensors unreachable — UNKNOWN"
    : p.infra.internet.led === "r" || p.infra.internet.led === "a" ? "internet degradation detected"
    : p.infra.nas?.nearby.some((x) => x.kind === "closure" || x.kind === "groundStop") ? "NAS program nearby"
    : p.infra.powerNews.length > 0 ? "power reporting in local news"
    : "no degradation detected";

  const specText = spectrumShort(p.spectrum);

  const mastLeds = ([
    ["Weather", p.status.wx, wxText],
    ["Ops / Airfield", p.status.ops, opsText],
    ["Threat", p.status.threat, thrText],
    ["Infrastructure", p.status.infra, infraText],
    ["Spectrum", p.status.spectrum ?? "u", specText],
  ] as [string, Led, string][])
    .map(([k, l, v]) => `<div class="ledbox">${ledDot(l)}<div><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div></div></div>`)
    .join("");

  // ── BLUF ── (now also carries the leadership "asks")
  const blufHtml = read && read.bluf.length > 0
    ? `<div class="bluf"><div class="t">Commander's Read — BLUF</div><ul>${read.bluf.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>${
        (read.asks && read.asks.length > 0) ? `<p class="w ask"><b>Asks to leadership:</b> ${read.asks.map(esc).join(" · ")}</p>` : ""
      }${
        read.watch.length > 0 ? `<p class="w"><b>Watch:</b> ${read.watch.map(esc).join(" · ")}</p>` : ""
      }</div>`
    : "";

  // ── weather ──
  const horizon24 = 24 * 3600_000;
  const tafBar = p.weather.tafSegments.length > 0
    ? `<div class="tafbar">${p.weather.tafSegments.map((s) => {
        const w = Math.max(1, ((Math.min(s.toMs, nowMs + horizon24) - Math.max(s.fromMs, nowMs)) / horizon24) * 100);
        return `<div class="seg ${CAT_CLS[s.cat]}" style="width:${w.toFixed(1)}%">${s.cat}</div>`;
      }).join("")}</div><div class="axis"><span>${esc(zhm(nowMs))}</span><span>+6h</span><span>+12h</span><span>+18h</span><span>+24h</span></div>`
    : "";
  const weatherRows: string[] = [];
  if (!p.weather.live && !p.weather.metarRaw) weatherRows.push(row("u", "<b>AWC unreachable</b> — current conditions UNKNOWN, not clear", "AWC"));
  for (const a of p.weather.alerts) {
    weatherRows.push(row(a.lifeThreatening || a.severity === "Extreme" ? "r" : "a", `<b>${esc(a.event)}</b> [${esc(a.severity)}${a.lifeThreatening ? " / LIFE-THREAT" : ""}] — ${esc(a.headline.slice(0, 180))}`, "NWS"));
  }
  // Icing at the field and on approach, then crosswind on the best runway.
  const ice = p.weather.icing;
  if (ice) {
    weatherRows.push(row(ice.level, `<b>Icing (field + approach to 10,000 ft AGL):</b> ${esc(ice.summary)}${ice.freezingLevel ? ` · freezing level ${ice.freezingLevel.msl.toLocaleString("en-US")} ft MSL` : ""}`, "icing"));
    for (const d of ice.drivers.slice(1, 6)) weatherRows.push(row(d.tone === "i" ? "b" : d.tone, esc(d.text), d.source));
  }
  const tb = p.weather.turbulence;
  if (tb) {
    weatherRows.push(row(tb.level, `<b>Turbulence / wind shear (field + approach):</b> ${esc(tb.summary)}`, "turb"));
    for (const d of tb.drivers.slice(1, 4)) weatherRows.push(row(d.tone === "i" ? "b" : d.tone, esc(d.text), d.source));
  }
  const xwo = p.weather.crosswind;
  if (xwo) {
    weatherRows.push(row(xwo.level, `<b>Crosswind (best runway, 24 h, advisory):</b> ${xwo.now ? `now RWY ${esc(xwo.now.ident)} x${xwo.now.crossKt}${xwo.now.gustCrossKt ? `G${xwo.now.gustCrossKt}` : ""}kt · ` : ""}${esc(xwo.summary)}`, xwo.source === "model" ? "model" : "TAF"));
  }
  const o72 = p.weather.outlook72;
  if (o72?.live) {
    weatherRows.push(row(o72.flagged ? "a" : "b", `<b>72-h outlook (6-h blocks, model planning-grade):</b> ${esc(o72.summary)}`, "model"));
    for (const d of o72.days) {
      const cells = d.blocks.map((b) => `${String(new Date(b.fromMs).getUTCHours()).padStart(2, "0")}Z ${esc(wmoWordShort(b.code))}${b.windKt != null ? ` ${b.windDir != null ? String(b.windDir).padStart(3, "0") : "VRB"}/${b.windKt}${b.gustKt != null && b.gustKt > b.windKt + 4 ? `G${b.gustKt}` : ""}kt` : ""}${b.precipPct != null ? ` ${b.precipPct}%` : ""}${b.taf ? ` [${b.taf}]` : ""}${b.flags.length ? " ⚠" : ""}`).join(" · ");
      weatherRows.push(row("b", `${esc(d.date.slice(5))}Z: ${d.hiC ?? "?"}/${d.loC ?? "?"}°C · ${cells}`, "model"));
    }
  } else if (p.weather.outlook.length > 0) {
    weatherRows.push(row("b", `Outlook: ${p.weather.outlook.map((d) => `${esc(d.date.slice(5))} ${d.hiF ?? "?"}/${d.loF ?? "?"}°F precip ${d.precipPct ?? "?"}%`).join(" · ")}`, "Open-Meteo"));
  }
  if (p.weather.tafSkill && p.weather.tafSkill.paired > 0) {
    weatherRows.push(row(p.weather.tafSkill.warn ? "a" : "b", `Verified: ${esc(p.weather.tafSkill.label)}`, "app history"));
  }
  weatherRows.push(row("b", `☉ ${hh(p.astro.sunriseZ)}–${hh(p.astro.sunsetZ)} · civil ${hh(p.astro.civilDawnZ)}/${hh(p.astro.civilDuskZ)} · ☽ ${p.astro.moon.illumPct}% ${esc(p.astro.moon.phaseName)}`, "astro"));

  // ── ops ──
  const opsRows: string[] = [];
  if (!p.ops.configured || !p.ops.live) {
    opsRows.push(row("u", "<b>DAIP NOTAM feed unreachable</b> — airfield status UNKNOWN, not clear", "DAIP"));
  } else {
    opsRows.push(row(p.ops.fieldClosed ? "r" : p.ops.limiting ? "a" : "g",
      `<b>Field ${p.ops.fieldClosed ? "CLOSED (NOTAM)" : p.ops.closure?.next ? `OPEN now — closure scheduled ${esc(p.ops.closure.next)}` : p.ops.closure?.indeterminate ? "OPEN? — AD closure NOTAM, schedule not parsed" : p.ops.limiting ? "OPEN — limiting NOTAM active" : "OPEN"}</b> · ${p.ops.notamCount} active NOTAMs${p.ops.capability ? ` · longest runway ${p.ops.capability.lengthFt.toLocaleString()} ft ${esc(p.ops.capability.surface)} (${esc(p.ops.capability.cls)})` : ""}`,
      "DAIP"));
  }
  for (const g of p.ops.groups) {
    for (const n of g.items.slice(0, 4)) {
      opsRows.push(row(n.amber ? "a" : "u", `${n.amber ? "<b>" : ""}[${esc(g.label)}] ${esc(n.text.slice(0, 200))}${n.amber ? "</b>" : ""}`, "DAIP"));
    }
  }
  if (p.ops.lift) opsRows.push(row(p.ops.lift.high ? "a" : "b", `Lift: ${esc(p.ops.lift.label)}`, "ADS-B"));
  if (p.ops.fuel) {
    if (!p.ops.fuel.live) opsRows.push(row("u", "<b>Fuel NOTAMs:</b> feed unreachable — UNKNOWN, not clear", "DAIP"));
    else if (!p.ops.fuel.items.length) opsRows.push(row("g", `<b>Fuel NOTAMs:</b> none referencing ${esc(p.base.icao)}`, "DAIP"));
    else for (const t of p.ops.fuel.items) opsRows.push(row("a", `<b>Fuel:</b> ${esc(t)}`, "DAIP"));
    if ((p.ops.fuel.more ?? 0) > 0) opsRows.push(row("a", `+${p.ops.fuel.more} more fuel NOTAMs referencing ${esc(p.base.icao)}`, "DAIP"));
  }
  if (p.tempo && p.tempo.lines.length) opsRows.push(row("b", `Tempo (of observed days): ${esc(p.tempo.lines.join(" · "))}`, "app history"));
  if (p.ops.center) {
    opsRows.push(p.ops.center.live
      ? row(p.ops.center.count > 0 ? "u" : "g", `Center (${esc(p.ops.center.code)} ARTCC): ${p.ops.center.count} active enroute NOTAMs`, "DAIP")
      : row("u", `Center (${esc(p.ops.center.code)} ARTCC) UNREACHABLE — UNKNOWN`, "DAIP"));
  }
  const windChips = p.ops.runwayWinds.length > 0
    ? `<div class="chips">${p.ops.runwayWinds.map((r) =>
        `<span class="chip${r.flag === "r" ? " bad" : r.flag === "a" ? " warn" : ""}">RWY ${esc(r.ident)} · ${r.headKt >= 0 ? `head ${r.headKt}` : `TAIL ${-r.headKt}`} · x${r.crossKt}${r.gustCrossKt ? `G${r.gustCrossKt}` : ""}kt</span>`
      ).join("")}</div>`
    : "";

  // closure-window timeline (48 h), same pure math as the pane
  const windows = closureWindows(p.ops.groups.flatMap((g) => g.items), nowMs, 48);
  const conflicts = windowConflicts(windows, p.weather.tafSegments);
  const rowsByLabel = new Map<string, typeof windows>();
  for (const w of windows) {
    const arr = rowsByLabel.get(w.label) ?? [];
    arr.push(w);
    rowsByLabel.set(w.label, arr);
  }
  const span48 = 48 * 3600_000;
  const timelineHtml = windows.length > 0
    ? `<div class="tlwrap"><div class="tlhead">Closure windows — next 48 h (Z)</div>` +
      `<div class="axis axis48"><span>${esc(zhm(nowMs))}</span><span>+12h</span><span>+24h</span><span>+36h</span><span>+48h</span></div>` +
      [...rowsByLabel.entries()].map(([label, ws]) =>
        `<div class="tlrow"><div class="tllab">${esc(label)}</div><div class="tltrack">${ws.map((w) => {
          const left = ((w.fromMs - nowMs) / span48) * 100;
          const width = Math.max(1.5, ((w.toMs - w.fromMs) / span48) * 100);
          // A published schedule the parser couldn't read must not print as a
          // solid CLOSED block on a page the recipient can't interrogate.
          const cls = w.indeterminate ? "sched"
            : w.kind === "closure" ? "red" : w.kind === "unserviceable" ? "amb" : "sky";
          const lbl = w.indeterminate ? "SCHED — see NOTAM" : windowRangeLabel(w, nowMs);
          const tip = w.indeterminate
            ? `${w.text} · schedule published in the NOTAM, times not parsed`
            : w.recurring ? `${w.text} · recurring window` : w.text;
          return `<span class="bar ${cls}" style="left:${left.toFixed(1)}%;width:${width.toFixed(1)}%" title="${esc(tip)}">${width > 12 ? esc(lbl) : ""}</span>`;
        }).join("")}</div></div>`
      ).join("") +
      conflicts.map((c) => `<div class="conflict">⚠ <b>Window conflict:</b> ${esc(c)}</div>`).join("") +
      `</div>`
    : "";

  // ── threats ──
  const threatRows: string[] = [];
  if (p.threats.fp) {
    const sev: Led = p.threats.fp.composite === "red" ? "r" : p.threats.fp.composite === "amber" ? "a" : "g";
    threatRows.push(row(sev, `<b>FP composite: ${esc(p.threats.fp.composite.toUpperCase())}</b> — ${esc(p.threats.fp.topDriver)}`, "FP"));
    for (const ax of p.threats.fp.axes) {
      if (ax.severity !== "green" && ax.severity !== "unknown") threatRows.push(row(ax.severity === "red" ? "r" : "a", `${esc(ax.key)}: ${esc(ax.summary.slice(0, 140))}`, "FP"));
    }
  } else {
    threatRows.push(row("u", "Force Protection assessment unavailable this cycle — UNKNOWN", "FP"));
  }
  const notRead = (name: string) => !!p.partial?.includes(name);
  threatRows.push(notRead("disasters")
    ? row("u", "Natural disasters not read in time this pass — UNKNOWN, not clear", "GDACS")
    : p.threats.disasters.length === 0
    ? row("g", "No natural disasters within 500 km", "GDACS")
    : p.threats.disasters.map((d) => row(d.severity === "red" ? "r" : "a", `<b>${esc(d.type)}</b> ${d.km} km — ${esc(d.title.slice(0, 140))}`, "GDACS")).join(""));
  threatRows.push(p.threats.news.length === 0 && p.threats.newsLive === false
    ? row("u", "Local reporting not read this pass (GDELT busy or down) — UNKNOWN, not quiet", "GDELT")
    : p.threats.news.length === 0
    ? row("g", `Nothing impact-relevant in local reporting (${p.threats.newsScanned} scanned)`, "GDELT")
    : p.threats.news.map((n) => row("a", `${esc(n.title.slice(0, 160))} <span class="dim">(matched: ${n.matched.map(esc).join(", ")})</span>`, "GDELT")).join(""));

  // ── infrastructure ──
  const infraRows: string[] = [];
  if (p.infra.internet.live) {
    infraRows.push(row(p.infra.internet.led, `<b>Internet (${esc(p.infra.internet.entity ?? "region")}):</b> ${
      p.infra.internet.led === "g" ? "no macro degradation" : p.infra.internet.led === "u" ? "insufficient signal data" : "degradation detected"
    } — ${p.infra.internet.series.map((s) => `${esc(s.label)} −${s.dropPct ?? "?"}%`).join(" · ")}`, "IODA"));
  } else {
    infraRows.push(row("u", "<b>Internet:</b> IODA unreachable — UNKNOWN", "IODA"));
  }
  if (p.infra.nas) {
    infraRows.push(p.infra.nas.live
      ? row(p.infra.nas.nearby.some((x) => x.kind === "closure" || x.kind === "groundStop") ? "a" : "g",
          `<b>NAS:</b> ${p.infra.nas.counts.groundStops} ground stops · ${p.infra.nas.counts.groundDelays} ground delays · ${p.infra.nas.counts.closures} closures nationally${p.infra.nas.nearby.length === 0 ? " — none within 250 km" : ""}`, "FAA")
      : row("u", "<b>NAS status:</b> unreachable — UNKNOWN", "FAA"));
    for (const x of p.infra.nas.nearby) {
      infraRows.push(row(x.kind === "closure" || x.kind === "groundStop" ? "a" : "u",
        `<b>${x.kind === "groundStop" ? "GROUND STOP" : x.kind === "closure" ? "CLOSURE" : x.kind === "groundDelay" ? "Ground delay" : "Delay"}</b> ${esc(x.airport)} · ${x.km} km — ${esc(x.reason)}${x.detail ? ` · ${esc(x.detail)}` : ""}`, "FAA"));
    }
  }
  infraRows.push(p.infra.powerNews.length > 0
    ? p.infra.powerNews.map((n) => row("a", `<b>Power:</b> ${esc(n.title.slice(0, 150))}`, "news")).join("")
    : row("u", "<b>Power:</b> no outage reporting in local news — news-derived, absence ≠ verified clear", "news"));

  // ── spectrum ──
  const specRows: string[] = [];
  const sp = p.spectrum;
  if (sp) {
    specRows.push(sp.pnt.live
      ? row(sp.pnt.cellLevel >= 2 ? "r" : sp.pnt.cellLevel === 1 ? "a" : "g", `<b>PNT at the field:</b> ${sp.pnt.cellLevel >= 2 ? "inside a HIGH GPS-interference cell — GPS approaches unreliable, brief ILS/TACAN alternates" : sp.pnt.cellLevel === 1 ? "inside a moderate GPS-interference cell — verify RAIM" : "no GPS interference reported"} <span class="dim">(${esc(sp.pnt.date || "latest")}, ADS-B-derived)</span>`, "GPSJam")
      : row("u", "<b>PNT:</b> GPSJam unreachable — UNKNOWN", "GPSJam"));
    for (const t of sp.pnt.raim) specRows.push(row("a", `<b>RAIM:</b> ${esc(t)}`, "DAIP"));
    const gn = sp.pnt.notams;
    if (gn && !gn.live) specRows.push(row("u", "<b>GPS NOTAMs:</b> DAIP GPS/WAAS list unreachable — UNKNOWN, not clear", "DAIP GPS"));
    else if (gn) {
      if (!gn.items.length) specRows.push(row("g", `<b>GPS NOTAMs:</b> no GPS test or interference NOTAM reaches ${esc(p.base.icao)}`, "DAIP GPS"));
      for (const n of gn.items) specRows.push(row(n.amber ? "a" : "b", `<b>GPS NOTAM:</b> ${esc(fieldGpsLine(n))}`, "DAIP GPS"));
      const pl = prnLine(gn.prns);
      if (pl) specRows.push(row("b", `<b>Constellation:</b> ${esc(pl)}`, "DAIP GPS"));
    }
    if (sp.spaceWx.live && sp.spaceWx.now) {
      const n = sp.spaceWx.now;
      const w = Math.max(n.R ?? 0, n.G ?? 0, sp.spaceWx.polar ? (n.S ?? 0) : 0);
      specRows.push(row(w >= 3 ? "r" : w >= 1 ? "a" : "g", `<b>Space weather now:</b> R${n.R ?? "?"} · S${n.S ?? "?"} · G${n.G ?? "?"}${sp.spaceWx.outlook.length ? ` <span class="dim">· outlook ${sp.spaceWx.outlook.map((d) => `${esc(d.date.slice(5))} R${d.R ?? "?"}/S${d.S ?? "?"}/G${d.G ?? "?"}`).join(" · ")}</span>` : ""}`, "SWPC"));
      for (const imp of sp.spaceWx.impacts) specRows.push(row(imp.led, `<b>${esc(imp.label)}:</b> ${esc(imp.now)}${imp.relevance === "not declared" ? ' <span class="dim">· not declared</span>' : ""} <span class="dim">· outlook: ${esc(imp.outlook)}</span>`, "SWPC"));
    } else {
      specRows.push(row("u", "<b>Space weather:</b> NOAA SWPC unreachable — HF / GPS / SATCOM impact UNKNOWN", "SWPC"));
    }
    if (!sp.edge.declared) specRows.push(row("u", "<b>Edge exposure:</b> no vendors declared — UNKNOWN", "KEV"));
    else if (!sp.edge.live) specRows.push(row("u", "<b>Edge exposure:</b> KEV catalog unreachable — UNKNOWN", "KEV"));
    else if (sp.edge.hits.length === 0) specRows.push(row("g", `<b>Edge exposure:</b> no new KEV entries for ${esc(sp.edge.vendors.join(", "))} (14 d)`, "KEV"));
    for (const h of sp.edge.hits) specRows.push(row(h.ransomware ? "r" : "a", `<b>${esc(h.cve)}</b> ${esc(h.vendor)} ${esc(h.product)} — ${esc(h.name.slice(0, 120))}${h.ransomware ? " · known ransomware use" : ""} <span class="dim">· added ${esc(h.dateAdded)}</span>`, "KEV"));
    const cadence = (sp.edge.cadence ?? []).filter((c) => c.normalPerWeek != null);
    if (cadence.length) specRows.push(row("b", `KEV cadence: ${esc(cadence.map((c) => c.label).join(" · "))}`, "app history"));
  } else {
    specRows.push(row("u", "Spectrum not assessed in this snapshot", "—"));
  }

  const card = (led: Led, title: string, src: string, body: string) =>
    `<div class="card"><div class="hd">${ledDot(led)}<h2>${esc(title)}</h2><span class="src">${esc(src)}</span></div><div class="bd">${body}</div></div>`;

  return `<div class="wrap">
<div class="mast">
<h1>SITREP — ${esc(p.base.icao)} · ${esc(p.base.label)}</h1>
<p class="sub">Operational support situation report · compiled from open sources by DEAD Dashboard</p>
<span class="stamp">SNAPSHOT AS OF ${esc(stamp)} — NOT LIVE</span>
<div class="leds">${mastLeds}</div>
</div>
${blufHtml}
${missionHtml}
${opsTimelineHtml(p.weather.timeline72, timelineClosures(p.ops.groups.flatMap((g) => g.items), nowMs, 72))}
<div class="supp">Supporting detail</div>
${card(p.status.wx, "Weather", "AWC METAR/TAF · NWS · Open-Meteo", `${p.weather.metarRaw ? `<div class="metar">${esc(p.weather.metarRaw)}</div>` : ""}${tafBar}${weatherRows.join("")}`)}
${card(p.status.ops, "Ops / Airfield", "DAIP NOTAMs · OurAirports", `${opsRows.join("")}${windChips}${timelineHtml}`)}
${card(p.status.threat, "Threats", "Force Protection · GDACS/USGS · GDELT", threatRows.join(""))}
${card(p.status.infra, "Infrastructure", "IODA · FAA NAS · USGS · news", infraRows.join(""))}
${card(p.status.spectrum ?? "u", "Spectrum", "GPSJam · DAIP RAIM · NOAA SWPC · CISA KEV", specRows.join(""))}
<p class="foot">
<b>Provenance:</b> compiled entirely from open/public sources (NWS AWC · DoD DAIP NOTAMs · GDACS/USGS · GDELT · IODA Georgia Tech · FAA NAS · Open-Meteo · OurAirports).
<b>Discipline:</b> any unreachable source reads UNKNOWN — never implied-clear. Advisory planning data, not flight guidance.<br>
Snapshot generated ${esc(stamp)} by DEAD Dashboard · this file is static and self-contained — no network access, no scripts, safe to open offline.
</p>
</div>`;
}
