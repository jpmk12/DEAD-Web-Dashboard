"use client";

// The force-posture AXES for one watched country or base — conflict, aviation
// weather, GPS / comms, airspace / NOTAM, civil / diplomatic, hazard — each
// with its severity, the signals that set it and the sources behind them.
// This was the expanded card of the Force posture rail beside the map; OSINT
// phase 4 moved the rail's content to the places it belongs (the country page
// here; the chronicity / escalated chips on the command's country rows).

import type { ForceAssessment, ForceCategory } from "@/lib/forceProtection";
import { SEVERITY_DOT } from "@/lib/severity";
import { ExternalLinkIcon } from "@/lib/icons";

const CAT_LABEL: Record<ForceCategory, string> = {
  conflict: "Conflict", weather: "Aviation Wx", gps: "GPS / Comms", airspace: "Airspace / NOTAM", civil: "Civil / Diplomatic", hazard: "Hazard",
};

export default function PostureAxes({ a, title }: { a: ForceAssessment; title?: string }) {
  return (
    <div className="space-y-1" data-posture-axes>
      {title && <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{title}</p>}
      <ul className="space-y-1">
        {a.categories.map((c) => (
          <li key={c.category} className="text-[11.5px] leading-snug">
            <span style={{ color: SEVERITY_DOT[c.severity] }} className="mr-1">●</span>
            <span className="text-slate-300 font-semibold">{CAT_LABEL[c.category]}</span>
            <span className={c.severity === "unknown" ? "text-slate-400" : "text-slate-500"}>
              {" — "}{c.signals.length ? c.signals.join("; ") : c.severity === "unknown" ? "UNKNOWN — a feed did not answer, not clear" : c.severity}
            </span>
            {c.links?.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="ml-1.5 text-[10px] text-violet-300/80 hover:text-violet-200 whitespace-nowrap" title={`Open ${l.label}`}>{l.label} <ExternalLinkIcon size={11} className="inline -mt-px" /></a>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
