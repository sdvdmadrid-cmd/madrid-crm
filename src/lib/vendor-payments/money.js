import { paymentError } from "./errors.js";

/** numeric(12,2) ceiling used by the existing bills table. */
export const MAX_MONEY_CENTS = 999999999999;

const MONEY_TEXT = /^\d+(\.\d{1,2})?$/;

function centsFromCanonical(text) {
  const [dollars, fraction = ""] = text.split(".");
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents > MAX_MONEY_CENTS) {
    throw paymentError("AMOUNT_INVALID", "Payment amount is outside the allowed range.");
  }
  return cents;
}

/**
 * Parse a payment amount into integer cents.
 * Rejects blanks, signs, commas, and more than two decimal places.
 * Invalid input becomes an error, never zero.
 */
export function parseStrictMoneyToCents(value, { allowZero = false } = {}) {
  let cents;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) {
      throw paymentError("AMOUNT_INVALID", "Payment amount is invalid.");
    }
    const scaled = value * 100;
    cents = Math.round(scaled);
    if (Math.abs(scaled - cents) > 1e-6) {
      throw paymentError("AMOUNT_INVALID", "Payment amount must use at most two decimal places.");
    }
    if (!Number.isSafeInteger(cents) || cents > MAX_MONEY_CENTS) {
      throw paymentError("AMOUNT_INVALID", "Payment amount is outside the allowed range.");
    }
  } else if (typeof value === "string" && MONEY_TEXT.test(value.trim())) {
    cents = centsFromCanonical(value.trim());
  } else {
    throw paymentError("AMOUNT_INVALID", "Payment amount is invalid.");
  }

  if (cents < 0 || (!allowZero && cents === 0)) {
    throw paymentError("AMOUNT_INVALID", "Payment amount must be greater than zero.");
  }
  return cents;
}

export function centsToDecimal(cents) {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  const dollars = Math.floor(absolute / 100);
  const fraction = String(absolute % 100).padStart(2, "0");
  return `${sign}${dollars}.${fraction}`;
}
