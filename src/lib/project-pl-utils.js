import { roundMoney } from "./payroll-money.js";

function parseMoney(value) {
  const n = Number(String(value ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function snapshotLines(snap) {
  if (Array.isArray(snap?.lineItems) && snap.lineItems.length) return snap.lineItems;
  if (Array.isArray(snap?.items) && snap.items.length) return snap.items;
  return [];
}

function lineLabel(row = {}) {
  return String(row.label || row.name || row.description || "");
}

/** Line total: stored `price`/`amount`, otherwise unit price × qty. */
function lineMoney(row = {}) {
  const qtyRaw = Number(row.qty ?? row.quantity ?? 1);
  const qty = Number.isFinite(qtyRaw) && qtyRaw !== 0 ? qtyRaw : 1;
  if (row.price !== undefined && row.price !== null && row.price !== "") {
    const price = parseMoney(row.price);
    if (price !== 0 || String(row.price).trim() === "0") return price;
  }
  if (row.amount !== undefined && row.amount !== null && row.amount !== "") {
    const amount = parseMoney(row.amount);
    if (amount !== 0 || String(row.amount).trim() === "0") return amount;
  }
  const unit = Number(row.unitPrice);
  if (Number.isFinite(unit)) return roundMoney(unit * qty);
  return 0;
}

export function isCancelledInvoiceStatus(status) {
  const value = String(status || "").trim().toLowerCase();
  return (
    value === "cancelled" ||
    value === "canceled" ||
    value === "void" ||
    value === "voided"
  );
}

export function isChangeOrderInvoice(inv = {}) {
  const notes = String(inv.internal_notes || inv.internalNotes || "");
  const title = String(
    inv.invoice_title || inv.invoiceTitle || inv.title || "",
  );
  return /change[_ ]order/i.test(`${notes}\n${title}`);
}

/**
 * Amount to bill for a job invoice.
 * Progress, final, and full bills are capped to the unpaid contract.
 * Change orders are extra and do not consume contract remainder.
 */
export function computeJobInvoiceAmount({
  billingType = "full",
  percent = 100,
  changeOrderAmount = 0,
  contractValue = 0,
  alreadyInvoiced = 0,
} = {}) {
  const contract = roundMoney(Math.max(0, Number(contractValue) || 0));
  const invoiced = roundMoney(Math.max(0, Number(alreadyInvoiced) || 0));
  const remaining = roundMoney(Math.max(0, contract - invoiced));

  if (billingType === "change_order") {
    return roundMoney(Number(changeOrderAmount) || 0);
  }

  const parsedPercent = Number(percent);
  const pct =
    Math.min(100, Math.max(0, Number.isFinite(parsedPercent) ? parsedPercent : 100)) /
    100;

  if (billingType === "progress") {
    return roundMoney(Math.min(contract * pct, remaining));
  }

  return remaining;
}

/** Extract estimated labor/materials/revenue from AI estimate snapshot or job price. */
export function extractJobEstimateBreakdown(job = {}) {
  const snap = job.estimate_snapshot || job.estimateSnapshot || null;
  const quotedPrice = parseMoney(job.price);

  if (!snap || typeof snap !== "object") {
    return {
      estimatedHours: 0,
      estimatedLaborCost: 0,
      estimatedMaterialsCost: 0,
      estimatedRevenue: quotedPrice,
      laborRate: 0,
    };
  }

  const lines = snapshotLines(snap);
  const laborLine = lines.find((row) =>
    /labor|mano|obra|work/i.test(lineLabel(row)),
  );
  const materialsLine = lines.find((row) =>
    /material|materiales|supplies/i.test(lineLabel(row)),
  );

  const estimatedHours = Number(snap.estimatedHours || 0);
  const laborRate = Number(snap.laborRate || 0);
  const estimatedLaborCost =
    lineMoney(laborLine) || roundMoney(estimatedHours * laborRate);
  const estimatedMaterialsCost = lineMoney(materialsLine);
  const snapshotTotal = Number(snap.total);
  const combined =
    (Number.isFinite(Number(snap.subtotal)) ? Number(snap.subtotal) : 0) +
    (Number.isFinite(Number(snap.tax)) ? Number(snap.tax) : 0);
  const estimatedRevenue =
    Number(snap.recommendedPrice || 0) ||
    (Number.isFinite(snapshotTotal) && snapshotTotal > 0 ? snapshotTotal : 0) ||
    (combined > 0 ? roundMoney(combined) : 0) ||
    quotedPrice;

  return {
    estimatedHours,
    estimatedLaborCost: roundMoney(estimatedLaborCost),
    estimatedMaterialsCost: roundMoney(estimatedMaterialsCost),
    estimatedRevenue: roundMoney(estimatedRevenue),
    laborRate,
  };
}

export function invoiceAmount(inv = {}) {
  const amount = parseMoney(inv.amount);
  if (amount > 0) return amount;
  const cents = Number(inv.total_cents || 0);
  if (cents > 0) return roundMoney(cents / 100);
  return parseMoney(inv.total);
}

export function invoicePaidDate(inv = {}) {
  const status = String(inv.status || "").toLowerCase();
  if (inv.stripe_last_payment_at) {
    return String(inv.stripe_last_payment_at).slice(0, 10);
  }
  if (status === "paid" && inv.updated_at) {
    return String(inv.updated_at).slice(0, 10);
  }
  if (inv.paid_at) return String(inv.paid_at).slice(0, 10);
  return null;
}

export function isInvoicePaid(inv = {}) {
  const status = String(inv.status || "").toLowerCase();
  return status === "paid" || Boolean(invoicePaidDate(inv));
}

/** Refunded or lost in a dispute, from the payments saved on the invoice. */
export function invoiceReturnedAmount(inv = {}) {
  const payments = Array.isArray(inv.payments) ? inv.payments : [];
  return roundMoney(
    payments.reduce(
      (sum, payment) =>
        sum +
        Number(payment?.refundedAmount || 0) +
        Number(payment?.disputeLostAmount || 0),
      0,
    ),
  );
}

/** Money the contractor received and still has. */
export function invoiceCollectedAmount(inv = {}) {
  const paid = Number(inv.paid_amount || 0);
  if (paid > 0) return paid;
  // Older paid invoices have no paid amount saved.
  return String(inv.status || "").toLowerCase() === "paid" ? invoiceAmount(inv) : 0;
}

export function summarizeInvoices(invoices = []) {
  let invoicedTotal = 0;
  let paidTotal = 0;
  let openTotal = 0;
  let paidInvoiceCount = 0;
  let paidInvoiceRevenue = 0;

  for (const inv of invoices) {
    if (isCancelledInvoiceStatus(inv.status)) continue;
    const total = invoiceAmount(inv);
    invoicedTotal += total;
    paidTotal += invoiceCollectedAmount(inv);
    if (isInvoicePaid(inv)) {
      paidInvoiceCount += 1;
      paidInvoiceRevenue += Math.max(0, total - invoiceReturnedAmount(inv));
      openTotal += Number(inv.balance_due || 0);
    } else {
      openTotal += Number(inv.balance_due ?? total);
    }
  }

  return {
    invoiceCount: invoices.length,
    invoicedTotal: roundMoney(invoicedTotal),
    paidTotal: roundMoney(paidTotal),
    openTotal: roundMoney(openTotal),
    paidInvoiceCount,
    /** Full value of every invoice with a payment, less money returned to the client. */
    paidInvoiceRevenue: roundMoney(paidInvoiceRevenue),
    contractInvoicedTotal: sumContractInvoices(invoices),
  };
}

/** Contract dollars already billed, excluding cancelled and change-order invoices. */
export function sumContractInvoices(invoices = []) {
  let total = 0;
  for (const inv of invoices) {
    if (isCancelledInvoiceStatus(inv.status)) continue;
    if (isChangeOrderInvoice(inv)) continue;
    total += invoiceAmount(inv);
  }
  return roundMoney(total);
}

export function computeProjectProfit({
  revenue,
  laborBurden = 0,
  materialsCost = 0,
  equipmentCost = 0,
  subcontractorCost = 0,
  otherCosts = 0,
}) {
  const totalCosts = roundMoney(
    laborBurden + materialsCost + equipmentCost + subcontractorCost + otherCosts,
  );
  const grossProfit = roundMoney(revenue - totalCosts);
  const marginPercent =
    revenue > 0 ? roundMoney((grossProfit / revenue) * 100) : 0;
  return {
    totalCosts,
    grossProfit,
    marginPercent,
    profitAfterLabor: roundMoney(revenue - laborBurden),
    netProfit: grossProfit,
  };
}

export function buildCostComparison(estimate = {}, actual = {}) {
  const rows = [
    { key: "labor", label: "Labor", estimated: estimate.laborCost ?? 0, actual: actual.laborBurden ?? 0 },
    { key: "materials", label: "Materials", estimated: estimate.materialsCost ?? 0, actual: actual.materialsCost ?? 0 },
    { key: "equipment", label: "Equipment", estimated: estimate.equipmentCost ?? 0, actual: actual.equipmentCost ?? 0 },
    { key: "subcontractor", label: "Subcontractors", estimated: estimate.subcontractorCost ?? 0, actual: actual.subcontractorCost ?? 0 },
    { key: "other", label: "Other", estimated: estimate.otherCost ?? 0, actual: actual.otherCost ?? 0 },
  ];

  return rows.map((row) => ({
    ...row,
    variance: roundMoney(Number(row.actual) - Number(row.estimated)),
    variancePercent:
      Number(row.estimated) > 0
        ? roundMoney(((Number(row.actual) - Number(row.estimated)) / Number(row.estimated)) * 100)
        : 0,
  }));
}
