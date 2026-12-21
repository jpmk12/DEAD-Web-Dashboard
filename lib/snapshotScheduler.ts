// The daily snapshot's automatic send (server-only). There is no cron on this
// host, so three things WAKE the check and any of them is enough:
//   1. an in-process timer started at server boot (instrumentation.ts),
//      every TIMER_MS while the server process is up;
//   2. the capture extension's alert poll (/api/alerts/check, ~15 min);
//   3. an outside timer calling /api/snapshot/tick with the capture token.
// Every wake runs the same check; `claimAutoSend` is an atomic UPDATE, so two
// wakes in the same minute — or two processes — never send twice.
//
// The send runs with no browser session: the user's Google refresh token,
// sealed when they turned the daily send on (lib/tokenVault.ts), buys a fresh
// access token. "invalid_grant" means the sign-in was revoked or expired —
// the day is given up and the panel says to sign in and turn it on again.

import { listAutoUsers, claimAutoSend, finishAutoSend, logSnapshotSend, revokeAutoSend } from "./snapshotStore";
import { isAllowedEmail } from "./allowlist";
import { scheduleCheck, lateSuffix, AUTO_MAX_TRIES, AUTO_RETRY_GAP_MS } from "./snapshotSchedule";
import { openRefreshToken } from "./tokenVault";
import { refreshGoogleToken } from "./auth";
import { sendSnapshot } from "./snapshotSend";

export const TIMER_MS = 5 * 60_000;
const MIN_GAP_MS = 45_000;

let lastRunAt = 0;
let running: Promise<TickResult> | null = null;

export interface TickResult { ran: boolean; checked: number; started: number; note: string }

async function sendFor(u: Awaited<ReturnType<typeof listAutoUsers>>[number], suffix: string): Promise<void> {
  const fail = async (error: string, giveUp: boolean) => {
    await finishAutoSend(u.email, { ok: false, error, giveUp, maxTries: AUTO_MAX_TRIES }).catch(() => {});
    await logSnapshotSend(u.email, { kind: "auto", ok: false, to: u.to, error });
  };
  const rt = u.refreshEnc ? await openRefreshToken(u.refreshEnc, u.email) : null;
  if (!rt) return fail("no sending permission held — turn the daily send off and on again while signed in", true);
  let access: string;
  try {
    access = (await refreshGoogleToken(rt)).accessToken;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/invalid_grant/i.test(msg)) return fail("Google refused the stored sign-in (revoked or expired) — sign in, then turn the daily send off and on", true);
    return fail(`Google token refresh failed: ${msg.slice(0, 120)}`, false);
  }
  const r = await sendSnapshot(u.email, access, u.to, { kind: "auto", subjectSuffix: suffix, fresh: true });
  if (r.ok) await finishAutoSend(u.email, { ok: true, maxTries: AUTO_MAX_TRIES });
  else await finishAutoSend(u.email, { ok: false, error: r.error, giveUp: false, maxTries: AUTO_MAX_TRIES });
}

async function runOnce(nowMs: number): Promise<TickResult> {
  const users = await listAutoUsers();
  let started = 0;
  for (const u of users) {
    // The send runs from a STORED sign-in, so the allowlist check the session
    // gets on every turn must be made here: a removed account's send is turned
    // off and its stored permission deleted, never used again.
    if (!isAllowedEmail(u.email, process.env.OWNER_EMAIL, process.env.ALLOWED_EMAILS)) {
      await revokeAutoSend(u.email, "account no longer allowed to sign in — daily send turned off").catch(() => {});
      continue;
    }
    const c = scheduleCheck(nowMs, u.state);
    if (!c.due) continue;
    const claimed = await claimAutoSend(u.email, c.day, nowMs, nowMs - AUTO_RETRY_GAP_MS, AUTO_MAX_TRIES);
    if (!claimed) continue;
    started++;
    // Background: a build can take a minute; the waker must not wait for it.
    sendFor(u, lateSuffix(c)).catch((e) => console.error("snapshot auto send failed:", e instanceof Error ? e.message : e));
  }
  return { ran: true, checked: users.length, started, note: started ? `${started} send(s) started` : "nothing due" };
}

/** Check every schedule now (throttled to one pass per ~45 s per process). Never throws. */
export function runSnapshotSchedule(nowMs = Date.now()): Promise<TickResult> {
  if (running) return running;
  if (nowMs - lastRunAt < MIN_GAP_MS) return Promise.resolve({ ran: false, checked: 0, started: 0, note: "checked moments ago" });
  lastRunAt = nowMs;
  running = runOnce(nowMs)
    .catch((e) => {
      console.error("snapshot schedule check failed:", e instanceof Error ? e.message : e);
      return { ran: false, checked: 0, started: 0, note: "the settings store did not answer" };
    })
    .finally(() => { running = null; });
  return running;
}

let timer: ReturnType<typeof setInterval> | null = null;

/** Start the in-process timer once per process (the first wake 2 min after boot). */
export function startSnapshotTimer(): void {
  if (timer) return;
  const tick = () => { runSnapshotSchedule().catch(() => {}); };
  setTimeout(tick, 2 * 60_000).unref?.();
  timer = setInterval(tick, TIMER_MS);
  timer.unref?.();
}
