import { NextResponse } from "next/server";
import { auth, readRefreshToken } from "@/lib/auth";
import { normEmail } from "@/lib/allowlist";
import { confirmEmail, SNAPSHOT_SECTIONS } from "@/lib/snapshotExport";
import { isEmailAddress } from "@/lib/mime";
import { getSnapshotSettings, setPendingAddress, confirmAddress, saveSections, forgetAddress, logSnapshotSend, listSnapshotSends, saveSchedule } from "@/lib/snapshotStore";
import { buildSnapshot, freshBuilt, forgetBuilt, isBuilding, isSending, recentBuildFailure, sendMail, sendSnapshot } from "@/lib/snapshotSend";
import { sanitizeSendTime, sanitizeSendZone, DEFAULT_SEND_TIME, DEFAULT_SEND_ZONE } from "@/lib/snapshotSchedule";
import { sealRefreshToken } from "@/lib/tokenVault";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// The daily snapshot by email. Building one reads a dozen cached surfaces and
// every SITREP base, which can outrun the platform gateway, so a build runs in
// the BACKGROUND (one per user, coalesced) and the client polls — the same
// contract as the Threads read and the Economic Warfare Read.
//
// GET                  → settings, the send log, whether a send is running
// GET ?download=1      → the snapshot file once built (202 while building)
// POST {op:"address"}  → set the work address and email it a confirmation code
// POST {op:"confirm"}  → enter the code
// POST {op:"forget"}   → remove the address (and the daily send)
// POST {op:"sections"} → choose sections
// POST {op:"send"}     → build and send now (202; the log shows the outcome)
// POST {op:"test"}     → a tiny test message to see what the work mailbox lets through
// POST {op:"schedule", enabled, time, zone} → the automatic daily send

const lastCodeAt = new Map<string, number>();
const CODE_GAP_MS = 60_000;

async function session() {
  const s = await auth();
  const email = normEmail(s?.user?.email);
  if (!s?.accessToken || !email) return null;
  return { email, token: s.accessToken as string };
}

export async function GET(request: Request) {
  const s = await session();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = new URL(request.url);

  if (url.searchParams.get("download") === "1") {
    const b = freshBuilt(s.email);
    if (b) {
      return new NextResponse(b.html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Disposition": `attachment; filename="${b.filename}"`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const f = recentBuildFailure(s.email);
    if (f) return NextResponse.json({ error: `The snapshot could not be built: ${f}` }, { status: 500 });
    buildSnapshot(s.email, s.token).catch((e) => console.error("snapshot build failed:", e instanceof Error ? e.message : e));
    return NextResponse.json({ pending: true, note: "Building the snapshot — this takes up to a minute." }, { status: 202 });
  }

  try {
    const [settings, log] = await Promise.all([getSnapshotSettings(s.email), listSnapshotSends(s.email, 10)]);
    return NextResponse.json({ settings, log, available: SNAPSHOT_SECTIONS, sending: isSending(s.email), building: isBuilding(s.email) });
  } catch (e) {
    console.error("snapshot settings read failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "The settings store did not answer." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const s = await session();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { op?: string; to?: string; code?: string; sections?: unknown; enabled?: unknown; time?: unknown; zone?: unknown };

  try {
    switch (body.op) {
      case "sections": {
        const sections = await saveSections(s.email, body.sections);
        forgetBuilt(s.email);
        return NextResponse.json({ sections });
      }
      case "forget":
        await forgetAddress(s.email);
        return NextResponse.json({ ok: true });
      case "address": {
        const to = String(body.to ?? "").trim();
        if (!isEmailAddress(to)) return NextResponse.json({ error: "That is not an email address." }, { status: 422 });
        if (to.toLowerCase() === s.email.toLowerCase()) return NextResponse.json({ error: "That is the address you are signed in with — enter your work address." }, { status: 422 });
        const last = lastCodeAt.get(s.email) ?? 0;
        if (Date.now() - last < CODE_GAP_MS) return NextResponse.json({ error: "A code was just sent — wait a minute before asking for another." }, { status: 429 });
        lastCodeAt.set(s.email, Date.now());
        const code = await setPendingAddress(s.email, to);
        const c = confirmEmail(code, s.email);
        const r = await sendMail(s.token, to, c.subject, c.text, c.html);
        await logSnapshotSend(s.email, { kind: "confirm", ok: r.ok, to, subject: c.subject, error: r.ok ? null : r.error, bytes: r.ok ? r.bytes : null });
        if (!r.ok) return NextResponse.json({ error: `Gmail did not send the code: ${r.error}` }, { status: 502 });
        return NextResponse.json({ ok: true, note: `A 6-digit code went to ${to}. Type it here within 30 minutes.` });
      }
      case "confirm": {
        const out = await confirmAddress(s.email, String(body.code ?? ""));
        const msg: Record<string, string> = {
          confirmed: "Confirmed — snapshots can go to this address.",
          wrong: "That code is not right.",
          expired: "That code has expired — send a new one.",
          locked: "Too many wrong tries — send a new code.",
          none: "No code is waiting — enter the address first.",
        };
        return NextResponse.json({ outcome: out, note: msg[out] }, { status: out === "confirmed" ? 200 : 422 });
      }
      case "test": {
        const st = await getSnapshotSettings(s.email);
        if (!st.confirmed || !st.toAddress) return NextResponse.json({ error: "Confirm the work address first." }, { status: 409 });
        const subject = "DEAD dashboard — delivery test";
        const text = "Delivery test from your DEAD dashboard. This message carries two small attachments: an HTML file and a plain text file. If the HTML file opens in your browser, the daily snapshot will open the same way.";
        const html = `<p>${text}</p>`;
        const r = await sendMail(s.token, st.toAddress, subject, text, html, [
          { filename: "DEAD-test.html", contentType: "text/html", content: "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>DEAD test</title></head><body style=\"font:16px sans-serif;background:#020617;color:#e2e8f0;padding:24px\"><h1>It opened.</h1><p>The daily snapshot is a file like this one — no scripts, nothing from the Internet.</p></body></html>" },
          { filename: "DEAD-test.txt", contentType: "text/plain", content: "Delivery test from your DEAD dashboard." },
        ]);
        await logSnapshotSend(s.email, { kind: "test", ok: r.ok, to: st.toAddress, subject, error: r.ok ? null : r.error, bytes: r.ok ? r.bytes : null });
        if (!r.ok) return NextResponse.json({ error: `Gmail did not send it: ${r.error}` }, { status: 502 });
        return NextResponse.json({ ok: true, note: `Test sent to ${st.toAddress}. Check which attachments arrived.` });
      }
      case "send": {
        const st = await getSnapshotSettings(s.email);
        if (!st.confirmed || !st.toAddress) return NextResponse.json({ error: "Confirm the work address first.", needsSetup: true }, { status: 409 });
        if (isSending(s.email)) return NextResponse.json({ running: true, note: "A send is already running." }, { status: 202 });
        const to = st.toAddress;
        sendSnapshot(s.email, s.token, to, { kind: "snapshot" }).catch(() => {});
        return NextResponse.json({ started: true, to, note: `Building and sending to ${to} — about a minute.` }, { status: 202 });
      }
      case "schedule": {
        const enabled = body.enabled === true;
        const time = body.time == null ? DEFAULT_SEND_TIME : sanitizeSendTime(body.time);
        const zone = body.zone == null ? DEFAULT_SEND_ZONE : sanitizeSendZone(body.zone);
        if (!time) return NextResponse.json({ error: "The send time should be HH:MM (24-hour)." }, { status: 422 });
        if (!zone) return NextResponse.json({ error: "That time zone is not one the server knows — use Zulu or a name like America/New_York." }, { status: 422 });
        let refreshEnc: string | null | undefined;
        if (enabled) {
          const st = await getSnapshotSettings(s.email);
          if (!st.confirmed) return NextResponse.json({ error: "Confirm the work address first." }, { status: 409 });
          const rt = await readRefreshToken(request);
          if (!rt && !st.auto.hasToken) {
            return NextResponse.json({ error: "The dashboard cannot hold a sending permission from this sign-in — sign out and sign in again, then turn the daily send on." }, { status: 409 });
          }
          refreshEnc = rt ? await sealRefreshToken(rt, s.email) : undefined;
        }
        await saveSchedule(s.email, { enabled, time, zone, refreshEnc });
        return NextResponse.json({ settings: await getSnapshotSettings(s.email) });
      }
      default:
        return NextResponse.json({ error: "Unknown op" }, { status: 400 });
    }
  } catch (e) {
    console.error("snapshot route failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "The snapshot store did not answer." }, { status: 503 });
  }
}
