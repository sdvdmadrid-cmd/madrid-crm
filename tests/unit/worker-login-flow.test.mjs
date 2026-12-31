import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { callRoute, db, findMoneyKeys, readSetCookie, sessionCookie } from "../helpers/route-harness.mjs";
import { seedCompany } from "../helpers/seed-company.mjs";

const { aiCreatePayrollEmployee, aiDeactivatePayrollEmployee } = await import(
  "../../src/lib/workspace-agent/tools/platform-ops.js"
);

const HOUR = 3_600_000;
const day = (offset) => new Date(Date.now() + offset * 24 * HOUR).toISOString().slice(0, 10);

let acme;
let owner;

const post = (name, options) => callRoute(name, "POST", options);
const employeeRow = (id) => db.tables.payroll_employees.find((row) => row.id === id);
const issue = (cookie, id) => post("payroll/employees/[id]/login", { cookie, params: { id } });

async function createEmployee(cookie, email, extra = {}) {
  const created = await post("payroll/employees", {
    cookie,
    body: {
      firstName: "Rosa", lastName: "Diaz", email, phone: "5125550111", addressStreet: "9 Elm St",
      addressCity: "Austin", addressState: "TX", addressZip: "78701", workState: "TX", taxForm: "w2",
      payType: "hourly", hourlyRate: 27.5, filingStatus: "single", status: "active", ...extra,
    },
  });
  return created;
}

async function signIn(email, password) {
  const login = await post("auth/login", { body: { email, password, redirect: "/invoices" } });
  return { login, cookie: login.status === 200 ? readSetCookie(login.headers) : "" };
}

const clock = (cookie, action, extra = {}) =>
  post("portal/payroll/time", { cookie, body: { action, ...extra } });
const hours = (cookie) => callRoute("portal/payroll/time", "GET", { cookie });

/** Clocks in and out, with the clock-in moved back so the entry has real hours. */
async function work(cookie, length) {
  const started = await clock(cookie, "clock_in");
  assert.equal(started.status, 200, started.text);
  const row = db.tables.payroll_time_entries.find((entry) => entry.id === started.json.data.id);
  row.clock_in = new Date(Date.now() - length * HOUR).toISOString();
  const ended = await clock(cookie, "clock_out");
  assert.equal(ended.status, 200, ended.text);
  return { started, ended, row };
}

beforeEach(async () => {
  db.reset();
  acme = await seedCompany(db);
  owner = await sessionCookie(acme.sessions.owner);
});

describe("from new employee to pay run", () => {
  it("creates, signs in, clocks, shows hours to both sides and pays them once", async () => {
    const created = await createEmployee(owner, "rosa@acme.test");
    assert.equal(created.status, 200, created.text);
    const { email, initialPassword } = created.json.workerCredentials;
    const employeeId = created.json.data.id;

    const { login, cookie } = await signIn(email, initialPassword);
    assert.equal(login.status, 200, login.text);
    assert.equal(login.json.data.role, "worker");
    assert.equal(login.json.redirectTo, "/portal/payroll");

    const first = await work(cookie, 5);
    for (const punch of [first.started, first.ended]) {
      assert.deepEqual(findMoneyKeys(punch.json), []);
      assert.deepEqual(
        Object.keys(punch.json.data).sort(),
        ["clockIn", "clockOut", "entryType", "hours", "id", "needsReview", "status"],
      );
    }
    assert.equal(first.row.hourly_rate, 27.5);

    const mine = await hours(cookie);
    assert.equal(mine.status, 200);
    assert.deepEqual(findMoneyKeys(mine.json), []);
    assert.equal(mine.json.data.employeeName, "Rosa Diaz");
    assert.equal(mine.json.data.recentEntries.length, 1);
    assert.equal(mine.json.data.recentEntries[0].hours, 5);

    const theirs = await callRoute("payroll/time-entries", "GET", {
      cookie: owner,
      query: `?employeeId=${employeeId}`,
    });
    assert.equal(theirs.json.data.items.length, 1);
    assert.equal(theirs.json.data.items[0].hours, 5);

    const run = await post("payroll/runs", {
      cookie: owner,
      body: { periodStart: day(-3), periodEnd: day(2), payDate: day(4), scheduleType: "weekly" },
    });
    assert.equal(run.status, 200, run.text);
    const calculate = () =>
      post("payroll/runs/[id]/calculate", { cookie: owner, params: { id: run.json.data.id } });
    const paidHours = () => {
      const items = db.tables.payroll_run_items.filter((item) => item.employee_id === employeeId);
      assert.equal(items.length, 1);
      return Number(items[0].hours_regular) + Number(items[0].hours_overtime);
    };

    assert.equal((await calculate()).status, 200);
    assert.equal(paidHours(), 5);
    assert.equal((await calculate()).status, 200);
    assert.equal(paidHours(), 5);

    await work(cookie, 3);
    assert.equal((await calculate()).status, 200);
    assert.equal(paidHours(), 8);

    const second = await post("payroll/runs", {
      cookie: owner,
      body: { periodStart: day(-3), periodEnd: day(2), payDate: day(4), scheduleType: "weekly" },
    });
    await post("payroll/runs/[id]/calculate", { cookie: owner, params: { id: second.json.data.id } });
    assert.equal(
      (db.tables.payroll_run_items || []).filter((item) => item.run_id === second.json.data.id).length,
      0,
    );
  });

  it("puts new hours in a second run without the hours the first run holds", async () => {
    const cookie = await sessionCookie(acme.sessions.worker);
    const newRun = async () => {
      const run = await post("payroll/runs", {
        cookie: owner,
        body: { periodStart: day(-3), periodEnd: day(2), payDate: day(4), scheduleType: "weekly" },
      });
      const id = run.json.data.id;
      await post("payroll/runs/[id]/calculate", { cookie: owner, params: { id } });
      return id;
    };
    const total = (runId) =>
      db.tables.payroll_run_items
        .filter((item) => item.run_id === runId)
        .reduce((sum, item) => sum + Number(item.hours_regular) + Number(item.hours_overtime), 0);

    await work(cookie, 5);
    const first = await newRun();
    await work(cookie, 2);
    const second = await newRun();
    assert.equal(total(first), 5);
    assert.equal(total(second), 2);
  });

  it("ignores job, notes and extra fields sent by a worker", async () => {
    const cookie = await sessionCookie(acme.sessions.worker);
    await clock(cookie, "clock_in", {
      jobId: acme.jobId, employeeId: "other", hourlyRate: 999, notes: "n",
      metadata: { gps: { lat: 30.2, lng: -97.7 }, secret: "x" },
    });
    const row = db.tables.payroll_time_entries.at(-1);
    assert.equal(row.job_id, null);
    assert.equal(row.employee_id, acme.employeeId);
    assert.equal(row.hourly_rate, 31.5);
    assert.equal(row.metadata.secret, undefined);
    assert.equal(row.metadata.gps.lat, 30.2);
  });

  it("does not pay a shift nobody clocked out of, and blocks a second clock-in for 14 hours", async () => {
    const cookie = await sessionCookie(acme.sessions.worker);
    await clock(cookie, "clock_in");
    const again = await clock(cookie, "clock_in");
    assert.equal(again.status, 409);
    assert.match(again.json.error, /already clocked in/i);

    db.tables.payroll_time_entries[0].clock_in = new Date(Date.now() - 15 * 3_600_000).toISOString();
    assert.equal((await clock(cookie, "clock_in")).status, 200);
    assert.equal(db.tables.payroll_time_entries.filter((entry) => entry.status === "open").length, 2);
    const run = await post("payroll/runs", {
      cookie: owner,
      body: { periodStart: day(-3), periodEnd: day(2), payDate: day(4), scheduleType: "weekly" },
    });
    await post("payroll/runs/[id]/calculate", { cookie: owner, params: { id: run.json.data.id } });
    assert.equal((db.tables.payroll_run_items || []).length, 0);
  });

  it("keeps two companies apart", async () => {
    const birch = await seedCompany(db, { n: 2, name: "Birch" });
    const birchOwner = await sessionCookie(birch.sessions.owner);
    const acmeWorker = await sessionCookie(acme.sessions.worker);
    const birchWorker = await sessionCookie(birch.sessions.worker);
    await work(acmeWorker, 5);
    await work(birchWorker, 2);

    const seen = async (cookie) => (await hours(cookie)).json.data.recentEntries.map((entry) => entry.hours);
    assert.deepEqual(await seen(acmeWorker), [5]);
    assert.deepEqual(await seen(birchWorker), [2]);
    const list = await callRoute("payroll/time-entries", "GET", { cookie: birchOwner });
    assert.deepEqual(list.json.data.items.map((entry) => entry.hours), [2]);

    assert.equal((await issue(birchOwner, acme.employeeId)).status, 404);
    const patch = await callRoute("payroll/employees/[id]", "PATCH", {
      cookie: birchOwner, params: { id: acme.employeeId }, body: { status: "inactive" },
    });
    assert.ok(patch.status >= 400);
    assert.equal(employeeRow(acme.employeeId).status, "active");
    const stolen = await createEmployee(birchOwner, "worker@acme.test");
    assert.ok(stolen.status >= 400);
    assert.equal((await signIn("worker@acme.test", acme.password)).login.status, 200);
  });
});

describe("create login and new password", () => {
  it("creates a login for an older employee without one", async () => {
    db.tables.payroll_employees.push({
      ...employeeRow(acme.employeeId), id: "eeeeeeee-0000-4000-8000-0000000000aa",
      user_id: null, email: "older@acme.test",
    });
    const made = await issue(owner, "eeeeeeee-0000-4000-8000-0000000000aa");
    assert.equal(made.status, 200, made.text);
    assert.equal(made.json.data.action, "created");
    assert.match(made.headers.get("cache-control"), /no-store/);
    const { login } = await signIn("older@acme.test", made.json.workerCredentials.initialPassword);
    assert.equal(login.json.redirectTo, "/portal/payroll");
  });

  it("replaces the password, ends old sessions and stores no plain password", async () => {
    const old = await signIn("worker@acme.test", acme.password);
    assert.equal((await hours(old.cookie)).status, 200);

    const reset = await issue(owner, acme.employeeId);
    assert.equal(reset.status, 200, reset.text);
    assert.equal(reset.json.data.action, "reset");
    const password = reset.json.workerCredentials.initialPassword;

    const ended = await hours(old.cookie);
    assert.equal(ended.status, 401);
    assert.equal((await callRoute("auth/me", "GET", { cookie: old.cookie })).status, 401);
    assert.notEqual((await signIn("worker@acme.test", acme.password)).login.status, 200);
    const fresh = await signIn("worker@acme.test", password);
    assert.equal((await hours(fresh.cookie)).status, 200);
    assert.ok(!JSON.stringify(db.tables).includes(password));
  });

  it("is only for owners and admins", async () => {
    for (const role of ["worker", "viewer"]) {
      const cookie = await sessionCookie(acme.sessions[role]);
      assert.equal((await issue(cookie, acme.employeeId)).status, 403, role);
    }
    assert.equal((await issue("", acme.employeeId)).status, 401);
    const admin = await sessionCookie(acme.sessions.admin);
    assert.equal((await issue(admin, acme.employeeId)).status, 200);
  });

  it("never touches an owner, admin, viewer or affected owner account", async () => {
    const before = new Map([...db.users].map(([id, user]) => [id, structuredClone(user)]));
    db.tables.profiles.find((row) => row.id === acme.tenantId).role = "worker";
    for (const id of [acme.tenantId, acme.adminId, acme.viewerId]) {
      employeeRow(acme.employeeId).user_id = id;
      assert.equal((await issue(owner, acme.employeeId)).status, 409, id);
    }
    for (const email of ["owner@acme.test", "admin@acme.test", "viewer@acme.test"]) {
      const made = await createEmployee(owner, email);
      assert.ok(made.status >= 400, email);
      assert.equal(made.json.workerCredentials, undefined);
    }
    for (const id of [acme.tenantId, acme.adminId, acme.viewerId]) {
      assert.deepEqual(db.users.get(id), before.get(id));
    }
  });

  it("refuses a login whose account role is admin even if its profile says worker", async () => {
    db.users.get(acme.workerId).app_metadata.role = "admin";
    const before = structuredClone(db.users.get(acme.workerId));
    assert.equal((await issue(owner, acme.employeeId)).status, 409);
    assert.deepEqual(db.users.get(acme.workerId), before);
  });

  it("refuses an affected owner of another company", async () => {
    const birch = await seedCompany(db, { n: 2, name: "Birch" });
    db.tables.profiles.find((row) => row.id === birch.tenantId).role = "worker";
    const made = await createEmployee(owner, "owner@birch.test");
    assert.ok(made.status >= 400);
    assert.equal((await signIn("owner@birch.test", birch.password)).login.json.data.role, "owner");
  });

  it("keeps an existing login when saving the employee fails", async () => {
    db.failures.set("payroll_employees", "insert failed");
    const made = await createEmployee(owner, "worker@acme.test");
    assert.ok(made.status >= 400);
    assert.ok(db.users.has(acme.workerId));
  });
});

describe("inactive employees", () => {
  const setStatus = (status) =>
    callRoute("payroll/employees/[id]", "PATCH", {
      cookie: owner, params: { id: acme.employeeId }, body: { status },
    });

  it("changes only the status and stops access until active again", async () => {
    const before = structuredClone(employeeRow(acme.employeeId));
    const { cookie } = await signIn("worker@acme.test", acme.password);

    assert.equal((await setStatus("inactive")).status, 200);
    const { status, updated_at: _updated, ...rest } = employeeRow(acme.employeeId);
    const { status: _status, updated_at: _before, ...restBefore } = before;
    assert.equal(status, "inactive");
    assert.deepEqual(rest, restBefore);

    assert.equal((await hours(cookie)).status, 401);
    assert.notEqual((await signIn("worker@acme.test", acme.password)).login.status, 200);
    assert.equal((await issue(owner, acme.employeeId)).status, 409);

    assert.equal((await setStatus("active")).status, 200);
    assert.equal((await hours(cookie)).status, 401);
    assert.equal((await signIn("worker@acme.test", acme.password)).login.status, 200);
  });

  it("does not lock an admin who is also an employee out of the company", async () => {
    employeeRow(acme.employeeId).user_id = acme.adminId;
    assert.equal((await setStatus("inactive")).status, 200);
    assert.equal(db.users.get(acme.adminId).banned_until, null);
  });

  it("still saves a full edit", async () => {
    const saved = await callRoute("payroll/employees/[id]", "PATCH", {
      cookie: owner, params: { id: acme.employeeId },
      body: { firstName: "Ana", hourlyRate: 40, dateOfBirth: null },
    });
    assert.equal(saved.status, 200);
    const row = employeeRow(acme.employeeId);
    assert.equal(row.first_name, "Ana");
    assert.equal(row.hourly_rate, 40);
    assert.equal(row.date_of_birth, null);
    assert.equal(row.last_name, "Worker");
    assert.equal(row.user_id, acme.workerId);
  });

  it("deleting an employee also stops the login", async () => {
    const { cookie } = await signIn("worker@acme.test", acme.password);
    const gone = await callRoute("payroll/employees/[id]", "DELETE", {
      cookie: owner, params: { id: acme.employeeId },
    });
    assert.equal(gone.status, 200, gone.text);
    assert.equal((await hours(cookie)).status, 401);
  });
});

describe("AI assistant employee tools", () => {
  it("are owner and admin only, and never return a password", async () => {
    const args = { firstName: "Al", lastName: "Bot", email: "al@acme.test" };
    for (const role of ["worker", "viewer", ""]) {
      assert.equal((await aiCreatePayrollEmployee(acme.tenantId, acme.workerId, role, args)).ok, false);
      const off = await aiDeactivatePayrollEmployee(acme.tenantId, role, { employeeId: acme.employeeId });
      assert.equal(off.ok, false);
    }
    assert.equal(db.tables.payroll_employees.length, 1);

    const made = await aiCreatePayrollEmployee(acme.tenantId, acme.tenantId, "owner", args);
    assert.equal(made.ok, true);
    assert.doesNotMatch(JSON.stringify(made), /initialPassword/);

    await aiDeactivatePayrollEmployee(acme.tenantId, "owner", { employeeId: acme.employeeId });
    assert.notEqual((await signIn("worker@acme.test", acme.password)).login.status, 200);
  });
});
