import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { verifyXUploadToken } from "@/lib/xUploadToken";
import { runSnapshotSchedule } from "@/lib/snapshotScheduler";

export const dynamic = "force-dynamic";

// A wake-up for the daily snapshot's automatic send, for an OUTSIDE timer
// (a free cron service, every 15 min). It only checks the schedules the
// users set — it cannot send anything that was not already due and confirmed,
// and it answers counts only. Auth: a session, or the per-user capture token
// the extension already uses (Authorization: Bearer xcap_…).
async function authed(req: Request): Promise<boolean> {
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (m) return Boolean(await verifyXUploadToken(m[1].trim()).catch(() => null));
  const s = await auth();
  return Boolean(s?.accessToken);
}

async function handle(req: Request) {
  if (!(await authed(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const r = await runSnapshotSchedule();
  return NextResponse.json({ ok: true, ...r }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = handle;
export const POST = handle;
