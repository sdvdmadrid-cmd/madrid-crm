/**
 * Equipment module — create + list + assign via API, verify UI.
 * Run: npx playwright test tests/e2e/audit/equipment-module.spec.js
 */
const { test, expect } = require("@playwright/test");
const { devLogin } = require("../helpers/auth");

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { Origin: ORIGIN };

test.describe("Equipment module audit", () => {
  test.describe.configure({ timeout: 60_000 });

  test.beforeEach(async ({ page }) => {
    await devLogin(page, { profile: "admin", redirect: "/equipment" });
    await expect(page.getByTestId("equipment-page")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole("heading", { name: /^Equipment$/i })).toBeVisible();
  });

  test("create + list + assign via API; UI shows new item", async ({ page }) => {
    const stamp = Date.now();
    const name = `E2E Excavator ${stamp}`;

    const createRes = await page.request.post(`${ORIGIN}/api/equipment`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        name,
        equipmentType: "excavator",
        hourlyRate: 85,
        purchaseCost: 42000,
        status: "active",
      },
    });
    expect(createRes.ok(), await createRes.text()).toBeTruthy();
    const created = (await createRes.json())?.data;
    const equipmentId = created?.id || created?._id;
    expect(equipmentId).toBeTruthy();

    const listRes = await page.request.get(`${ORIGIN}/api/equipment`, {
      headers: ORIGIN_HEADERS,
    });
    expect(listRes.ok()).toBeTruthy();
    const listJson = await listRes.json();
    expect(listJson.success).toBeTruthy();
    expect(
      (listJson.data || []).some(
        (row) => String(row.id || row._id) === String(equipmentId),
      ),
    ).toBeTruthy();

    // Create a job to assign against.
    const jobRes = await page.request.post(`${ORIGIN}/api/jobs`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        title: `Equipment Job ${stamp}`,
        clientName: `Equip Client ${stamp}`,
        price: "1500",
        status: "Pending",
      },
    });
    expect(jobRes.ok(), await jobRes.text()).toBeTruthy();
    const job = (await jobRes.json())?.data;
    const jobId = job?.id || job?._id;
    expect(jobId).toBeTruthy();

    const assignRes = await page.request.post(`${ORIGIN}/api/equipment`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        action: "assign",
        equipmentId,
        jobId,
        hours: 4,
        hourlyRate: 85,
        notes: `E2E assign ${stamp}`,
      },
    });
    expect(assignRes.ok(), await assignRes.text()).toBeTruthy();
    const assignment = (await assignRes.json())?.data;
    expect(assignment).toBeTruthy();

    await page.goto("/equipment", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("equipment-page")).toBeVisible({
      timeout: 15_000,
    });
    // Name appears in assign <select> and inventory table — assert the table cell.
    await expect(
      page.locator("table").getByText(name, { exact: true }),
    ).toBeVisible({ timeout: 15_000 });
  });
});

