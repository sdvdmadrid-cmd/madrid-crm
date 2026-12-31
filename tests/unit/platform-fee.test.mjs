import assert from "node:assert/strict";
import test from "node:test";

import {
  computeCardFeeBreakdown,
  describeCardFee,
  resolveCardFeeSettings,
} from "../../src/lib/platform-fee.js";

const fee = (cents, env = {}) => computeCardFeeBreakdown(cents, env);

test("$1,000 costs the contractor $29.30 processing plus $7.50 margin", () => {
  assert.deepEqual(fee(100_000), {
    processingCents: 2930,
    marginCents: 750,
    feeCents: 3680,
  });
});

test("exact amounts do not gain a cent from floating point", () => {
  assert.equal(fee(10_000).processingCents, 320);
  assert.equal(fee(20_000).feeCents, 610 + 150);
  assert.equal(fee(110_000).processingCents, 3220);
});

test("fractions of a cent round up, never against the platform", () => {
  // $33.33: 96.657 + 30 = 126.657 and 24.9975
  assert.deepEqual(fee(3333), {
    processingCents: 127,
    marginCents: 25,
    feeCents: 152,
  });
  for (let cents = 100; cents <= 200_000; cents += 37) {
    const { feeCents } = fee(cents);
    const stripeCost = Math.round(cents * 0.029 + 30);
    assert.ok(feeCents >= stripeCost + Math.floor(cents * 0.0075), `${cents}`);
  }
});

test("tiny charges keep the fee below the charge", () => {
  assert.equal(fee(50).feeCents, 33);
  assert.equal(fee(31).feeCents, 30);
  assert.equal(fee(20).feeCents, 19);
  assert.equal(fee(1).feeCents, 0);
  for (let cents = 1; cents < 100; cents += 1) {
    assert.ok(fee(cents).feeCents < cents);
  }
});

test("zero, negative and invalid amounts have no fee", () => {
  for (const amount of [0, -500, Number.NaN, undefined, "abc"]) {
    assert.equal(fee(amount).feeCents, 0);
  }
});

test("the margin is one setting, and zero margin is allowed", () => {
  assert.equal(fee(100_000, { FIELDBASE_PLATFORM_FEE_BPS: "100" }).feeCents, 3930);
  assert.equal(fee(100_000, { FIELDBASE_PLATFORM_FEE_BPS: "0" }).feeCents, 2930);
  assert.equal(
    fee(100_000, { FIELDBASE_PLATFORM_FEE_FIXED_CENTS: "25" }).feeCents,
    3705,
  );
});

test("the processing estimate can be overridden", () => {
  const env = {
    FIELDBASE_STRIPE_PROCESSING_FEE_BPS: "270",
    FIELDBASE_STRIPE_PROCESSING_FEE_FIXED_CENTS: "5",
  };
  assert.equal(fee(100_000, env).feeCents, 2705 + 750);
});

test("blank or broken settings fall back to defaults instead of a zero or NaN fee", () => {
  const defaults = resolveCardFeeSettings({});
  for (const value of ["", "  ", "abc", "-5", "NaN"]) {
    assert.deepEqual(
      resolveCardFeeSettings({
        FIELDBASE_STRIPE_PROCESSING_FEE_BPS: value,
        FIELDBASE_STRIPE_PROCESSING_FEE_FIXED_CENTS: value,
        FIELDBASE_PLATFORM_FEE_BPS: value,
        FIELDBASE_PLATFORM_FEE_FIXED_CENTS: value,
      }),
      defaults,
    );
  }
});

test("the contractor disclosure uses the same math as the charge", () => {
  assert.deepEqual(describeCardFee({}).example, {
    chargeCents: 100_000,
    feeCents: 3680,
    contractorReceivesCents: 96_320,
  });
});
