/**
 * Card fee math for Connect destination charges.
 *
 * On this charge type Stripe debits its processing cost from the FieldBase
 * platform balance, not from the contractor. The application fee therefore has
 * to cover that cost AND the FieldBase margin, or FieldBase loses money.
 *
 * Settings (basis points: 100 = 1%):
 *   FIELDBASE_STRIPE_PROCESSING_FEE_BPS          default 290 (2.9%)
 *   FIELDBASE_STRIPE_PROCESSING_FEE_FIXED_CENTS  default 30
 *   FIELDBASE_PLATFORM_FEE_BPS                   default 75 (0.75%), the margin
 *   FIELDBASE_PLATFORM_FEE_FIXED_CENTS           default 0
 *
 * Server only: the settings are not exposed to the browser bundle.
 */
export const DEFAULT_PROCESSING_FEE_BPS = 290;
export const DEFAULT_PROCESSING_FEE_FIXED_CENTS = 30;
export const DEFAULT_MARGIN_BPS = 75;
export const DEFAULT_MARGIN_FIXED_CENTS = 0;

const EXAMPLE_CHARGE_CENTS = 100_000;

function readNonNegativeNumber(value, fallback) {
  const raw = String(value ?? "").trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function resolveCardFeeSettings(env = process.env) {
  return {
    processingBps: readNonNegativeNumber(
      env.FIELDBASE_STRIPE_PROCESSING_FEE_BPS,
      DEFAULT_PROCESSING_FEE_BPS,
    ),
    processingFixedCents: readNonNegativeNumber(
      env.FIELDBASE_STRIPE_PROCESSING_FEE_FIXED_CENTS,
      DEFAULT_PROCESSING_FEE_FIXED_CENTS,
    ),
    marginBps: readNonNegativeNumber(
      env.FIELDBASE_PLATFORM_FEE_BPS,
      DEFAULT_MARGIN_BPS,
    ),
    marginFixedCents: readNonNegativeNumber(
      env.FIELDBASE_PLATFORM_FEE_FIXED_CENTS,
      DEFAULT_MARGIN_FIXED_CENTS,
    ),
  };
}

/** Rounds up; the epsilon stops float noise from adding a cent to exact results. */
function percentPlusFixedCents(totalCents, bps, fixedCents) {
  return Math.ceil((totalCents * bps) / 10_000 + fixedCents - 1e-9);
}

/**
 * @param {number} amountCents amount actually charged to the client
 * @returns {{ processingCents: number, marginCents: number, feeCents: number }}
 */
export function computeCardFeeBreakdown(amountCents, env = process.env) {
  const total = Math.max(0, Math.round(Number(amountCents) || 0));
  if (total <= 0) return { processingCents: 0, marginCents: 0, feeCents: 0 };

  const settings = resolveCardFeeSettings(env);
  // Each part rounds up on its own so neither can eat a cent of the other.
  const processingCents = percentPlusFixedCents(
    total,
    settings.processingBps,
    settings.processingFixedCents,
  );
  const marginCents = percentPlusFixedCents(
    total,
    settings.marginBps,
    settings.marginFixedCents,
  );

  return {
    processingCents,
    marginCents,
    // Stripe rejects an application fee that is not below the charge.
    feeCents: Math.min(processingCents + marginCents, total - 1),
  };
}

/** Fee facts shown to contractors before they accept card payments. */
export function describeCardFee(env = process.env) {
  const { feeCents } = computeCardFeeBreakdown(EXAMPLE_CHARGE_CENTS, env);
  return {
    ...resolveCardFeeSettings(env),
    example: {
      chargeCents: EXAMPLE_CHARGE_CENTS,
      feeCents,
      contractorReceivesCents: EXAMPLE_CHARGE_CENTS - feeCents,
    },
  };
}
