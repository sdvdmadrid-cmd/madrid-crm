/**
 * Stored estimate money. Contractor line items keep entered rates, so the
 * line-item sum can be lower than the quote total when overhead and profit
 * are included. Customer documents use the stored pre-tax total.
 */

function toMoney(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function round2(value) {
  return Math.round(toMoney(value) * 100) / 100;
}

export function sumEstimateServiceLines(services) {
  if (!Array.isArray(services)) return 0;
  let cents = 0;
  for (const service of services) {
    const qty = Number.isFinite(Number(service?.qty)) ? Number(service.qty) : 1;
    const unit = Number.isFinite(Number(service?.unitPrice ?? service?.price))
      ? Number(service?.unitPrice ?? service?.price)
      : 0;
    const explicit = service?.price !== undefined ? Number(service.price) : NaN;
    const lineTotal = Number.isFinite(explicit) ? explicit : unit * qty;
    if (!Number.isFinite(lineTotal)) continue;
    cents += Math.round(lineTotal * 100);
  }
  return cents / 100;
}

export function resolveEstimateStoredTotals({
  services = [],
  tax = 0,
  total,
  fallbackSubtotal,
} = {}) {
  const safeTax = round2(Math.max(0, toMoney(tax)));
  const hasLines = Array.isArray(services) && services.length > 0;
  const lineSubtotal = hasLines
    ? round2(sumEstimateServiceLines(services))
    : round2(Math.max(0, toMoney(fallbackSubtotal)));
  const lineTotal = round2(lineSubtotal + safeTax);
  const requestedTotal = Number(total);

  if (Number.isFinite(requestedTotal) && requestedTotal > lineTotal + 0.009) {
    const storedTotal = round2(requestedTotal);
    return {
      subtotal: round2(Math.max(0, storedTotal - safeTax)),
      tax: safeTax,
      total: storedTotal,
    };
  }

  return {
    subtotal: lineSubtotal,
    tax: safeTax,
    total: lineTotal,
  };
}

export function customerDocumentPretaxTotal(subtotal, tax, total) {
  const safeTax = round2(Math.max(0, toMoney(tax)));
  const fromTotal = round2(Math.max(0, toMoney(total) - safeTax));
  const storedSubtotal = round2(Math.max(0, toMoney(subtotal)));
  return fromTotal > storedSubtotal ? fromTotal : storedSubtotal;
}
