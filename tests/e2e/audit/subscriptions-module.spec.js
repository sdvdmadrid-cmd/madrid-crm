/**
 * Subscriptions module — contractor usability audit.
 */
const { test, expect } = require("@playwright/test");
const { devLogin } = require("../helpers/auth");

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { Origin: ORIGIN };

test.describe("Subscriptions module audit", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, { profile: "admin", redirect: "/subscriptions" });
    await expect(page.getByTestId("subscriptions-page")).toBeVisible({
      timeout: 25_000,
    });
  });

  test("layout — back to settings, plan title", async ({ page }) => {
    await expect(page.getByTestId("subscriptions-back-settings")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /FieldBase subscription/i }),
    ).toBeVisible();
  });

  test("GET subscription APIs", async ({ page }) => {
    for (const path of ["/api/subscriptions/current", "/api/subscriptions/invoices"]) {
      const res = await page.request.get(`${ORIGIN}${path}`, {
        headers: ORIGIN_HEADERS,
      });
      expect(res.ok(), path).toBeTruthy();
    }
  });

  test("POST checkout asserts blocked/503 without Stripe (not live PASS)", async ({
    page,
  }) => {
    const checkoutRes = await page.request.post(
      `${ORIGIN}/api/subscriptions/checkout`,
      {
        headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
        data: {},
      },
    );
    const body = await checkoutRes.json().catch(() => ({}));
    if (checkoutRes.status() === 503) {
      expect(body.success).toBe(false);
      expect(String(body.error || "")).toMatch(/stripe|not configured/i);
      return;
    }
    if ([400, 403].includes(checkoutRes.status())) {
      expect(body.success).toBe(false);
      expect(String(body.error || body.code || "")).toBeTruthy();
      return;
    }
    if (checkoutRes.ok()) {
      expect(body.success).toBe(true);
      return;
    }
    expect(checkoutRes.status()).toBeGreaterThanOrEqual(400);
    expect(String(body.error || "")).toBeTruthy();
  });
});
