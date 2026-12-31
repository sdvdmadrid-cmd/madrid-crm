/**
 * Employee worker: email/password login → time clock only.
 * Creates accounts, so it only runs against a local database.
 * Run: npx playwright test tests/e2e/worker-time-portal.spec.js
 */
const { test, expect } = require("@playwright/test");
const { devLogin, ensureLegalAccepted } = require("./helpers/auth");
const { assertLocalDatabase } = require("./helpers/local-database");

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { Origin: ORIGIN };

test.describe("Worker time portal", () => {
  test.setTimeout(120_000);

  test.beforeAll(async () => {
    await assertLocalDatabase(ORIGIN);
  });

  test("worker login sees clock-only portal and can punch", async ({ page, browser }) => {
    await devLogin(page, { profile: "admin", redirect: "/payroll/employees" });

    const stamp = Date.now();
    const email = `field.worker+${stamp}@example.com`;
    const createRes = await page.request.post(`${ORIGIN}/api/payroll/employees`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        firstName: "Field",
        lastName: `Worker ${stamp}`,
        email,
        phone: "+15550009999",
        addressStreet: "1 Job Site Rd",
        addressCity: "Austin",
        addressState: "TX",
        addressZip: "78701",
        workState: "TX",
        taxForm: "w2",
        payType: "hourly",
        hourlyRate: 24,
        filingStatus: "single",
        status: "active",
      },
    });
    expect(createRes.ok(), await createRes.text()).toBeTruthy();
    const created = await createRes.json();
    const creds = created.workerCredentials;
    expect(creds?.email).toBeTruthy();
    expect(creds?.initialPassword).toBeTruthy();

    const workerContext = await browser.newContext({
      geolocation: { latitude: 30.2672, longitude: -97.7431 },
      permissions: ["geolocation"],
    });
    const workerPage = await workerContext.newPage();
    const loginRes = await workerContext.request.post(`${ORIGIN}/api/auth/login`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: { email: creds.email, password: creds.initialPassword },
    });
    expect(loginRes.ok(), await loginRes.text()).toBeTruthy();
    await ensureLegalAccepted(workerContext.request);
    await workerPage.goto("/portal/payroll", { waitUntil: "domcontentloaded" });

    await expect(workerPage).toHaveURL(/\/portal\/payroll/, { timeout: 45_000 });
    await expect(workerPage.getByTestId("employee-payroll-portal")).toBeVisible({
      timeout: 30_000,
    });
    await expect(workerPage.getByTestId("portal-time-punch")).toBeVisible();
    await expect(workerPage.getByTestId("portal-worker-hours")).toBeVisible();
    await expect(workerPage.getByRole("link", { name: /dashboard/i })).toHaveCount(0);

    await workerPage.getByTestId("portal-worker-clock-in").click();
    await expect(workerPage.getByTestId("portal-worker-clock-out")).toBeEnabled({
      timeout: 20_000,
    });
    await workerPage.getByTestId("portal-worker-clock-out").click();
    await expect(workerPage.getByTestId("portal-worker-clock-in")).toBeEnabled({
      timeout: 20_000,
    });

    await workerContext.close();
  });
});