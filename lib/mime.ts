// A small MIME builder for the daily snapshot email (PURE, tested in
// tests/mime.test.ts). One message: multipart/mixed holding a
// multipart/alternative body (plain text + HTML) and any number of
// attachments, each base64 with lines of 76 characters (RFC 2045). Headers
// that may carry non-ASCII text (the subject, attachment names) are
// RFC 2047 "encoded words" in UTF-8 base64. Line endings are CRLF.
//
// Only addresses we validated reach a header; a CR or LF in any header value
// is refused (header injection), never stripped silently.

export interface MimeAttachment {
  filename: string;
  contentType: string;
  /** The file's text (UTF-8). */
  content: string;
}

export interface MimeMessage {
  from?: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: MimeAttachment[];
  /** Fixed boundary seed for tests; random otherwise. */
  boundarySeed?: string;
  date?: Date;
}

const CRLF = "\r\n";

/** A plausible single address: local@domain.tld, no spaces, no angle brackets. */
export function isEmailAddress(s: string): boolean {
  return /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[A-Za-z]{2,}$/.test(s.trim()) && s.trim().length <= 254;
}

function refuseNewlines(name: string, v: string): string {
  if (/[\r\n]/.test(v)) throw new Error(`${name} contains a line break`);
  return v;
}

/** RFC 2047 encoded word when the value is not plain printable ASCII. */
export function encodeHeader(v: string): string {
  refuseNewlines("header", v);
  if (/^[\x20-\x7e]*$/.test(v)) return v;
  // Split so no encoded word exceeds the 75-char limit: ~45 bytes of UTF-8 per word.
  const words: string[] = [];
  let chunk = "";
  for (const ch of v) {
    if (Buffer.byteLength(chunk + ch, "utf8") > 45) { words.push(chunk); chunk = ""; }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, "utf8").toString("base64")}?=`).join(`${CRLF} `);
}

function b64Lines(content: string): string {
  const b = Buffer.from(content, "utf8").toString("base64");
  const out: string[] = [];
  for (let i = 0; i < b.length; i += 76) out.push(b.slice(i, i + 76));
  return out.join(CRLF);
}

/** A filename parameter safe in a header: the RFC 2231 form when not ASCII. */
function filenameParam(name: string): string {
  refuseNewlines("filename", name);
  if (/^[\x20-\x7e]*$/.test(name) && !/["\\]/.test(name)) return `filename="${name}"`;
  return `filename*=UTF-8''${encodeURIComponent(name)}`;
}

function boundary(seed: string | undefined, n: number): string {
  const r = seed ?? Math.random().toString(36).slice(2, 12);
  return `=_dead_${n}_${r}`;
}

/** The whole RFC 5322 message as a string with CRLF line endings. */
export function buildMime(m: MimeMessage): string {
  const to = refuseNewlines("to", m.to.trim());
  if (!isEmailAddress(to)) throw new Error("not an email address");
  const mixed = boundary(m.boundarySeed, 1);
  const alt = boundary(m.boundarySeed, 2);
  const date = (m.date ?? new Date()).toUTCString();
  const head = [
    ...(m.from ? [`From: ${encodeHeader(m.from)}`] : []),
    `To: ${to}`,
    `Subject: ${encodeHeader(m.subject)}`,
    `Date: ${date}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
  ];
  const parts: string[] = [];
  parts.push([
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    `--${alt}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64Lines(m.text),
    `--${alt}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64Lines(m.html),
    `--${alt}--`,
  ].join(CRLF));
  for (const a of m.attachments ?? []) {
    parts.push([
      `--${mixed}`,
      `Content-Type: ${refuseNewlines("content type", a.contentType)}; charset="UTF-8"; name="${a.filename.replace(/["\\\r\n]/g, "_")}"`,
      `Content-Disposition: attachment; ${filenameParam(a.filename)}`,
      "Content-Transfer-Encoding: base64",
      "",
      b64Lines(a.content),
    ].join(CRLF));
  }
  return `${head.join(CRLF)}${CRLF}${CRLF}${parts.join(CRLF)}${CRLF}--${mixed}--${CRLF}`;
}

/** Gmail's `raw` field: the message in base64url without padding. */
export function toBase64Url(message: string): string {
  return Buffer.from(message, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
