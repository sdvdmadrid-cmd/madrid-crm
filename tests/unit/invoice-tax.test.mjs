import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeManualInvoiceTotals,
  normalizeTaxRate,
  serializeInvoiceTaxFields,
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
});
