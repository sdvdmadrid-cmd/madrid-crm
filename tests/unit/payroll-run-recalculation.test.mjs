import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { callRoute, db, sessionCookie } from "../helpers/route-harness.mjs";
import { seedCompany } from "../helpers/seed-company.mjs";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const RUN = "payroll/runs/[id]";

let acme;
let owner;

const ymd = (days) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
const call = (name, method, id, body) =>
  callRoute(name, method, { cookie: owner, params: { id }, body });
const calculate = (id) => call(`${RUN}/calculate`, "POST", id, {});
const approve = (id) => call(`${RUN}/approve`, "POST", id, { action: "approve" });
const importTime = (id) => call(`${RUN}/import-time`, "POST", id, {});
const runRow = (id) => db.tables.payroll_runs.find((row) => row.id === id);

/** What the pay run screen shows: the line, the totals and the status. */
async function screen(id) {
  const { json } = await call(RUN, "GET", id);
  const { run, items, needsCalculation } = json.data;
  const [item] = items;
  return {
    id: item?.id,
    status: run.status,
    hours: item ? item.hoursRegular + item.hoursOvertime : 0,
    gross: item?.grossPay ?? 0,
    net: item?.netPay ?? 0,
    totalGross: run.totals.grossPay ?? 0,
    totalNet: run.totals.netPay ?? 0,
    needsCalculation,
  };
}

async function saveHours(id, hoursRegular, extra = {}) {
  const { id: itemId } = await screen(id);
  return call(RUN, "PATCH", id, {
    items: [{ id: itemId, employeeId: acme.employeeId, hoursRegular, hoursOvertime: 0, hourlyRate: 31.5, ...extra }],
  });
}

async function newRun(hoursRegular) {
  const { json } = await callRoute("payroll/runs", "POST", {
    cookie: owner,
    body: {
      periodStart: ymd(-4), periodEnd: ymd(2), payDate: ymd(4), scheduleType: "weekly",
      items:
        hoursRegular === undefined
          ? []
          : [{ employeeId: acme.employeeId, hoursRegular, hourlyRate: 31.5 }],
    },
  });
  return json.data.id;
}

async function calculatedRun(hours = 8) {
  if (hours) addShift({ startedHoursAgo: 30, hours });
  const id = await newRun(hours ? undefined : 0);
  assert.equal((await calculate(id)).status, 200);
  return id;
}

function addShift({ startedHoursAgo, hours }) {
  const clockIn = Date.now() - startedHoursAgo * HOUR;
  const row = {
    id: `abc00000-0000-4000-8000-${String((db.tables.payroll_time_entries?.length || 0) + 1).padStart(12, "0")}`,
    tenant_id: acme.tenantId, employee_id: acme.employeeId, entry_type: "regular", hourly_rate: 31.5,
    clock_in: new Date(clockIn).toISOString(), created_at: new Date(clockIn).toISOString(),
    clock_out: hours ? new Date(clockIn + hours * HOUR).toISOString() : null,
    hours: hours || 0, status: hours ? "submitted" : "open",
    pay_run_item_id: null, metadata: {},
  };
  db.tables.payroll_time_entries = [...(db.tables.payroll_time_entries || []), row];
  return row;
}

/** The company sets the clock-out of a forgotten shift. */
async function correctShift(shift, hours) {
  const { toZonedInput } = await import("../../src/lib/payroll-business-timezone.js");
  shift.clock_in = new Date(Math.floor(new Date(shift.clock_in) / 60_000) * 60_000).toISOString();
  const out = new Date(new Date(shift.clock_in).getTime() + hours * HOUR);
  const corrected = await callRoute("payroll/time-entries/review", "POST", {
    cookie: owner,
    body: { entryId: shift.id, clockOutLocal: toZonedInput(out, "America/Chicago") },
  });
  assert.equal(corrected.status, 200, corrected.text);
}

const line = () => db.tables.payroll_run_items[0];
const leave = () => [Number(line().pto_hours || 0), Number(line().sick_hours || 0)];

beforeEach(async () => {
  db.reset();
  acme = await seedCompany(db);
  owner = await sessionCookie(acme.sessions.owner);
});

describe("pay follows the hours of a pay run", () => {
  it("keeps clock hours when the pay run is saved with a different hour count", async () => {
    const id = await calculatedRun(8);
    const before = await screen(id);
    assert.deepEqual([before.hours, before.gross, before.totalGross], [8, 252, 252]);

    const refused = await saveHours(id, 0);
    assert.equal(refused.status, 409);
    assert.equal(refused.json.code, "PUNCH_HOURS_LOCKED");
    const after = await screen(id);
    assert.deepEqual([after.hours, after.gross, after.totalGross], [8, 252, 252]);
  });

  it("does not pay a typed hour count that is not on the clock", async () => {
    const id = await calculatedRun(8);
    const refused = await saveHours(id, 10);
    assert.equal(refused.status, 409);
    assert.equal((await screen(id)).gross, 252);
  });

  it("follows a new hourly rate too", async () => {
    const id = await calculatedRun(8);
    await saveHours(id, 8, { hourlyRate: 40 });
    assert.equal((await screen(id)).totalGross, 320);
  });

  it("keeps a draft as a draft and says that it is not calculated", async () => {
    const id = await newRun(8);
    const refusedSave = await saveHours(id, 6);
    assert.equal(refusedSave.status, 409);
    const after = await screen(id);
    assert.deepEqual([after.status, after.hours, after.gross], ["draft", 8, 0]);
    assert.equal(after.needsCalculation, true);
    const refused = await approve(id);
    assert.equal(refused.status, 409);
    assert.equal(refused.json.code, "RUN_NEEDS_CALCULATION");
  });

  it("does not touch the pay when only the title changes", async () => {
    const id = await calculatedRun(8);
    await call(RUN, "PATCH", id, { title: "Week 52" });
    assert.deepEqual([runRow(id).status, runRow(id).totals.grossPay], ["calculated", 252]);
  });

  it("does not change an approved run", async () => {
    const id = await calculatedRun(8);
    await approve(id);
    assert.ok((await saveHours(id, 0)).status >= 400);
    const after = await screen(id);
    assert.deepEqual([after.status, after.hours, after.gross], ["approved", 8, 252]);
  });
});

describe("approval refuses pay that does not match the hours", () => {
  it("catches a run that was already wrong before the fix", async () => {
    const id = await calculatedRun(8);
    db.tables.payroll_run_items[0].hours_regular = 0;
    assert.equal((await screen(id)).needsCalculation, true);

    const refused = await approve(id);
    assert.equal(refused.status, 409);
    assert.equal(refused.json.code, "RUN_NEEDS_CALCULATION");
    assert.equal(runRow(id).status, "calculated");

    await calculate(id);
    assert.equal((await approve(id)).status, 200);
    assert.equal((await screen(id)).totalGross, 252);
  });

  it("catches totals that do not match the lines", async () => {
    const id = await calculatedRun(8);
    runRow(id).totals = { ...runRow(id).totals, grossPay: 999 };
    assert.equal((await approve(id)).status, 409);
  });

  it("stays closed when the pay cannot be updated after a save", async () => {
    const id = await calculatedRun(8);
    const { id: itemId } = await screen(id);
    db.failures.set("payroll_settings", "settings are down");
    const failed = await call(RUN, "PATCH", id, {
      items: [{ id: itemId, employeeId: acme.employeeId, hoursRegular: 8, hourlyRate: 40 }],
    });
    assert.equal(failed.status, 500);
    db.failures.clear();

    const after = await screen(id);
    assert.deepEqual([after.status, after.hours, after.gross, after.totalGross], ["calculated", 8, 252, 252]);
    assert.equal((await approve(id)).status, 200);
  });

  it("reports hours that could not be saved", async () => {
    const id = await calculatedRun(8);
    const { id: itemId } = await screen(id);
    db.failures.set("payroll_run_items", "write refused");
    const failed = await call(RUN, "PATCH", id, {
      items: [{ id: itemId, employeeId: acme.employeeId, hoursRegular: 8, hourlyRate: 40 }],
    });
    assert.equal(failed.status, 500);
    assert.match(failed.json.error, /write refused/);
  });

  it("sends a readable error when calculate or import fails", async () => {
    const id = await calculatedRun(8);
    await approve(id);
    for (const attempt of [calculate, importTime]) {
      const failed = await attempt(id);
      assert.equal(failed.status, 500);
      assert.match(failed.json.error, /locked/i);
    }
  });
});

describe("time entries and the pay of a calculated run", () => {
  it("updates the pay when time is imported", async () => {
    addShift({ startedHoursAgo: 30, hours: 8 });
    const id = await newRun();
    await calculate(id);
    assert.equal((await screen(id)).totalGross, 252);

    addShift({ startedHoursAgo: 10, hours: 4 });
    const imported = await importTime(id);
    assert.equal(imported.status, 200, imported.text);
    const after = await screen(id);
    assert.deepEqual([after.status, after.hours, after.gross, after.totalGross], ["calculated", 12, 378, 378]);
  });

  it("leaves the run alone when there is no new time", async () => {
    const id = await calculatedRun(8);
    const before = await screen(id);
    await importTime(id);
    assert.deepEqual(await screen(id), before);
  });

  it("pays a forgotten shift nothing until it is corrected, then its corrected hours", async () => {
    const shift = addShift({ startedHoursAgo: 30 });
    const id = await newRun(0);
    await calculate(id);
    assert.deepEqual([(await screen(id)).hours, (await screen(id)).totalGross], [0, 0]);

    await correctShift(shift, 8);
    await calculate(id);
    const after = await screen(id);
    assert.deepEqual([after.hours, after.gross, after.totalGross], [8, 252, 252]);
    assert.equal((await approve(id)).status, 200);
  });
});

describe("approval waits for corrected hours", () => {
  const refuses = async (id) => {
    const refused = await approve(id);
    assert.equal(refused.status, 409, refused.text);
    assert.equal(refused.json.code, "RUN_HAS_UNPAID_HOURS");
    assert.equal(runRow(id).status, "calculated");
  };

  for (const [name, take] of [["calculate", calculate], ["import", importTime]]) {
    it(`refuses until ${name} brings the corrected shift into the run`, async () => {
      const shift = addShift({ startedHoursAgo: 30 });
      const id = await newRun();
      await calculate(id);
      await correctShift(shift, 8);
      await refuses(id);

      assert.equal((await take(id)).status, 200);
      const after = await screen(id);
      assert.deepEqual([after.hours, after.gross], [8, 252]);
      assert.equal((await approve(id)).status, 200);
    });
  }

  it("still refuses when only the typed hours are saved", async () => {
    addShift({ startedHoursAgo: 60, hours: 4 });
    const shift = addShift({ startedHoursAgo: 30 });
    const id = await newRun();
    await calculate(id);
    await correctShift(shift, 8);
    const saved = await saveHours(id, 4);
    assert.equal(saved.status, 200, saved.text);
    assert.equal((await screen(id)).hours, 4);
    await refuses(id);
  });

  it("is not fooled by hours that were typed for another day", async () => {
    const shift = addShift({ startedHoursAgo: 30 });
    const id = await calculatedRun(8);
    await correctShift(shift, 8);
    const { json } = await call(RUN, "GET", id);
    assert.deepEqual(json.data.timeGaps.unpaid.map((row) => row.hours), [8]);
    await refuses(id);
  });

  it("does not wait for a shift that still has no clock-out", async () => {
    addShift({ startedHoursAgo: 30 });
    const id = await calculatedRun(8);
    const { json } = await call(RUN, "GET", id);
    assert.equal(json.data.timeGaps.needsReview.length, 1);
    assert.equal((await approve(id)).status, 200);
  });

  it("does not let the pay run replace clock hours", async () => {
    addShift({ startedHoursAgo: 30, hours: 8 });
    const id = await newRun();
    await calculate(id);
    const refused = await saveHours(id, 6);
    assert.equal(refused.status, 409);
    assert.equal((await screen(id)).gross, 252);
    assert.equal((await approve(id)).status, 200);
  });

  it("pays the corrected clock times after import", async () => {
    const shift = addShift({ startedHoursAgo: 30, hours: 8 });
    const id = await newRun();
    await calculate(id);
    const { toZonedInput } = await import("../../src/lib/payroll-business-timezone.js");
    const clockIn = new Date(Math.floor(new Date(shift.clock_in) / 60_000) * 60_000);
    shift.clock_in = clockIn.toISOString();
    const corrected = await callRoute("payroll/time-entries/review", "POST", {
      cookie: owner,
      body: {
        entryId: shift.id,
        clockInLocal: toZonedInput(clockIn, "America/Chicago"),
        clockOutLocal: toZonedInput(new Date(clockIn.getTime() + 6 * HOUR), "America/Chicago"),
      },
    });
    assert.equal(corrected.status, 200, corrected.text);
    assert.equal((await screen(id)).needsCalculation, true);
    assert.equal((await importTime(id)).status, 200);
    const after = await screen(id);
    assert.deepEqual([after.hours, after.gross, after.totalGross], [6, 189, 189]);
  });

  it("does not pay manual hours that have no clock times", async () => {
    const added = await callRoute("payroll/time-entries", "POST", {
      cookie: owner,
      body: { action: "manual", employeeId: acme.employeeId, entryType: "regular", hours: 4, hourlyRate: 31.5 },
    });
    assert.equal(added.status, 400);
    assert.equal(added.json.code, "MANUAL_HOURS_NOT_PAID");
    const id = await newRun();
    await calculate(id);
    assert.equal((await screen(id)).totalGross, 0);
  });

  it("does not wait for hours that another run holds", async () => {
    addShift({ startedHoursAgo: 30, hours: 8 });
    await calculate(await newRun());
    const second = await calculatedRun(2);
    assert.equal((await approve(second)).status, 200);
  });
});

describe("PTO and sick hours of a pay run", () => {
  const addLeave = async (entryType, hours) => {
    const added = await callRoute("payroll/time-entries", "POST", {
      cookie: owner,
      body: { action: "manual", employeeId: acme.employeeId, entryType, hours, hourlyRate: 31.5 },
    });
    assert.equal(added.status, 200, added.text);
  };

  it("pays them, and keeps them when the save does not send them", async () => {
    addShift({ startedHoursAgo: 30, hours: 8 });
    await addLeave("pto", 4);
    await addLeave("sick", 2);
    const id = await newRun();
    await calculate(id);
    assert.deepEqual(leave(), [4, 2]);
    assert.equal((await screen(id)).gross, 14 * 31.5);

    const refused = await saveHours(id, 6);
    assert.equal(refused.status, 409);
    assert.deepEqual(leave(), [4, 2]);
    assert.equal((await screen(id)).gross, 14 * 31.5);

    await calculate(id);
    assert.deepEqual(leave(), [4, 2]);
    assert.equal((await screen(id)).gross, 14 * 31.5);
    assert.equal((await approve(id)).status, 200);
  });

  it("changes them when the request sends them", async () => {
    const id = await calculatedRun(8);
    await saveHours(id, 8, { ptoHours: 4, sickHours: 2 });
    assert.deepEqual(leave(), [4, 2]);
    await saveHours(id, 8, { ptoHours: 0 });
    assert.deepEqual(leave(), [0, 2]);
    assert.equal((await screen(id)).gross, 10 * 31.5);
  });

  it("keeps them on a line that is saved without its id", async () => {
    const id = await calculatedRun(8);
    await saveHours(id, 8, { ptoHours: 4 });
    const refused = await saveHours(id, 5, { id: undefined });
    assert.equal(refused.status, 409);
    assert.deepEqual(leave(), [4, 0]);
    assert.equal(line().hours_regular, 8);
  });

  it("keeps them when a corrected shift is taken into the run", async () => {
    const shift = addShift({ startedHoursAgo: 30 });
    const id = await calculatedRun(0);
    await saveHours(id, 0, { ptoHours: 4, sickHours: 2 });
    await correctShift(shift, 8);
    await calculate(id);
    assert.deepEqual(leave(), [4, 2]);
    assert.equal((await screen(id)).gross, 14 * 31.5);
  });

  it("does not hand them to another employee when the line changes hands", async () => {
    const other = "9e000000-0000-4000-8000-000000000000";
    db.tables.payroll_employees.push({ ...db.tables.payroll_employees[0], id: other, first_name: "Other" });
    const id = await calculatedRun(8);
    await saveHours(id, 8, { ptoHours: 4, sickHours: 2 });
    await saveHours(id, 8, { employeeId: other });
    const moved = db.tables.payroll_run_items.find((row) => row.employee_id === other);
    assert.deepEqual([Number(moved.pto_hours || 0), Number(moved.sick_hours || 0)], [0, 0]);
    assert.equal(Number(moved.hours_regular || 0), 0);
    assert.equal(Number(moved.gross_pay || 0), 0);
  });
});
