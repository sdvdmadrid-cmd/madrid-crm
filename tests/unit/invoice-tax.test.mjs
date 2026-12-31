import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeManualInvoiceTotals,
  normalizeTaxRate,
  recoverPretaxSubtotal,
  resolveInvoiceTotalsForEdit,
  serializeInvoiceTaxFields,
  storedInvoiceCentsFromEstimate,
  taxRateFromState,
} from "../../src/lib/invoice-tax.js";

describe("manual invoice tax", () => {
  it("computes tax from line subtotal and rate", () => {
    const totals = computeManualInvoiceTotals({
      lineSubtotal: 1000,
      taxRate: 6.25,
    });
    assert.equal(totals.subtotal, 1000);
    assert.equal(totals.tax, 62.5);
    assert.equal(totals.total, 1062.5);
  });

  it("treats amount as tax-inclusive total when lines are empty", () => {
    const totals = computeManualInvoiceTotals({
      amount: 220,
      taxRate: 10,
    });
    assert.equal(totals.total, 220);
    assert.equal(totals.subtotal, 200);
    assert.equal(totals.tax, 20);
  });

  it("resolves texas default rate", () => {
    assert.equal(taxRateFromState("TX"), 6.25);
    assert.equal(normalizeTaxRate("8.25"), 8.25);
  });

  it("serializes persisted tax cents", () => {
    const fields = serializeInvoiceTaxFields({
      subtotal_cents: 100000,
      tax_cents: 6250,
      total_cents: 106250,
      amount: 1062.5,
    });
    assert.equal(fields.subtotal, 1000);
    assert.equal(fields.tax, 62.5);
    assert.equal(fields.taxRate, 6.25);
  });

  it("recovers pre-tax subtotal when handoff stored a tax-inclusive subtotal", () => {
    const fields = serializeInvoiceTaxFields({
      subtotal_cents: 1844337,
      tax_cents: 108490,
      total_cents: 1844337,
      amount: 18443.37,
    });
    assert.equal(fields.subtotal, 17358.47);
    assert.equal(fields.tax, 1084.9);
    assert.equal(fields.taxRate, 6.25);
    assert.equal(
      recoverPretaxSubtotal({
        subtotal: 18443.37,
        tax: 1084.9,
        total: 18443.37,
      }),
      17358.47,
    );
  });

  it("keeps the saved invoice total when lines and rate are unchanged", () => {
    const stored = {
      subtotal_cents: 1844337,
      tax_cents: 108490,
      total_cents: 1844337,
      amount: 18443.37,
    };
    const totals = resolveInvoiceTotalsForEdit({
      lineSubtotal: 17358.47,
      amount: 18443.37,
      taxRate: 6.25,
      stored,
    });
    assert.equal(totals.subtotal, 17358.47);
    assert.equal(totals.tax, 1084.9);
    assert.equal(totals.total, 18443.37);
  });

  it("writes pre-tax cents from an approved estimate", () => {
    const stored = storedInvoiceCentsFromEstimate({
      subtotal: 17358.47,
      tax: 1084.9,
      total: 18443.37,
    });
    assert.equal(stored.subtotalCents, 1735847);
    assert.equal(stored.taxCents, 108490);
    assert.equal(stored.totalCents, 1844337);
  });
});
