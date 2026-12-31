/**
 * Draft-value helpers for the New Estimate trade calculator.
 * Empty number fields stay blank while typing. Calculate fills template defaults.
 */

import { suggestedQuantities } from "./trade-estimate-entered-qty.js";

export function isAllowedNumericDraft(raw) {
  return raw === "" || /^-?\d*\.?\d*$/.test(String(raw ?? ""));
}

export function formatFieldDisplayValue(value) {
  if (value === "" || value === null || value === undefined) return "";
  return String(value);
}

export function wizardFieldDisplayValue(inputs, key) {
  if (!inputs || !Object.prototype.hasOwnProperty.call(inputs, key)) return "";
  return formatFieldDisplayValue(inputs[key]);
}

export function resolveWizardInputsForCalculate(inputs = {}, defaultInputs = {}) {
  const resolved = { ...defaultInputs, ...(inputs || {}) };
  for (const [key, fallback] of Object.entries(defaultInputs || {})) {
    const value = inputs?.[key];
    if (value === "" || value === null || value === undefined) {
      resolved[key] = fallback;
    }
  }
  return resolved;
}

/**
 * Refresh suggested quantities (fence posts, tile bags) after the job size
 * changes. Quantities the contractor typed or cleared are left alone.
 */
export function refreshSuggestedInputs(tradeKey, inputs = {}, defaultInputs = {}, typedKeys = new Set()) {
  const values = resolveWizardInputsForCalculate(inputs, defaultInputs);
  return { ...inputs, ...suggestedQuantities(tradeKey, values, typedKeys) };
}

/** Inputs sent to Calculate. A blank suggested quantity uses the suggestion. */
export function wizardInputsForCalculate(tradeKey, inputs = {}, defaultInputs = {}) {
  const values = resolveWizardInputsForCalculate(inputs, defaultInputs);
  const typed = new Set(
    Object.keys(inputs || {}).filter((key) => !["", null, undefined].includes(inputs[key])),
  );
  return { ...values, ...suggestedQuantities(tradeKey, values, typed) };
}

export function nextScopeNotesAfterCalculatorApply(current, lastApplied, incoming) {
  const notes = String(incoming || "").trim();
  const prev = String(current || "").trim();
  const last = String(lastApplied || "").trim();
  if (!notes) return prev;
  if (!prev || prev === last) return notes;
  if (last && prev.endsWith(last)) {
    const without = prev.slice(0, Math.max(0, prev.length - last.length)).replace(/\n+$/, "").trim();
    return without ? `${without}\n\n${notes}` : notes;
  }
  return `${prev}\n\n${notes}`;
}

export function scopeNotesAfterTradeSwitch(current, lastApplied) {
  const prev = String(current || "").trim();
  const last = String(lastApplied || "").trim();
  if (!last) return prev;
  if (prev === last) return "";
  if (prev.includes(last)) {
    return prev.replace(last, "").replace(/\n{3,}/g, "\n\n").trim();
  }
  return prev;
}
