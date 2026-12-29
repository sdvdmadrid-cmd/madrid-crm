import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  resolveBusinessTimeZone,
  zonedYmd,
} from "../../src/lib/payroll-business-timezone.js";
import {
  aggregateDailyHours,
  filterTimeRowsForPayPeriod,
  timeEntryInPayPeriod,
  timeEntryWorkDateIso,
} from "../../src/lib/payroll-time-aggregation-core.js";

const CHICAGO = "America/Chicago";

describe("resolveBusinessTimeZone", () => {
  it("prefers payroll_settings.metadata.businessTimeZone", () => {
    const tz = resolveBusinessTimeZone({
      metadata: { businessTimeZone: "America/Denver" },
      defaultWorkState: "TX",
    });
    assert.equal(tz, "America/Denver");
  });

  it("falls back from defaultWorkState when metadata is empty", () => {
    assert.equal(
      resolveBusinessTimeZone({ metadata: {}, defaultWorkState: "CA" }),
      "America/Los_Angeles",
    );
  });
});

describe("payroll time period aggregation", () => {
  it("filters rows by clock_in calendar day in business TZ", () => {
    const rows = [
      {
        clock_in: "2026-12-01T15:00:00.000Z",
        hours: 8,
        entry_type: "regular",
      },
      {
        clock_in: "2026-12-08T15:00:00.000Z",
        hours: 4,
        entry_type: "regular",
      },
    ];
    const kept = filterTimeRowsForPayPeriod(
      rows,
      "2026-12-01",
      "2026-12-07",
      CHICAGO,
    );
    assert.equal(kept.length, 1);
    assert.equal(kept[0].hours, 8);
  });

  it("assigns work day across UTC midnight for America/Chicago", () => {
    const row = { clock_in: "2026-12-03T05:30:00.000Z", hours: 2 };
    assert.equal(timeEntryWorkDateIso(row, CHICAGO), "2026-12-02");
    assert.equal(timeEntryWorkDateIso(row, "UTC"), "2026-12-03");
    assert.equal(
      timeEntryInPayPeriod(row, "2026-12-02", "2026-12-02", CHICAGO),
      true,
    );
    assert.equal(
      timeEntryInPayPeriod(row, "2026-12-03", "2026-12-03", CHICAGO),
      false,
    );
    assert.equal(zonedYmd("2026-12-03T05:30:00.000Z", CHICAGO), "2026-12-02");
  });

  it("aggregates daily totals in business TZ", () => {
    const rows = filterTimeRowsForPayPeriod(
      [
        {
          clock_in: "2026-12-02T12:00:00.000Z",
          hours: 3,
          entry_type: "regular",
        },
        {
          clock_in: "2026-12-03T05:30:00.000Z",
          hours: 2,
          entry_type: "regular",
        },
      ],
      "2026-12-02",
      "2026-12-02",
      CHICAGO,
    );
    const { days, totals } = aggregateDailyHours(rows, CHICAGO);
    assert.equal(days.length, 1);
    assert.equal(days[0].date, "2026-12-02");
    assert.equal(days[0].hoursRegular, 5);
    assert.equal(totals.hoursRegular, 5);
  });

  it("includes manual entries on created_at day in business TZ", () => {
    assert.equal(
      timeEntryInPayPeriod(
        { created_at: "2026-12-03T05:30:00.000Z", hours: 1 },
        "2026-12-02",
        "2026-12-02",
        CHICAGO,
      ),
      true,
    );
  });
});