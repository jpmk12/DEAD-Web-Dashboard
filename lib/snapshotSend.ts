// Build and send the daily snapshot (server-only). Shared by the route (Send
// now / Download / the Glance button) and the scheduler (the automatic daily
// send). A build reads a dozen cached surfaces and every SITREP base, so it
// is coalesced per user and a built file is reused for FRESH_MS.

import { assembleSnapshot } from "./snapshotAssemble";
import { renderSnapshotHtml, snapshotEmailHtml, snapshotEmailText, snapshotFilename, snapshotSubject, sanitizeSections } from "./snapshotExport";
import { buildMime } from "./mime";
import { sendMimeMessage } from "./gmail";
import { getSnapshotSettings, logSnapshotSend } from "./snapshotStore";
import { gmailFailure } from "./gmailErrors";

export const FRESH_MS = 10 * 60 * 1000;
export const MAX_BYTES = 20 * 1024 * 1024;
const FAIL_HOLD_MS = 60_000;

export interface Built { at: number; html: string; filename: string; subject: string; emailHtml: string; emailText: string }

const built = new Map<string, Built>();
const building = new Map<string, Promise<Built>>();
const failed = new Map<string, { at: number; reason: string }>();
const sending = new Set<string>();

export function isBuilding(email: string): boolean { return building.has(email); }
export function isSending(email: string): boolean { return sending.has(email); }
export function forgetBuilt(email: string): void { built.delete(email); }

/** A failed build within the last minute — polls get the reason, not a re-spend. */
export function recentBuildFailure(email: string): string | null {
  const f = failed.get(email);
  return f && Date.now() - f.at < FAIL_HOLD_MS && !building.has(email) ? f.reason : null;
}

export function freshBuilt(email: string): Built | null {
  const b = built.get(email);
  return b && Date.now() - b.at < FRESH_MS ? b : null;
}

export function buildSnapshot(email: string, accessToken: string | null): Promise<Built> {
  const running = building.get(email);
  if (running) return running;
  const p = (async () => {
    const settings = await getSnapshotSettings(email).catch(() => null);
    const input = await assembleSnapshot({ email, sections: settings?.sections ?? sanitizeSections(null), accessToken });
    const filename = snapshotFilename(input.atISO);
    const b: Built = {
      at: Date.now(), html: renderSnapshotHtml(input), filename, subject: snapshotSubject(input),
      emailHtml: snapshotEmailHtml(input, filename), emailText: snapshotEmailText(input, filename),
    };
    // A built file is only ever reused for FRESH_MS; drop the expired ones
    // (review 2026-12-21: each held a multi-MB HTML file for the process's life).
    for (const [k, v] of built) if (Date.now() - v.at > FRESH_MS) built.delete(k);
    built.set(email, b);
    failed.delete(email);
    return b;
  })()
    .catch((e) => {
      failed.set(email, { at: Date.now(), reason: e instanceof Error ? e.message.slice(0, 160) : "unknown error" });
      throw e;
    })
    .finally(() => building.delete(email));
  building.set(email, p);
  return p;
}

export type SendResult = { ok: true; bytes: number } | { ok: false; error: string };

export async function sendMail(token: string, to: string, subject: string, text: string, html: string, attachments: { filename: string; contentType: string; content: string }[] = []): Promise<SendResult> {
  try {
    const mime = buildMime({ to, subject, text, html, attachments });
    const bytes = Buffer.byteLength(mime, "utf8");
    if (bytes > MAX_BYTES) return { ok: false, error: `too large to send (${Math.round(bytes / 1_048_576)} MB) — turn off some sections` };
    await sendMimeMessage(token, mime);
    return { ok: true, bytes };
  } catch (e) {
    return { ok: false, error: gmailFailure(e).reason };
  }
}

/** Build (or reuse a fresh build) and send it, logged under `kind`. Never
 *  throws; one send per user at a time (a second call reports `busy`). */
export async function sendSnapshot(
  email: string, token: string, to: string,
  opts: { kind: "snapshot" | "auto"; subjectSuffix?: string; fresh?: boolean },
): Promise<SendResult | { ok: false; error: string; busy: true }> {
  if (sending.has(email)) return { ok: false, error: "a send is already running", busy: true };
  sending.add(email);
  try {
    // The automatic send always builds fresh — a 9-minute-old file from a
    // manual download must not go out as the morning's picture.
    const b = (opts.fresh ? null : freshBuilt(email)) ?? (await buildSnapshot(email, token));
    const subject = b.subject + (opts.subjectSuffix ?? "");
    const r = await sendMail(token, to, subject, b.emailText, b.emailHtml, [{ filename: b.filename, contentType: "text/html", content: b.html }]);
    await logSnapshotSend(email, { kind: opts.kind, ok: r.ok, to, subject, error: r.ok ? null : r.error, bytes: r.ok ? r.bytes : null });
    return r;
  } catch (e) {
    const error = `the snapshot could not be built: ${e instanceof Error ? e.message.slice(0, 160) : "unknown error"}`;
    await logSnapshotSend(email, { kind: opts.kind, ok: false, to, error });
    return { ok: false, error };
  } finally {
    sending.delete(email);
  }
}
