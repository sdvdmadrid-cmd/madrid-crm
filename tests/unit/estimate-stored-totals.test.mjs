import test from "node:test";
import assert from "node:assert/strict";
import {
  customerDocumentPretaxTotal,
  resolveEstimateStoredTotals,
} from "../../src/lib/estimate-stored-totals.js";
import { customerDocumentServices } from "../../src/lib/trade-estimate-pricing.js";

test("resolveEstimateStoredTotals keeps a marked-up quote total above the line-item sum", () => {
  const stored = resolveEstimateStoredTotals({
    services: [
      { id: "haul", qty: 2, unitPrice: 285, price: 570 },
      { id: "miles", qty: 20, unitPrice: 4.25, price: 85 },
      { id: "empty", qty: 20, unitPrice: 2.75, price: 55 },
      { id: "dump", qty: 30, unitPrice: 12, price: 360 },
      { id: "mob", qty: 1, unitPrice: 185, price: 185 },
    ],
    tax: 0,
    total: 1658.61,
  });
  assert.equal(stored.subtotal, 1658.61);
  assert.equal(stored.total, 1658.61);
});

test("resolveEstimateStoredTotals uses the line-item sum when no markup total is sent", () => {
  const stored = resolveEstimateStoredTotals({
    services: [{ qty: 1, unitPrice: 100, price: 100 }],
    tax: 8,
  });
  assert.equal(stored.subtotal, 100);
  assert.equal(stored.total, 108);
});

test("customer documents spread entered-rate lines to the estimate total without naming overhead", () => {
  const lines = customerDocumentServices(
    [
      { id: "haul", name: "Haul", qty: 2, unitPrice: 285, price: 570 },
      { id: "mob", name: "Mobilization", qty: 1, unitPrice: 185, price: 185 },
    ],
    customerDocumentPretaxTotal(1255, 0, 1658.61),
  );
  assert.equal(
    lines.some((row) => /overhead|profit/i.test(`${row.id} ${row.name}`)),
    false,
  );
  assert.equal(
    Number(lines.reduce((sum, row) => sum + Number(row.price || 0), 0).toFixed(2)),
    1658.61,
  );
});
