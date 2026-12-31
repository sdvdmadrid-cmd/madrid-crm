import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { callRoute, db, findMoneyKeys, sessionCookie } from "../helpers/route-harness.mjs";
import { seedCompany } from "../helpers/seed-company.mjs";

const { capturePayrollPunchGps, readPunchMetadata } = await import(
  "../../src/lib/payroll-client-geolocation.js"
);
const { isShiftInReview } = await import("../../src/lib/payroll-open-shift.js");
const { toZonedInput, zonedInputToUtc } = await import("../../src/lib/payroll-business-timezone.js");
const { aiRunPayrollForWeek } = await import("../../src/lib/payroll-ai-tools.js");

const HOUR = 3_600_000;
const MINUTE = 60_000;
const ZONE = "America/Chicago";
const SITE = { enabled: true, latitude: 30.2672, longitude: -97.7431, radiusMeters: 200 };
const AT_SITE = { lat: 30.2673, lng: -97.7432, accuracy: 9 };
const FAR_AWAY = { lat: 41.8781, lng: -87.6298, accuracy: 12 };
const REVIEW = "payroll/time-entries/review";

let acme;
let owner;
let worker;

const entries = () => db.tables.payroll_time_entries || [];
const clock = (action, metadata, cookie = worker) =>
  callRoute("portal/payroll/time", "POST", { cookie, body: { action, metadata } });
const myTime = async () => (await callRoute("portal/payroll/time", "GET", { cookie: worker })).json.data;
const setClockOut = (entryId, clockOutLocal, cookie = owner) =>
  callRoute(REVIEW, "POST", { cookie, body: { entryId, clockOutLocal } });
const local = (iso) => toZonedInput(iso, ZONE);
const ymd = (iso, days = 0) => local(new Date(new Date(iso).getTime() + days * 24 * HOUR)).slice(0, 10);

/** Clocks in and moves the clock-in back by `ms`. */
async function openShift(ms, cookie = worker) {
  const started = await clock("clock_in", {}, cookie);
  assert.equal(started.status, 200, started.text);
  const row = entries().find((entry) => entry.id === started.json.data.id);
  row.clock_in = new Date(Date.now() - ms).toISOString();
  return row;
}

const setWorkArea = (workGeofence) => {
  db.tables.payroll_settings.find((row) => row.tenant_id === acme.tenantId).metadata = { workGeofence };
};

beforeEach(async () => {
  db.reset();
  acme = await seedCompany(db);
  owner = await sessionCookie(acme.sessions.owner);
  worker = await sessionCookie(acme.sessions.worker);
});

afterEach(() => mock.timers.reset());

describe("punch location", () => {
  it("saves the location of both punches for the company and tells the worker nothing", async () => {
    const started = await clock("clock_in", { gps: AT_SITE });
    const ended = await clock("clock_out", { gps: FAR_AWAY });
    for (const punch of [started, ended]) {
      assert.equal(punch.status, 200, punch.text);
      assert.doesNotMatch(punch.text, /latitude|geofence|location|30\.26|41\.87/i);
    }
    const row = entries()[0];
    assert.equal(row.clock_in_latitude, AT_SITE.lat);
    assert.equal(row.clock_in_gps_accuracy, 9);
    assert.equal(row.clock_out_longitude, FAR_AWAY.lng);

    const list = await callRoute("payroll/time-entries", "GET", { cookie: owner });
    const [entry] = list.json.data.items;
    assert.equal(entry.employeeName, "Acme Worker");
    assert.equal(entry.clockOutLatitude, FAR_AWAY.lat);
    assert.equal(entry.metadata.clockInLocation.source, "employee");
    assert.doesNotMatch(JSON.stringify(await myTime()), /latitude|geofence|location/i);
  });

  it("saves the punch with the reason when there is no location", async () => {
    await clock("clock_in", { locationReason: "denied" });
    await clock("clock_out", { locationReason: "timeout" });
    const row = entries()[0];
    assert.equal(row.status, "submitted");
    assert.equal(row.clock_in_latitude, null);
    assert.equal(row.metadata.clockInLocation.reason, "denied");
    assert.equal(row.metadata.clockOutLocation.reason, "timeout");
  });

  it("drops a reason that is not on the list", async () => {
    await clock("clock_in", { locationReason: "<b>anything</b>" });
    assert.equal(entries()[0].metadata.clockInLocation.reason, "unknown");
  });

  it("accepts punches outside the work area from the worker and the company", async () => {
    setWorkArea(SITE);
    const mine = await clock("clock_in", { gps: FAR_AWAY });
    assert.equal(mine.status, 200, mine.text);
    assert.equal(mine.json.geofenceWarning, undefined);
    assert.equal(entries()[0].clock_in_geofence_status, "outside");

    const byOwner = await callRoute("payroll/time-entries", "POST", {
      cookie: owner,
      body: { action: "clock_out", employeeId: acme.employeeId, metadata: { gps: FAR_AWAY } },
    });
    assert.equal(byOwner.status, 200, byOwner.text);
    assert.match(byOwner.json.geofenceWarning, /outside the work area/i);
    assert.equal(entries()[0].clock_out_geofence_status, "outside");
    assert.equal(entries()[0].metadata.clockOutLocation.source, "company");
  });

  it("saves the location without a warning when the box is off", async () => {
    setWorkArea({ ...SITE, enabled: false });
    await clock("clock_in", { gps: FAR_AWAY });
    assert.equal(entries()[0].clock_in_latitude, FAR_AWAY.lat);
    assert.equal(entries()[0].clock_in_geofence_status, "disabled");
  });
});

describe("reading the location in the browser", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const withLocation = (getCurrentPosition) =>
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: getCurrentPosition ? { geolocation: { getCurrentPosition } } : {},
    });
  afterEach(() => Object.defineProperty(globalThis, "navigator", original));

  it("returns the position once", async () => {
    withLocation((ok) => ok({ coords: { latitude: 1, longitude: 2, accuracy: 3 } }));
    const { gps } = await readPunchMetadata();
    assert.deepEqual([gps.lat, gps.lng, gps.accuracy], [1, 2, 3]);
  });

  for (const [code, reason] of [[1, "denied"], [2, "unavailable"], [3, "timeout"]]) {
    it(`gives the reason "${reason}"`, async () => {
      withLocation((_ok, fail) => fail({ code }));
      assert.deepEqual(await readPunchMetadata(), { locationReason: reason });
    });
  }

  it("does not wait for a permission prompt nobody answers", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    withLocation(() => {});
    const pending = capturePayrollPunchGps();
    mock.timers.tick(8000);
    assert.deepEqual(await pending, { gps: null, reason: "timeout" });
  });

  it("works on a device without location", async () => {
    withLocation(null);
    assert.deepEqual(await readPunchMetadata(), { locationReason: "unsupported" });
  });
});

describe("forgotten clock-out", () => {
  it("still closes normally at 13 h 59 min", async () => {
    await openShift(13 * HOUR + 59 * MINUTE);
    assert.equal((await myTime()).shiftNeedsReview, false);
    const ended = await clock("clock_out");
    assert.equal(ended.status, 200, ended.text);
    assert.equal(ended.json.data.hours, 13.98);
  });

  it("needs review at 14 h 01 min and cannot be closed with the current time", async () => {
    const row = await openShift(14 * HOUR + MINUTE);
    const mine = await myTime();
    assert.equal(mine.shiftNeedsReview, true);
    assert.equal(mine.openClock, null);
    assert.equal(mine.recentEntries[0].needsReview, true);

    const ended = await clock("clock_out");
    assert.equal(ended.status, 409);
    assert.equal(ended.json.code, "SHIFT_NEEDS_REVIEW");
    assert.equal(ended.json.error, "Your last shift needs a clock-out time. Your company will fix it.");
    const byOwner = await callRoute("payroll/time-entries", "POST", {
      cookie: owner, body: { action: "clock_out", employeeId: acme.employeeId },
    });
    assert.equal(byOwner.status, 409);
    assert.equal(row.clock_out, null);
    assert.equal(row.hours, 0);
  });

  it("does not block a new shift, and closing the new one leaves the old one alone", async () => {
    const old = await openShift(20 * HOUR);
    const older = await openShift(44 * HOUR);
    const started = await clock("clock_in");
    assert.equal(started.status, 200, started.text);
    assert.equal((await myTime()).openClock.id, started.json.data.id);
    assert.equal((await clock("clock_in")).json.code, "ALREADY_CLOCKED_IN");

    const ended = await clock("clock_out");
    assert.equal(ended.status, 200, ended.text);
    assert.equal(ended.json.data.id, started.json.data.id);
    assert.deepEqual([old.status, older.status], ["open", "open"]);
  });

  it("lets the company set the time, recalculates the hours and keeps the original", async () => {
    const row = await openShift(30 * HOUR);
    const clockIn = row.clock_in;
    const list = await callRoute(REVIEW, "GET", { cookie: owner });
    assert.deepEqual(list.json.data.items.map((item) => item.employeeName), ["Acme Worker"]);

    const saved = await setClockOut(row.id, local(new Date(new Date(clockIn).getTime() + 8 * HOUR)));
    assert.equal(saved.status, 200, saved.text);
    assert.ok(Math.abs(row.hours - 8) <= 0.02, `${row.hours}`);
    assert.equal(row.status, "submitted");
    assert.equal(row.clock_in, clockIn);

    const audit = db.tables.payroll_audit_log.find((item) => item.action === "set_clock_out");
    assert.equal(audit.actor_id, acme.tenantId);
    assert.equal(audit.before_snapshot.clockOut, null);
    assert.equal(audit.before_snapshot.clockIn, clockIn);
    assert.equal(audit.after_snapshot.clockOut, row.clock_out);
    assert.equal((await callRoute(REVIEW, "GET", { cookie: owner })).json.data.items.length, 0);
    assert.equal((await setClockOut(row.id, local(row.clock_out))).json.code, "ENTRY_ALREADY_CLOSED");
  });

  it("refuses a time before the clock-in, in the future or not valid", async () => {
    const row = await openShift(20 * HOUR);
    const cases = [
      [local(new Date(new Date(row.clock_in).getTime() - HOUR)), "CLOCK_OUT_BEFORE_CLOCK_IN"],
      [local(new Date(Date.now() + 2 * HOUR)), "CLOCK_OUT_IN_FUTURE"],
      ["2026-02-31T10:00", "CLOCK_OUT_INVALID"],
      ["", "CLOCK_OUT_INVALID"],
    ];
    for (const [value, code] of cases) {
      const result = await setClockOut(row.id, value);
      assert.equal(result.status, 400, value);
      assert.equal(result.json.code, code, value);
    }
    assert.equal(row.status, "open");
  });

  it("only touches shifts that need review", async () => {
    const row = await openShift(5 * HOUR);
    const result = await setClockOut(row.id, local(new Date(Date.now() - HOUR)));
    assert.equal(result.json.code, "SHIFT_NOT_IN_REVIEW");
    assert.equal(row.status, "open");
  });

  it("is closed to workers, viewers, signed-out visitors and other companies", async () => {
    const row = await openShift(20 * HOUR);
    const time = local(new Date(Date.now() - 12 * HOUR));
    const birch = await seedCompany(db, { n: 2, name: "Birch" });
    const viewer = await sessionCookie(acme.sessions.viewer);
    const birchOwner = await sessionCookie(birch.sessions.owner);

    for (const [cookie, status] of [[worker, 403], [viewer, 403], ["", 401], [birchOwner, 404]]) {
      assert.equal((await setClockOut(row.id, time, cookie)).status, status);
    }
    for (const [cookie, status] of [[worker, 403], [viewer, 403], ["", 401]]) {
      assert.equal((await callRoute(REVIEW, "GET", { cookie })).status, status);
    }
    const theirs = await callRoute(REVIEW, "GET", { cookie: birchOwner });
    assert.deepEqual(theirs.json.data.items, []);
    assert.equal(row.status, "open");

    const admin = await sessionCookie(acme.sessions.admin);
    assert.equal((await setClockOut(row.id, time, admin)).status, 200);
  });

  it("does not approve a shift that is still open", async () => {
    const row = await openShift(3 * HOUR);
    const approve = () =>
      callRoute("payroll/time-entries", "POST", {
        cookie: owner, body: { action: "approve", entryId: row.id },
      });
    const refused = await approve();
    assert.equal(refused.status, 409);
    assert.match(refused.json.error, /clock them out first/i);
    assert.equal(row.status, "open");
    await clock("clock_out");
    assert.equal((await approve()).status, 200);
    assert.equal(row.status, "approved");
  });

  it("counts only clock rows on the employee clock", async () => {
    const clockIn = new Date(Date.now() - 8 * HOUR);
    db.tables.payroll_time_entries = [
      {
        id: "abc00000-0000-4000-8000-000000000011",
        tenant_id: acme.tenantId,
        employee_id: acme.employeeId,
        entry_type: "regular",
        clock_in: clockIn.toISOString(),
        clock_out: new Date(clockIn.getTime() + 6 * HOUR).toISOString(),
        hours: 6,
        status: "submitted",
        metadata: {},
        created_at: clockIn.toISOString(),
      },
      {
        id: "abc00000-0000-4000-8000-000000000012",
        tenant_id: acme.tenantId,
        employee_id: acme.employeeId,
        entry_type: "regular",
        clock_in: null,
        clock_out: null,
        hours: 4,
        status: "submitted",
        metadata: {},
        created_at: new Date().toISOString(),
      },
    ];
    const mine = await myTime();
    assert.equal(mine.recentEntries.length, 1);
    assert.equal(mine.recentEntries[0].hours, 6);
    assert.equal(mine.recentEntries[0].clockIn, clockIn.toISOString());
    assert.equal(mine.weekAggregation.totalHours, 6);
  });

  it("shows a worker no money", async () => {
    await openShift(20 * HOUR);
    assert.deepEqual(findMoneyKeys(await myTime()), []);
  });
});

describe("pay runs and shifts in review", () => {
  const post = (name, id, body = {}) =>
    callRoute(name, "POST", { cookie: owner, params: { id }, body });
  const calculate = (id) => post("payroll/runs/[id]/calculate", id);
  const gaps = async (id) =>
    (await callRoute("payroll/runs/[id]", "GET", { cookie: owner, params: { id } })).json.data.timeGaps;
  const paid = (id) =>
    (db.tables.payroll_run_items || [])
      .filter((item) => item.run_id === id)
      .reduce((sum, item) => sum + Number(item.hours_regular) + Number(item.hours_overtime), 0);
  async function newRun(around) {
    const run = await callRoute("payroll/runs", "POST", {
      cookie: owner,
      body: {
        periodStart: ymd(around, -2), periodEnd: ymd(around, 2), payDate: ymd(around, 4),
        scheduleType: "weekly",
      },
    });
    assert.equal(run.status, 200, run.text);
    return run.json.data.id;
  }
  const fix = (row, hours) =>
    setClockOut(row.id, local(new Date(new Date(row.clock_in).getTime() + hours * HOUR)));
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 0.02, `${actual} vs ${expected}`);

  it("names who is missing, pays nothing before the correction and counts it once after", async () => {
    const row = await openShift(30 * HOUR);
    const run = await newRun(row.clock_in);
    await calculate(run);
    assert.equal(paid(run), 0);
    assert.deepEqual((await gaps(run)).needsReview.map((shift) => shift.employeeName), ["Acme Worker"]);

    const saved = await fix(row, 8);
    assert.equal(saved.json.data.closedRun, null);
    const after = await gaps(run);
    assert.deepEqual(after.needsReview, []);
    near(after.unpaid[0].hours, 8);

    await calculate(run);
    await calculate(run);
    near(paid(run), 8);
    assert.deepEqual((await gaps(run)).unpaid, []);
    const second = await newRun(row.clock_in);
    await calculate(second);
    assert.equal(paid(second), 0);
  });

  it("says so when the run was already finalized, and a new run pays the hours once", async () => {
    const row = await openShift(30 * HOUR);
    await openShift(5 * HOUR);
    await clock("clock_out");
    const run = await newRun(row.clock_in);
    await calculate(run);
    const approve = (action) => post("payroll/runs/[id]/approve", run, { action });
    assert.equal((await approve("approve")).status, 200);
    assert.equal((await approve("finalize")).status, 200);

    const saved = await fix(row, 8);
    assert.equal(saved.json.data.closedRun.id, run);
    near((await gaps(run)).unpaid[0].hours, 8);
    near(paid(run), 5);

    const extra = await newRun(row.clock_in);
    await calculate(extra);
    near(paid(extra), 8);
    near(paid(run), 5);
    assert.deepEqual((await gaps(run)).unpaid, []);
  });

  it("does not report hours the owner typed into a run that is approved", async () => {
    const row = await openShift(30 * HOUR);
    const run = await newRun(row.clock_in);
    await calculate(run);
    db.tables.payroll_runs.find((item) => item.id === run).status = "approved";
    db.tables.payroll_run_items = [
      {
        id: "typed", tenant_id: acme.tenantId, run_id: run, employee_id: acme.employeeId,
        hours_regular: 8.1, hours_overtime: 0,
      },
    ];
    await fix(row, 8);
    assert.deepEqual((await gaps(run)).unpaid, []);
  });

  it("marks the hours the AI assistant pays, so no other run pays them again", async () => {
    await openShift(HOUR);
    await clock("clock_out");
    const made = await aiRunPayrollForWeek(acme.tenantId, "owner", acme.tenantId, "weekly");
    assert.equal(made.ok, true);
    near(paid(made.runId), 1);
    const second = await newRun(new Date());
    await calculate(second);
    assert.equal(paid(second), 0);
  });
});

describe("night shifts and clock changes", () => {
  it("counts elapsed time, not the time on the clock", () => {
    const inReview = (from, to) =>
      isShiftInReview(zonedInputToUtc(from, ZONE).toISOString(), zonedInputToUtc(to, ZONE).getTime());
    assert.equal(inReview("2026-06-10T18:00", "2026-06-11T07:59"), false);
    assert.equal(inReview("2026-06-10T18:00", "2026-06-11T08:00"), true);
    // Spring: 14 hours on the clock are 13 real hours. Autumn: 13 are 14.
    assert.equal(inReview("2026-03-07T18:00", "2026-03-08T08:00"), false);
    assert.equal(inReview("2026-10-31T18:00", "2026-11-01T07:00"), true);
  });

  it("reads company time on both sides of a clock change", () => {
    const utc = (value, zone = ZONE) => zonedInputToUtc(value, zone)?.toISOString() ?? null;
    assert.equal(utc("2026-03-08T01:30"), "2026-03-08T07:30:00.000Z");
    assert.equal(utc("2026-03-08T02:30"), null);
    assert.equal(utc("2026-03-08T03:30"), "2026-03-08T08:30:00.000Z");
    assert.equal(utc("2026-11-01T00:30"), "2026-11-01T05:30:00.000Z");
    assert.equal(utc("2026-11-01T01:30"), "2026-11-01T07:30:00.000Z");
    assert.equal(utc("2026-11-01T03:00"), "2026-11-01T09:00:00.000Z");
    assert.equal(utc("2026-07-01T00:00", "America/New_York"), "2026-07-01T04:00:00.000Z");
    assert.equal(toZonedInput("2026-07-01T05:00:00.000Z", ZONE), "2026-07-01T00:00");
  });

  it("corrects a night shift over a clock change with its real hours, in the company's zone", async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date("2026-03-08T20:00:00.000Z") });
    db.tables.payroll_settings[0].metadata = { businessTimeZone: "America/New_York" };
    const cookie = await sessionCookie(acme.sessions.owner);
    const row = await openShift(0, await sessionCookie(acme.sessions.worker));
    row.clock_in = zonedInputToUtc("2026-03-07T22:00", "America/New_York").toISOString();
    const saved = await setClockOut(row.id, "2026-03-08T06:00", cookie);
    assert.equal(saved.status, 200, saved.text);
    assert.equal(row.hours, 7);
    assert.equal(row.clock_out, "2026-03-08T10:00:00.000Z");
  });
});

describe("review notice", () => {
  const job = (secret = "cron-secret") => {
    process.env.PAYROLL_CRON_SECRET = "cron-secret";
    return import("../../src/app/api/payroll/shift-review/process/route.js").then((route) =>
      route.GET(
        new Request("http://localhost:3000/api/payroll/shift-review/process", {
          headers: secret ? { authorization: `Bearer ${secret}` } : {},
        }),
      ),
    );
  };
  const notices = () =>
    (db.tables.payroll_reminders || []).filter((row) => row.reminder_type === "missing_hours");
  const emails = () =>
    (db.tables.email_logs || []).filter((row) => JSON.stringify(row).includes("payroll_shift_review"));
  afterEach(() => delete process.env.PAYROLL_CRON_SECRET);

  it("needs the job's secret", async () => {
    await openShift(20 * HOUR);
    assert.equal((await job("")).status, 401);
    assert.equal((await job("wrong")).status, 401);
    assert.equal(notices().length, 0);
  });

  it("emails the company once per shift", async () => {
    const first = await openShift(20 * HOUR);
    await openShift(5 * HOUR);
    assert.equal((await (await job()).json()).data.notified, 1);
    assert.equal((await (await job()).json()).data.notified, 0);
    assert.deepEqual(notices().map((row) => row.metadata.timeEntryId), [first.id]);
    assert.equal(emails().length, 1);
    assert.match(JSON.stringify(emails()[0]), /owner@acme\.test/);
  });

  it("does not email about shifts forgotten long ago", async () => {
    await openShift(10 * 24 * HOUR);
    assert.equal((await (await job()).json()).data.notified, 0);
    assert.equal((await callRoute(REVIEW, "GET", { cookie: owner })).json.data.items.length, 1);
  });
});
