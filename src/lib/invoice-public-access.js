import crypto from "node:crypto";
import { resolveSessionSecret } from "@/lib/session-secret";

/**
 * Durable client payment links: /pay/<token>.
 *
 * Same idea as estimate-public-access.js (one secret, one purpose, one record),
 * but sealed with AES-256-GCM instead of a JWT. A JWT payload is readable, so it
 * would expose the internal invoice id, and it is about four times longer, which
 * matters in texts and printed PDFs. GCM authenticates the token, so an edited
 * one fails exactly like a bad signature.
 *
 * The key is derived for this purpose only, so no other FieldBase token can open
 * a payment page and this token cannot open anything else.
 */
const KEY_PURPOSE = "fieldbase:invoice-pay:v1";
const TOKEN_VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const INVOICE_ID_BYTES = 16;
const BODY_BYTES = INVOICE_ID_BYTES + 4;
const TOKEN_BYTES = 1 + IV_BYTES + BODY_BYTES + TAG_BYTES;
const TOKEN_LENGTH = Math.ceil((TOKEN_BYTES * 4) / 3);

export const INVOICE_PAY_LINK_TTL_SECONDS = 60 * 60 * 24 * 365;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getPayLinkKey() {
  const secret = resolveSessionSecret().value;
  if (!secret) {
    throw new Error("SESSION_SECRET must be configured");
  }
  return Buffer.from(crypto.hkdfSync("sha256", secret, "", KEY_PURPOSE, 32));
}

function uuidFromBytes(bytes) {
  const hex = bytes.toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export function isInvoicePayTokenFormat(value) {
  const token = String(value || "");
  return token.length === TOKEN_LENGTH && /^[A-Za-z0-9_-]+$/.test(token);
}

export function createInvoicePayToken(
  invoiceId,
  { ttlSeconds = INVOICE_PAY_LINK_TTL_SECONDS, now = Date.now() } = {},
) {
  const id = String(invoiceId || "").trim();
  if (!UUID_PATTERN.test(id)) {
    throw new Error("A valid invoice id is required to create a payment link");
  }

  const body = Buffer.alloc(BODY_BYTES);
  Buffer.from(id.replace(/-/g, ""), "hex").copy(body);
  body.writeUInt32BE(Math.floor(now / 1000) + ttlSeconds, INVOICE_ID_BYTES);

  const version = Buffer.from([TOKEN_VERSION]);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", getPayLinkKey(), iv);
  cipher.setAAD(version);
  const sealed = Buffer.concat([cipher.update(body), cipher.final()]);

  return Buffer.concat([version, iv, sealed, cipher.getAuthTag()]).toString(
    "base64url",
  );
}

/**
 * @returns {{ ok: true, invoiceId: string } | { ok: false, reason: "invalid" | "expired" }}
 */
export function readInvoicePayToken(value, { now = Date.now() } = {}) {
  const token = String(value || "").trim();
  if (!isInvoicePayTokenFormat(token)) return { ok: false, reason: "invalid" };

  const raw = Buffer.from(token, "base64url");
  // base64url has unused trailing bits; accept only the one canonical spelling.
  if (
    raw.length !== TOKEN_BYTES ||
    raw[0] !== TOKEN_VERSION ||
    raw.toString("base64url") !== token
  ) {
    return { ok: false, reason: "invalid" };
  }

  const key = getPayLinkKey();
  let body;
  try {
    const iv = raw.subarray(1, 1 + IV_BYTES);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(raw.subarray(0, 1));
    decipher.setAuthTag(raw.subarray(TOKEN_BYTES - TAG_BYTES));
    body = Buffer.concat([
      decipher.update(raw.subarray(1 + IV_BYTES, TOKEN_BYTES - TAG_BYTES)),
      decipher.final(),
    ]);
  } catch {
    return { ok: false, reason: "invalid" };
  }

  if (body.readUInt32BE(INVOICE_ID_BYTES) * 1000 <= now) {
    return { ok: false, reason: "expired" };
  }
  return { ok: true, invoiceId: uuidFromBytes(body.subarray(0, INVOICE_ID_BYTES)) };
}

export function buildInvoicePayLink(invoiceId, origin) {
  const base = String(
    origin || process.env.APP_URL || process.env.APP_BASE_URL || "",
  ).replace(/\/$/, "");
  if (!base) {
    throw new Error("APP_URL or APP_BASE_URL must be configured for payment links");
  }
  return `${base}/pay/${createInvoicePayToken(invoiceId)}`;
}
