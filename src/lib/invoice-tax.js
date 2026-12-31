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

function moneyFromCents(cents, fallback) {
  if (Number.isFinite(cents) && cents >= 0) {
    return Number((cents / 100).toFixed(2));
  }
  return toMoney(fallback);
}

function storedTotalFromDoc(doc, totalCents) {
  if (Number.isFinite(totalCents) && totalCents > 0) {
    return Number((totalCents / 100).toFixed(2));
  }
  return toMoney(doc.amount ?? doc.total);
}

/**
 * Historical estimate-approval invoices stored the tax-inclusive total in
 * `subtotal_cents`. Detect that and recover the pre-tax subtotal so the
 * derived rate stays the real rate.
 */
export function recoverPretaxSubtotal({ subtotal = 0, tax = 0, total = 0 } = {}) {
  const safeSubtotal = toMoney(subtotal);
  const safeTax = toMoney(tax);
  const safeTotal = toMoney(total);
  if (!(safeTax > 0) || !(safeTotal > 0)) return safeSubtotal;

  const inclusive =
    Math.abs(safeSubtotal - safeTotal) <= 0.02 ||
    (safeSubtotal > 0 &&
      safeSubtotal + 0.02 >= safeTotal &&
      Math.abs(safeSubtotal + safeTax - safeTotal) > 0.05);
  if (inclusive) {
    return Number(Math.max(0, safeTotal - safeTax).toFixed(2));
  }
  if (!(safeSubtotal > 0)) {
    return Number(Math.max(0, safeTotal - safeTax).toFixed(2));
  }
  return safeSubtotal;
}

export function storedInvoiceCentsFromEstimate(estimate = {}) {
  const total = toMoney(estimate.total ?? estimate.amount);
  const tax = toMoney(estimate.tax);
  const rawSubtotal = toMoney(estimate.subtotal);
  const subtotal =
    rawSubtotal > 0 &&
    (tax <= 0 || Math.abs(rawSubtotal + tax - total) <= 0.05)
      ? rawSubtotal
      : recoverPretaxSubtotal({ subtotal: rawSubtotal, tax, total });
  return {
    amount: total,
    subtotal,
    tax,
    subtotalCents: invoiceMoneyToCents(subtotal),
    taxCents: invoiceMoneyToCents(tax),
    totalCents: invoiceMoneyToCents(total),
  };
}

export function resolveInvoiceTotalsForEdit({
  lineSubtotal = 0,
  amount = 0,
  taxRate = 0,
  stored = null,
} = {}) {
  const storedFields = stored ? serializeInvoiceTaxFields(stored) : null;
  const storedTotal = stored
    ? toMoney(stored.amount ?? stored.total ?? storedFields?.totalCents / 100)
    : 0;
  const rate = normalizeTaxRate(taxRate);
  const storedRate = storedFields ? storedFields.taxRate : 0;
  const linesMatchStored =
    storedFields &&
    storedTotal > 0 &&
    Number(lineSubtotal) > 0 &&
    storedFields.subtotal > 0 &&
    Math.abs(Number(lineSubtotal) - storedFields.subtotal) <= 0.02 &&
    (!(rate > 0) ||
      !(storedRate > 0) ||
      Math.abs(rate - storedRate) < 0.0005);

  if (linesMatchStored) {
    return {
      subtotal: storedFields.subtotal,
      tax: storedFields.tax,
      taxRate: storedRate || rate,
      total: storedTotal,
    };
  }

  return computeManualInvoiceTotals({
    lineSubtotal,
    amount,
    taxRate: rate || storedRate,
  });
}

export function serializeInvoiceTaxFields(doc = {}) {
  const taxCents = Number(doc.tax_cents ?? doc.taxCents);
  const subtotalCents = Number(doc.subtotal_cents ?? doc.subtotalCents);
  const totalCents = Number(doc.total_cents ?? doc.totalCents);
  const tax =
    Number.isFinite(taxCents) && taxCents >= 0
      ? Number((taxCents / 100).toFixed(2))
      : toMoney(doc.tax);
  const rawSubtotal = moneyFromCents(subtotalCents, doc.subtotal);
  const total = storedTotalFromDoc(doc, totalCents);
  const subtotal = recoverPretaxSubtotal({
    subtotal: rawSubtotal,
    tax,
    total,
  });
  let taxRate = normalizeTaxRate(doc.tax_rate ?? doc.taxRate);
  if (!(taxRate > 0) && subtotal > 0 && tax > 0) {
    taxRate = normalizeTaxRate((tax / subtotal) * 100);
  }
  return {
    tax,
    subtotal,
    taxRate,
    taxCents: Number.isFinite(taxCents) ? taxCents : invoiceMoneyToCents(tax),
    subtotalCents: invoiceMoneyToCents(subtotal),
    totalCents: Number.isFinite(totalCents)
      ? totalCents
      : invoiceMoneyToCents(doc.amount ?? doc.total),
  };
}
