/**
 * Settings hub — contractor usability audit.
 */
const { test, expect } = require("@playwright/test");
const { devLogin } = require("../helpers/auth");

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { Origin: ORIGIN };

test.describe("Settings module audit", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, { profile: "admin", redirect: "/settings" });
    await expect(page.getByTestId("settings-hub")).toBeVisible({ timeout: 20_000 });
  });

  test("hub cards — payments, subscription, catalog, website", async ({ page }) => {
    await expect(page.getByTestId("settings-hub-payments")).toBeVisible();
    await expect(page.getByTestId("settings-hub-subscription")).toBeVisible();
    await expect(page.getByTestId("settings-hub-catalog")).toBeVisible();
    await expect(page.getByTestId("settings-hub-website")).toBeVisible();
  });

  test("payments settings page loads", async ({ page }) => {
    await page.getByTestId("settings-hub-payments").click();
    await expect(page).toHaveURL(/\/settings\/payments/);
    await expect(page.getByRole("link", { name: /All settings/i })).toBeVisible();
  });

  test("company profile GET/PATCH reversible phone field", async ({ page }) => {
    await page.goto("/settings/company", { waitUntil: "domcontentloaded" });

    const getRes = await page.request.get(`${ORIGIN}/api/company-profile`, {
      headers: ORIGIN_HEADERS,
    });
    expect(getRes.ok()).toBeTruthy();
    const before = (await getRes.json())?.data || {};
    const original = String(before.phone || "");
    const next = `512-555-${String(Date.now()).slice(-4)}`;

    const patchRes = await page.request.patch(`${ORIGIN}/api/company-profile`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: { phone: next },
    });
    expect(patchRes.ok()).toBeTruthy();
    expect(String((await patchRes.json())?.data?.phone || "")).toBe(next);

    const restoreRes = await page.request.patch(`${ORIGIN}/api/company-profile`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: { phone: original },
    });
    expect(restoreRes.ok()).toBeTruthy();
    expect(String((await restoreRes.json())?.data?.phone || "")).toBe(original);
  });
});
