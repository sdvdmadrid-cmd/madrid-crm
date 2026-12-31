import assert from "node:assert/strict";
import test from "node:test";
import jwt from "jsonwebtoken";

import { INVOICE_ID } from "./helpers/invoice-payment-harness.mjs";

const {
  INVOICE_PAY_LINK_TTL_SECONDS,
  buildInvoicePayLink,
  createInvoicePayToken,
  readInvoicePayToken,
} = await import("../../src/lib/invoice-public-access.js");

const INVALID = { ok: false, reason: "invalid" };

test("a token opens exactly its own invoice", () => {
  assert.deepEqual(readInvoicePayToken(createInvoicePayToken(INVOICE_ID)), {
    ok: true,
    invoiceId: INVOICE_ID,
  });
});

test("the link works long after Stripe's 24 hours and then reports expiry", () => {
  const token = createInvoicePayToken(INVOICE_ID);
  const days = (count) => Date.now() + count * 86_400_000;
  assert.equal(readInvoicePayToken(token, { now: days(2) }).ok, true);
  assert.equal(readInvoicePayToken(token, { now: days(364) }).ok, true);
  assert.deepEqual(
    readInvoicePayToken(token, {
      now: Date.now() + (INVOICE_PAY_LINK_TTL_SECONDS + 5) * 1000,
    }),
    { ok: false, reason: "expired" },
  );
});

test("changing any character makes the token invalid", () => {
  const token = createInvoicePayToken(INVOICE_ID);
  for (let i = 0; i < token.length; i += 1) {
    const swapped = token[i] === "A" ? "B" : "A";
    const edited = token.slice(0, i) + swapped + token.slice(i + 1);
    assert.deepEqual(readInvoicePayToken(edited), INVALID, `position ${i}`);
  }
});

test("garbage, truncated and padded tokens are invalid", () => {
  const token = createInvoicePayToken(INVOICE_ID);
  for (const value of ["", null, "abc", token.slice(0, -1), `${token}A`, `${token}=`]) {
    assert.deepEqual(readInvoicePayToken(value), INVALID);
  }
});

test("tokens made for another purpose or with another secret do not work", () => {
  const estimateStyle = jwt.sign(
    { purpose: "estimate_public", estimateId: INVOICE_ID },
    process.env.SESSION_SECRET,
  );
  assert.deepEqual(readInvoicePayToken(estimateStyle), INVALID);

  const original = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "a-completely-different-secret-value-123456";
  const foreign = createInvoicePayToken(INVOICE_ID);
  process.env.SESSION_SECRET = original;
  assert.deepEqual(readInvoicePayToken(foreign), INVALID);
});

test("the token does not reveal the invoice id", () => {
  const raw = Buffer.from(createInvoicePayToken(INVOICE_ID), "base64url");
  assert.equal(raw.includes(Buffer.from(INVOICE_ID.replace(/-/g, ""), "hex")), false);
});

test("links are short FieldBase URLs", () => {
  const link = buildInvoicePayLink(INVOICE_ID, "https://fieldbaseapp.net/");
  assert.match(link, /^https:\/\/fieldbaseapp\.net\/pay\/[A-Za-z0-9_-]{66}$/);
  assert.throws(() => createInvoicePayToken("not-a-uuid"));
});
