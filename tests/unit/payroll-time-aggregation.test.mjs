import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  aggregateDailyHours,
  filterTimeRowsForPayPeriod,
  timeEntryInPayPeriod,
} from "../../src/lib/payroll-time-aggregation-core.js";

describe("payroll time period aggregation", () => {
  it("filters rows by clock_in calendar day", () => {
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
    const kept = filterTimeRowsForPayPeriod(rows, "2026-12-01", "2026-12-07");
    assert.equal(kept.length, 1);
    assert.equal(kept[0].hours, 8);
  });

  it("aggregates daily totals", () => {
    const rows = filterTimeRowsForPayPeriod(
      [
        {
          clock_in: "2026-12-02T12:00:00.000Z",
          hours: 3,
          entry_type: "regular",
        },
        {
          clock_in: "2026-12-02T18:00:00.000Z",
          hours: 2,
          entry_type: "regular",
        },
      ],
      "2026-12-01",
      "2026-12-07",
    );
    const { days, totals } = aggregateDailyHours(rows);
    assert.equal(days.length, 1);
    assert.equal(days[0].hoursRegular, 5);
    assert.equal(totals.hoursRegular, 5);
  });

  it("includes manual entries on created_at day", () => {
    assert.equal(
      timeEntryInPayPeriod(
        { created_at: "2026-12-03T10:00:00.000Z", hours: 1 },
        "2026-12-03",
        "2026-12-03",
      ),
      true,
    );
  });
});