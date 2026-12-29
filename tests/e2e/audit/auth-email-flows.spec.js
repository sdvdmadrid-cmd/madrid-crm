/**
 * Auth email flows — register validation, forgot-password mock, verify-email messaging.
 * Isolated env sets EMAIL_DISABLED=1 — never send real email.
 * Run: npx playwright test tests/e2e/audit/auth-email-flows.spec.js
 */
const { test, expect } = require("@playwright/test");

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { Origin: ORIGIN };

test.describe("Auth email flows audit", () => {
  test.describe.configure({ timeout: 45_000 });

  test("register validation errors (API + UI)", async ({ page }) => {
    const badRes = await page.request.post(`${ORIGIN}/api/auth/register`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        name: "",
        email: "not-an-email",
        password: "short",
        companyName: "Audit Co",
      },
    });
    expect(badRes.status()).toBe(400);
    const badBody = await badRes.json();
    expect(badBody.success).toBe(false);
    expect(String(badBody.error || "")).toMatch(/email|name|password/i);

    const weakPass = await page.request.post(`${ORIGIN}/api/auth/register`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        name: "Audit User",
        email: `weak.pass+${Date.now()}@example.com`,
        password: "password",
        companyName: "Audit Co",
      },
    });
    expect(weakPass.status()).toBe(400);
    const weakBody = await weakPass.json();
    expect(weakBody.success).toBe(false);
    expect(String(weakBody.error || "")).toMatch(/uppercase|password|number|special/i);

    await page.goto("/login?mode=register", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("button", { name: /Create account|Register|Sign up/i }).first()).toBeVisible({
      timeout: 15_000,
    });

    // UI client-side validation: too-short password should surface an error without crashing.
    const nameInput = page.getByPlaceholder(/name/i).first();
    if (await nameInput.isVisible().catch(() => false)) {
      await nameInput.fill("Audit User");
    }
    const emailInput = page.locator('input[type="email"]').first();
    if (await emailInput.isVisible().catch(() => false)) {
      await emailInput.fill(`ui.audit+${Date.now()}@example.com`);
    }
    const passwordInput = page.locator('input[type="password"]').first();
    if (await passwordInput.isVisible().catch(() => false)) {
      await passwordInput.fill("short");
      await page.getByRole("button", { name: /Create account|Register|Sign up/i }).first().click();
      await expect(page.getByText(/password|character|uppercase|required/i).first()).toBeVisible({
        timeout: 10_000,
      });
    }
  });

  test("forgot-password returns success/mock without crashing (EMAIL_DISABLED)", async ({
    page,
  }) => {
    // Isolated webServer sets EMAIL_DISABLED=1 + EMAIL_PROVIDER=mock.
    // Assert graceful success envelope — do not require live Resend/Supabase mail.
    const res = await page.request.post(`${ORIGIN}/api/auth/forgot-password`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: { email: `forgot.audit+${Date.now()}@example.com` },
    });

    expect([200, 429]).toContain(res.status());
    const body = await res.json();
    if (res.status() === 200) {
      expect(body.success).toBe(true);
      expect(String(body.message || "")).toMatch(/password|reset|account/i);
    } else {
      // Rate-limit is still a controlled, non-crashing response.
      expect(body.success).toBe(false);
      expect(String(body.code || body.error || "")).toMatch(/rate|limit|attempt/i);
    }

    await page.goto("/login?mode=forgot", { waitUntil: "domcontentloaded" });
    // Page should load login/forgot UI without error boundary crash.
    await expect(page.locator("body")).toBeVisible();
    await expect(page.getByText(/Application failed to load/i)).toHaveCount(0);
  });

  test("verify-email page loads with invalid token messaging", async ({ page }) => {
    await page.goto("/verify-email?auth_error=invalid_token", {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByText(/That verification link is invalid/i).first(),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page).not.toHaveURL(/\/login/);

    await page.goto("/verify-email?auth_error=missing_token", {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByText(/No verification token found/i).first(),
    ).toBeVisible({ timeout: 15_000 });
  });
});

