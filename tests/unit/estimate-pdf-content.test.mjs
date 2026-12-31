import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  customerFacingEstimateNotes,
  deriveServiceTitleFromScope,
  displayServiceLineName,
  lineItemShortDescription,
  parseScopeOfWorkBlocks,
  buildPaymentSchedule,
  estimateServiceLineAmounts,
} from "../../src/lib/estimate-pdf-content.js";

describe("estimate-pdf-content", () => {
  it("derives service title from first scope line", () => {
    const title = deriveServiceTitleFromScope(
      "Landscape renovation\n- Remove old sod\n- Install new turf",
    );
    assert.equal(title, "Landscape renovation");
  });

  it("replaces Base Price with service title", () => {
    const name = displayServiceLineName(
      { id: "base_price", name: "Base Price", qty: 1 },
      { serviceTitle: "Weekly lawn maintenance" },
    );
    assert.equal(name, "Weekly lawn maintenance");
  });

  it("parses bullet scope lines", () => {
    const { bullets, paragraphs } = parseScopeOfWorkBlocks(
      "Overview paragraph\n- First task\n- Second task",
    );
    assert.equal(paragraphs[0], "Overview paragraph");
    assert.deepEqual(bullets, ["First task", "Second task"]);
  });

  it("derives unit price when only a line total is stored", () => {
    const amounts = estimateServiceLineAmounts({ qty: 4, price: 200 });
    assert.equal(amounts.unit, 50);
    assert.equal(amounts.lineTotal, 200);
  });

  it("multiplies unit price when the line total is absent", () => {
    const amounts = estimateServiceLineAmounts({ qty: 3, unitPrice: 40 });
    assert.equal(amounts.unit, 40);
    assert.equal(amounts.lineTotal, 120);
  });

  it("strips a repeated Scope of work label from customer notes", () => {
    const cleaned = customerFacingEstimateNotes(
      "Roof replacement for Preview Customer.\n\nScope of work:\nRoofing ~27.6 squares.",
    );
    assert.equal(
      cleaned,
      "Roof replacement for Preview Customer.\nRoofing ~27.6 squares.",
    );
    assert.equal(/scope of work:/i.test(cleaned), false);
  });

  it("shows a short line description when it differs from the item name", () => {
    assert.equal(
      lineItemShortDescription({
        name: "Architectural shingles",
        description: "27.6 squares",
      }),
      "27.6 squares",
    );
    assert.equal(
      lineItemShortDescription({
        description: "Architectural shingles",
        details: "Tear-off and install",
      }),
      "Tear-off and install",
    );
  });

  it("builds payment schedule from total", () => {
    const schedule = buildPaymentSchedule(1000, { depositPercent: 50 });
    assert.equal(schedule.deposit, 500);
    assert.equal(schedule.finalPayment, 500);
  });
});
