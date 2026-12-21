// One-tap "send the snapshot now" (client). Used by the Glance header button.
// The server builds and sends in the background; this polls the send log
// until the send finishes and reports how it went. Without a confirmed work
// address it opens Preferences → Connections instead of failing silently.

import { toast } from "./feedback";

let inFlight = false;

export async function publishSnapshot(): Promise<void> {
  if (inFlight) { toast.info("A snapshot is already on its way."); return; }
  inFlight = true;
  try {
    const r = await fetch("/api/snapshot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "send" }) });
    const j = await r.json().catch(() => ({})) as { needsSetup?: boolean; error?: string; note?: string; to?: string; running?: boolean };
    if (j.needsSetup || r.status === 409) {
      toast.error("Set up the work address first — opening Preferences.");
      window.dispatchEvent(new CustomEvent("prefs:open", { detail: "connections" }));
      return;
    }
    if (r.status !== 202) { toast.error(j.error ?? `Could not start the send (HTTP ${r.status}).`); return; }
    toast.info(j.running ? "A send is already running." : (j.note ?? "Building and sending the snapshot — about a minute."));
    const started = Date.now();
    for (let i = 0; i < 36; i++) {
      await new Promise((res) => setTimeout(res, 5000));
      const g = await fetch("/api/snapshot", { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null) as
        | { sending?: boolean; log?: { at: string; kind: string; ok: boolean; to: string | null; error: string | null }[] }
        | null;
      if (!g || g.sending) continue;
      const last = g.log?.find((l) => l.kind === "snapshot" && Date.parse(l.at) >= started - 5000);
      // No row for THIS send yet (the job may not have registered when the
      // first poll ran): keep polling — never end with no word.
      if (!last) continue;
      if (last.ok) toast.ok(`Snapshot sent to ${last.to ?? "your work address"}.`);
      else toast.error(`The snapshot send failed: ${last.error ?? "unknown reason"}`);
      return;
    }
    toast.error("Still sending after 3 minutes — check Preferences → Connections for the outcome.");
  } catch {
    toast.error("The dashboard did not answer.");
  } finally {
    inFlight = false;
  }
}
