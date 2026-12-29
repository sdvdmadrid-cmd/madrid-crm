import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeJobInvoiceAmount,
  computeProjectProfit,
  extractJobEstimateBreakdown,
  summarizeInvoices,
} from "../../src/lib/project-pl-utils.js";

describe("project-pl-utils", () => {
  it("extracts estimated labor from estimate snapshot", () => {
    const breakdown = extractJobEstimateBreakdown({
      price: "5000",
      estimateSnapshot: {
        recommendedPrice: 5200,
        estimatedHours: 40,
        laborRate: 25,
        lineItems: [
          { label: "Labor", amount: 1000 },
          { label: "Materials", amount: 800 },
        ],
      },
    });

    assert.equal(breakdown.estimatedHours, 40);
    assert.equal(breakdown.estimatedLaborCost, 1000);
    assert.equal(breakdown.estimatedMaterialsCost, 800);
    assert.equal(breakdown.estimatedRevenue, 5200);
  });

  it("reads converted estimate snapshots that store items and total", () => {
    const breakdown = extractJobEstimateBreakdown({
      price: "",
      estimate_snapshot: {
        source: "approved_estimate",
        items: [
          { name: "Labor", qty: 2, unitPrice: 40, price: 80 },
          { name: "Materials", qty: 1, unitPrice: 25, price: 25 },
        ],
        subtotal: 105,
        tax: 6.56,
        total: 111.56,
      },
    });
    assert.equal(breakdown.estimatedLaborCost, 80);
    assert.equal(breakdown.estimatedMaterialsCost, 25);
    assert.equal(breakdown.estimatedRevenue, 111.56);
  });

  it("bills progress then final against the contract, not prior invoices", () => {
    const contractValue = 5000;
    const progress = computeJobInvoiceAmount({
      billingType: "progress",
      percent: 50,
      contractValue,
      alreadyInvoiced: 0,
    });
    assert.equal(progress, 2500);
    const finalBill = computeJobInvoiceAmount({
      billingType: "final",
      contractValue,
      alreadyInvoiced: progress,
    });
    assert.equal(finalBill, 2500);
    const extraProgress = computeJobInvoiceAmount({
      billingType: "progress",
      percent: 50,
      contractValue,
      alreadyInvoiced: 5000,
    });
    assert.equal(extraProgress, 0);
  });

  it("keeps change orders out of the contract remainder", () => {
    const summary = summarizeInvoices([
      { amount: "2500", status: "Sent", invoice_title: "Job — Progress (50%)" },
      {
        amount: "400",
        status: "Sent",
        internal_notes: "Generated from job P&L (change_order)",
        invoice_title: "Job — Change Order",
      },
      { amount: "900", status: "Cancelled" },
    ]);
    assert.equal(summary.invoicedTotal, 2900);
    assert.equal(summary.contractInvoicedTotal, 2500);
    assert.equal(
      computeJobInvoiceAmount({
        billingType: "final",
        contractValue: 5000,
        alreadyInvoiced: summary.contractInvoicedTotal,
      }),
      2500,
    );
  });

  it("summarizes paid vs open invoices", () => {
    const summary = summarizeInvoices([
      { total: 1000, status: "paid", paid_at: "2026-05-01" },
      { total: 500, status: "open" },
    ]);
    assert.equal(summary.paidTotal, 1000);
    assert.equal(summary.openTotal, 500);
    assert.equal(summary.invoicedTotal, 1500);
  });

  it("computes project profit with labor burden", () => {
    const profit = computeProjectProfit({
      revenue: 10000,
      laborBurden: 3500,
      materialsCost: 1200,
      equipmentCost: 300,
      subcontractorCost: 800,
      otherCosts: 200,
    });
    assert.equal(profit.totalCosts, 6000);
    assert.equal(profit.grossProfit, 4000);
    assert.equal(profit.marginPercent, 40);
    assert.equal(profit.profitAfterLabor, 6500);
  });
});
