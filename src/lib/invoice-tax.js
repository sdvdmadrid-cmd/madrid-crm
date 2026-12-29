import { getUsStateTaxRate } from "./estimate-pricing.js";

function toMoney(value) {
  const parsed = Number(String(value ?? "").replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Number(parsed.toFixed(2)));
}

export function normalizeTaxRate(value) {
  const parsed = Number(String(value ?? "").replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(100, Math.max(0, Number(parsed.toFixed(3))));
}

export function taxRateFromState(stateCode, fallback = "TX") {
  const primary = getUsStateTaxRate(stateCode);
  if (primary > 0 || String(stateCode || "").trim()) {
    return normalizeTaxRate(primary);
  }
  return normalizeTaxRate(getUsStateTaxRate(fallback));
}

/**
 * Manual invoice totals.
 * - With line items: subtotal = lines, tax = rate × subtotal, total = sum.
 * - Without line items: `amount` is the invoice total (tax-inclusive). Tax is
 *   backed out of that total when a rate is present.
 */
export function computeManualInvoiceTotals({
  lineSubtotal = 0,
  amount = 0,
  taxRate = 0,
  taxCents = null,
  subtotalCents = null,
  totalCents = null,
} = {}) {
  const rate = normalizeTaxRate(taxRate);

  if (
    Number.isFinite(Number(taxCents)) &&
    Number.isFinite(Number(totalCents)) &&
    Number(totalCents) > 0 &&
    !(Number(lineSubtotal) > 0) &&
    !(toMoney(amount) > 0)
  ) {
    const subtotal =
      Number.isFinite(Number(subtotalCents)) && Number(subtotalCents) >= 0
        ? Number((Number(subtotalCents) / 100).toFixed(2))
        : Number((Number(totalCents) / 100 - Number(taxCents) / 100).toFixed(2));
    const tax = Number((Number(taxCents) / 100).toFixed(2));
    const total = Number((Number(totalCents) / 100).toFixed(2));
    return { subtotal, tax, taxRate: rate, total };
  }

  if (Number(lineSubtotal) > 0) {
    const subtotal = toMoney(lineSubtotal);
    const tax = Number(((subtotal * rate) / 100).toFixed(2));
    const total = Number((subtotal + tax).toFixed(2));
    return { subtotal, tax, taxRate: rate, total };
  }

  const total = toMoney(amount);
  if (rate > 0 && total > 0) {
    const subtotal = Number((total / (1 + rate / 100)).toFixed(2));
    const tax = Number((total - subtotal).toFixed(2));
    return { subtotal, tax, taxRate: rate, total };
  }

  return {
    subtotal: total,
    tax: 0,
    taxRate: rate,
    total,
  };
}

export function invoiceMoneyToCents(value) {
  return Math.round(toMoney(value) * 100);
}

export function serializeInvoiceTaxFields(doc = {}) {
  const taxCents = Number(doc.tax_cents);
  const subtotalCents = Number(doc.subtotal_cents);
  const totalCents = Number(doc.total_cents);
  const tax =
    Number.isFinite(taxCents) && taxCents >= 0
      ? Number((taxCents / 100).toFixed(2))
      : toMoney(doc.tax);
  const subtotal =
    Number.isFinite(subtotalCents) && subtotalCents >= 0
      ? Number((subtotalCents / 100).toFixed(2))
      : toMoney(doc.subtotal);
  let taxRate = normalizeTaxRate(doc.tax_rate ?? doc.taxRate);
  if (!(taxRate > 0) && subtotal > 0 && tax > 0) {
    taxRate = normalizeTaxRate((tax / subtotal) * 100);
  }
  return {
    tax,
    subtotal,
    taxRate,
    taxCents: Number.isFinite(taxCents) ? taxCents : invoiceMoneyToCents(tax),
    subtotalCents: Number.isFinite(subtotalCents)
      ? subtotalCents
      : invoiceMoneyToCents(subtotal),
    totalCents: Number.isFinite(totalCents)
      ? totalCents
      : invoiceMoneyToCents(doc.amount ?? doc.total),
  };
}
