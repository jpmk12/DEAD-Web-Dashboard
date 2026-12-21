"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { scheduleLine, DEFAULT_SEND_TIME, DEFAULT_SEND_ZONE, AUTO_MAX_TRIES } from "@/lib/snapshotSchedule";

// The daily snapshot by email (Preferences → Connections). A self-contained
// HTML file of the dashboard — news, OSINT, weather, operations, economy,
// newsletters, the work calendar, reference tables — sent through your own
// Gmail to a work address you confirm with a code. Personal email and family
// information are never in it. Send now / Send a test / Download, and the
// automatic daily send (lib/snapshotScheduler.ts).

interface AutoSettings { enabled: boolean; time: string; zone: string; hasToken: boolean; day: string | null; ok: boolean; tries: number; attemptAt: string | null; error: string | null }
interface Settings { toAddress: string | null; confirmed: boolean; confirmedAt: string | null; pending: boolean; sections: string[]; auto?: AutoSettings }
interface LogRow { at: string; kind: string; ok: boolean; bytes: number | null; to: string | null; subject: string | null; error: string | null }
interface Body { settings: Settings; log: LogRow[]; available: { key: string; label: string }[]; sending: boolean; building: boolean }

const BTN = "text-[11px] font-mono px-2.5 py-1 rounded-lg border transition-colors disabled:opacity-40";
const BTN_GO = `${BTN} border-emerald-500/40 text-emerald-400 hover:border-emerald-500/70`;
const BTN_MUTED = `${BTN} border-slate-700 text-slate-400 hover:text-slate-200`;

const KIND_LABEL: Record<string, string> = { snapshot: "snapshot", auto: "daily", test: "test", confirm: "code" };

function when(iso: string): string {
  const d = new Date(iso);
  return `${d.toISOString().slice(5, 10)} ${d.toISOString().slice(11, 16)}Z`;
}

function kb(n: number | null): string {
  if (n == null) return "";
  return n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

export default function SnapshotPanel() {
  const [body, setBody] = useState<Body | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [addr, setAddr] = useState("");
  const [code, setCode] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "warn" | "err"; text: string } | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async (): Promise<Body | null> => {
    try {
      const r = await fetch("/api/snapshot", { cache: "no-store" });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.settings) { setLoadErr(j?.error ?? `HTTP ${r.status}`); return null; }
      setLoadErr(null);
      setBody(j as Body);
      return j as Body;
    } catch {
      setLoadErr("The dashboard did not answer.");
      return null;
    }
  }, []);

  useEffect(() => {
    load();
    return () => { if (pollRef.current) clearTimeout(pollRef.current); };
  }, [load]);

  // After Send now: re-read every 5 s until the send finishes (≤ 3 min).
  const watchSend = useCallback((tries = 0, since = Date.now()) => {
    if (pollRef.current) clearTimeout(pollRef.current);
    pollRef.current = setTimeout(async () => {
      const b = await load();
      // Only THIS send's row answers it — an earlier send's row is not news.
      const last = b?.log.find((l) => l.kind === "snapshot" && Date.parse(l.at) >= since - 5000);
      if ((b?.sending || !last) && tries < 36) { watchSend(tries + 1, since); return; }
      setBusy(null);
      if (last) setMsg(last.ok ? { tone: "ok", text: `Sent to ${last.to} (${kb(last.bytes)}).` } : { tone: "err", text: `The send failed: ${last.error ?? "unknown reason"}` });
    }, 5000);
  }, [load]);

  const post = async (payload: Record<string, unknown>) => {
    const r = await fetch("/api/snapshot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, j: j as { error?: string; note?: string; sections?: string[]; outcome?: string } };
  };

  const sendCode = async () => {
    setBusy("address"); setMsg(null);
    const { ok, status, j } = await post({ op: "address", to: addr.trim() });
    setBusy(null);
    if (!ok) { setMsg({ tone: "err", text: j.error ?? `HTTP ${status}` }); return; }
    setMsg({ tone: "ok", text: j.note ?? "Code sent." });
    setEditing(false); setCode("");
    load();
  };

  const confirm = async () => {
    setBusy("confirm"); setMsg(null);
    const { ok, j } = await post({ op: "confirm", code });
    setBusy(null);
    setMsg({ tone: ok ? "ok" : "warn", text: j.note ?? j.error ?? (ok ? "Confirmed." : "Not confirmed.") });
    if (ok) setCode("");
    load();
  };

  const forget = async () => {
    setBusy("forget"); setMsg(null);
    await post({ op: "forget" });
    setBusy(null); setAddr(""); setEditing(false);
    load();
  };

  const toggleSection = async (key: string) => {
    if (!body) return;
    const cur = new Set(body.settings.sections);
    if (cur.has(key)) cur.delete(key); else cur.add(key);
    if (cur.size === 0) { setMsg({ tone: "warn", text: "Keep at least one section." }); return; }
    const next = body.available.map((a) => a.key).filter((k) => cur.has(k));
    setBody({ ...body, settings: { ...body.settings, sections: next } });
    const { ok, j } = await post({ op: "sections", sections: next });
    if (!ok) { setMsg({ tone: "err", text: j.error ?? "Could not save the sections." }); load(); }
  };

  const sendNow = async () => {
    setBusy("send"); setMsg(null);
    const { ok, status, j } = await post({ op: "send" });
    if (status === 202) { setMsg({ tone: "ok", text: j.note ?? "Building and sending…" }); load(); watchSend(); return; }
    setBusy(null);
    setMsg({ tone: ok ? "ok" : "err", text: j.note ?? j.error ?? `HTTP ${status}` });
  };

  const sendTest = async () => {
    setBusy("test"); setMsg(null);
    const { ok, status, j } = await post({ op: "test" });
    setBusy(null);
    setMsg({ tone: ok ? "ok" : "err", text: j.note ?? j.error ?? `HTTP ${status}` });
    load();
  };

  // Download: the server builds in the background and answers 202 until the
  // file is ready; poll every 5 s for up to 3 minutes.
  const download = async () => {
    setBusy("download"); setMsg({ tone: "ok", text: "Building the snapshot — up to a minute…" });
    for (let i = 0; i < 36; i++) {
      try {
        const r = await fetch("/api/snapshot?download=1", { cache: "no-store" });
        if (r.status === 202) { await new Promise((res) => setTimeout(res, 5000)); continue; }
        if (!r.ok) {
          const j = await r.json().catch(() => null);
          setMsg({ tone: "err", text: j?.error ?? `HTTP ${r.status}` });
          setBusy(null); return;
        }
        const name = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? "DEAD-snapshot.html";
        const blob = await r.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        setMsg({ tone: "ok", text: `Downloaded ${name} (${kb(blob.size)}).` });
        setBusy(null); return;
      } catch {
        setMsg({ tone: "err", text: "The dashboard did not answer." });
        setBusy(null); return;
      }
    }
    setMsg({ tone: "warn", text: "Still building after 3 minutes — try again shortly." });
    setBusy(null);
  };

  const s = body?.settings;
  const showAddressForm = !!body && (editing || !s?.toAddress);

  return (
    <div>
      <label className="block text-xs font-bold uppercase tracking-widest text-slate-400 mb-1">Daily snapshot by email</label>
      <p className="text-[10px] text-slate-500 mb-3">
        One HTML file of the dashboard — opens on a computer with email but no Internet. Sent from your own Gmail.
        Personal email and family information are never included.
      </p>

      {loadErr && !body && <p className="text-[11px] text-amber-400">Unavailable: {loadErr}</p>}
      {!body && !loadErr && <p className="text-[11px] text-slate-500">Loading…</p>}

      {body && s && (
        <div className="space-y-3">
          <div className="bg-slate-800/50 border border-slate-700/60 rounded-xl p-3 space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Work address</p>
            {showAddressForm ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="email"
                  value={addr}
                  onChange={(e) => setAddr(e.target.value)}
                  placeholder="you@work.example"
                  className="flex-1 min-w-[12rem] bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-600"
                />
                <button type="button" onClick={sendCode} disabled={!addr.trim() || busy !== null} className={BTN_GO}>
                  {busy === "address" ? "Sending…" : "Send code"}
                </button>
                {editing && <button type="button" onClick={() => setEditing(false)} className={BTN_MUTED}>Cancel</button>}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${s.confirmed ? "bg-emerald-500" : "bg-amber-400"}`} />
                <span className="text-xs text-slate-200 break-all">{s.toAddress}</span>
                <span className={`text-[10px] ${s.confirmed ? "text-emerald-400" : "text-amber-400"}`}>
                  {s.confirmed ? `confirmed ${s.confirmedAt ? s.confirmedAt.slice(0, 10) : ""}` : s.pending ? "waiting for the code" : "not confirmed — send a new code"}
                </span>
                <span className="flex-1" />
                <button type="button" onClick={() => { setAddr(s.toAddress ?? ""); setEditing(true); }} className={BTN_MUTED}>Change</button>
                <button type="button" onClick={forget} disabled={busy !== null} className={`${BTN} border-slate-700 text-slate-500 hover:text-red-400 hover:border-red-500/50`}>Remove</button>
              </div>
            )}
            {!showAddressForm && !s.confirmed && (
              <div className="flex flex-wrap items-center gap-2">
                {s.pending && (
                  <>
                    <input
                      inputMode="numeric"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="6-digit code"
                      className="w-32 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono tracking-widest text-slate-200 placeholder:text-slate-600 placeholder:tracking-normal"
                    />
                    <button type="button" onClick={confirm} disabled={code.length !== 6 || busy !== null} className={BTN_GO}>
                      {busy === "confirm" ? "Checking…" : "Confirm"}
                    </button>
                  </>
                )}
                <button type="button" onClick={() => { setAddr(s.toAddress ?? ""); sendCodeFor(s.toAddress); }} disabled={busy !== null} className={BTN_MUTED}>
                  Send a new code
                </button>
              </div>
            )}
            <p className="text-[10px] text-slate-500">
              Nothing goes to an address until the code emailed to it is typed here — a typo can never send the picture to a stranger.
            </p>
          </div>

          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Sections <span className="normal-case tracking-normal font-normal text-slate-600">· saved as you tick</span></p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1">
              {body.available.map((a) => (
                <label key={a.key} className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={s.sections.includes(a.key)} onChange={() => toggleSection(a.key)} className="accent-sky-500" />
                  {a.label}
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={sendNow} disabled={!s.confirmed || busy !== null || body.sending} className={BTN_GO} title={s.confirmed ? "Build the snapshot now and email it" : "Confirm the work address first"}>
              ✉ {busy === "send" || body.sending ? "Sending…" : "Send now"}
            </button>
            <button type="button" onClick={sendTest} disabled={!s.confirmed || busy !== null} className={BTN_MUTED} title="A tiny message with an HTML and a text attachment — shows what your work mailbox lets through">
              {busy === "test" ? "Sending…" : "Send a test"}
            </button>
            <button type="button" onClick={download} disabled={busy !== null} className={BTN_MUTED} title="Build the snapshot file and save it here">
              ⇩ {busy === "download" ? "Building…" : "Download"}
            </button>
          </div>
          <DailySend settings={s} disabled={busy !== null} onSaved={(next) => setBody((b) => (b ? { ...b, settings: next } : b))} />

          {msg && (
            <p className={`text-[11px] ${msg.tone === "ok" ? "text-emerald-400" : msg.tone === "warn" ? "text-amber-400" : "text-red-400"}`}>{msg.text}</p>
          )}

          {body.log.length > 0 && (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Recent sends</p>
              <ul className="space-y-0.5">
                {body.log.map((l, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-x-2 text-[11px] font-mono">
                    <span className={l.ok ? "text-emerald-400" : "text-red-400"}>{l.ok ? "✓" : "✗"}</span>
                    <span className="text-slate-500">{when(l.at)}</span>
                    <span className="text-slate-400">{KIND_LABEL[l.kind] ?? l.kind}</span>
                    {l.ok ? <span className="text-slate-500">{kb(l.bytes)}</span> : <span className="text-red-300/80 font-sans">{l.error}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );

  async function sendCodeFor(to: string | null) {
    if (!to) return;
    setBusy("address"); setMsg(null);
    const { ok, status, j } = await post({ op: "address", to });
    setBusy(null);
    setMsg({ tone: ok ? "ok" : "err", text: j.note ?? j.error ?? `HTTP ${status}` });
    load();
  }
}

const ZONE_CHOICES = ["UTC", "America/New_York", "America/Chicago", "America/Los_Angeles", "Europe/London", "Europe/Berlin", "Asia/Amman", "Asia/Tokyo"];

/** The automatic daily send: on/off, the time and its zone, what happened
 *  last, and what wakes the check. */
function DailySend({ settings, disabled, onSaved }: { settings: Settings; disabled: boolean; onSaved: (s: Settings) => void }) {
  const a = settings.auto;
  const [time, setTime] = useState(a?.time ?? DEFAULT_SEND_TIME);
  const [zone, setZone] = useState(a?.zone ?? DEFAULT_SEND_ZONE);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  useEffect(() => { if (a) { setTime(a.time); setZone(a.zone); } }, [a?.time, a?.zone]); // eslint-disable-line react-hooks/exhaustive-deps

  const device = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "";
  const zones = Array.from(new Set([...ZONE_CHOICES, device].filter(Boolean)));
  const enabled = !!a?.enabled;
  const dirty = !!a && (time !== a.time || zone !== a.zone);

  const save = async (nextEnabled: boolean) => {
    setSaving(true); setNote(null);
    try {
      const r = await fetch("/api/snapshot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "schedule", enabled: nextEnabled, time, zone }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.settings) { setNote({ tone: "err", text: j.error ?? `HTTP ${r.status}` }); return; }
      onSaved(j.settings as Settings);
      setNote({ tone: "ok", text: nextEnabled ? "Daily send is on." : "Daily send is off — the held sending permission was deleted." });
    } catch {
      setNote({ tone: "err", text: "The dashboard did not answer." });
    } finally {
      setSaving(false);
    }
  };

  const tickUrl = typeof window !== "undefined" ? `${window.location.origin}/api/snapshot/tick` : "/api/snapshot/tick";
  const copy = async () => {
    try { await navigator.clipboard.writeText(tickUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* select it by hand */ }
  };

  let last: { tone: string; text: string } | null = null;
  if (a?.day) {
    if (a.ok) last = { tone: "text-emerald-400", text: `Last daily send: ${a.day} — sent.` };
    else if (a.tries >= AUTO_MAX_TRIES) last = { tone: "text-red-400", text: `Last daily send: ${a.day} — gave up after ${a.tries} tries: ${a.error ?? "unknown reason"}` };
    else if (a.error) last = { tone: "text-amber-400", text: `Last daily send: ${a.day} — failed (try ${a.tries} of ${AUTO_MAX_TRIES}, will retry): ${a.error}` };
    else last = { tone: "text-slate-400", text: `Last daily send: ${a.day} — sending…` };
  }

  return (
    <div className="bg-slate-800/50 border border-slate-700/60 rounded-xl p-3 space-y-2">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Daily send</p>
      <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
        <input type="checkbox" className="accent-sky-500" checked={enabled} disabled={!settings.confirmed || saving || disabled} onChange={(e) => save(e.target.checked)} />
        Send the snapshot automatically every day
      </label>
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
        <span>at</span>
        <input value={time} onChange={(e) => setTime(e.target.value)} placeholder="05:30" className="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-200" aria-label="Send time (24-hour)" />
        <input value={zone} onChange={(e) => setZone(e.target.value)} list="snapshot-zones" className="w-48 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-slate-200" aria-label="Time zone" />
        <datalist id="snapshot-zones">{zones.map((z) => <option key={z} value={z} />)}</datalist>
        {enabled && dirty && <button type="button" onClick={() => save(true)} disabled={saving} className={BTN_GO}>{saving ? "Saving…" : "Save time"}</button>}
      </div>
      <p className="text-[10px] text-slate-500">
        {!settings.confirmed ? "Confirm the work address first." : enabled ? scheduleLine(now, a!.time, a!.zone) : `Off. Default 05:30 UTC (0530Z); any zone works and follows its daylight-saving changes.`}
      </p>
      {last && <p className={`text-[11px] ${last.tone}`}>{last.text}</p>}
      {note && <p className={`text-[11px] ${note.tone === "ok" ? "text-emerald-400" : "text-red-400"}`}>{note.text}</p>}
      <details className="text-[10px] text-slate-500">
        <summary className="cursor-pointer text-slate-400">What wakes it ▾</summary>
        <div className="mt-1.5 space-y-1.5">
          <p>The host has no scheduler, so three things check whether a send is due. Any one is enough; a day is never sent twice. A send that runs more than 30 minutes after its time is marked LATE in the subject.</p>
          <p><b className="text-slate-300">1 · The dashboard itself</b> checks every 5 minutes while the server is running.</p>
          <p><b className="text-slate-300">2 · Your capture extension</b> checks each time it polls for alerts (about every 15 minutes while that browser is open).</p>
          <p><b className="text-slate-300">3 · An outside timer.</b> Have a free cron service (for example cron-job.org) call this address every 15 minutes with the header <code className="text-slate-300">Authorization: Bearer &lt;your capture token&gt;</code> — the token from OSINT › Sources › Auto-capture:</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="text-slate-300 break-all select-all">{tickUrl}</code>
            <button type="button" onClick={copy} className={BTN_MUTED}>{copied ? "Copied" : "Copy"}</button>
          </div>
          <p>The sending permission is your Google sign-in, held encrypted on the server only while the daily send is on. If Google refuses it later, the log says so — sign in again and turn the daily send off and on.</p>
        </div>
      </details>
    </div>
  );
}
