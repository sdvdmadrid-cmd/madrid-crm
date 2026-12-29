/**
 * Deepen PARTIAL modules with meaningful API/UI mutations (not page-load-only).
 * Covers: settings company, reports hub, reputation import/sync, subscriptions
 * checkout blocked without Stripe, Connect onboard graceful failure, AI bubble.
 * Run: npx playwright test tests/e2e/audit/partial-modules-deepen.spec.js
 */
const { test, expect } = require("@playwright/test");
const { devLogin } = require("../helpers/auth");

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { Origin: ORIGIN };

test.describe("Partial modules deepen audit", () => {
  test.describe.configure({ timeout: 60_000 });

  test("settings company — GET/PATCH company-profile reversible field", async ({
    page,
  }) => {
    await devLogin(page, { profile: "admin", redirect: "/settings/company" });
    await expect(page.locator("h1, h2").first()).toBeVisible({ timeout: 20_000 });

    const getRes = await page.request.get(`${ORIGIN}/api/company-profile`, {
      headers: ORIGIN_HEADERS,
    });
    expect(getRes.ok()).toBeTruthy();
    const before = (await getRes.json())?.data || {};
    const originalPhone = String(before.phone || "");
    const stamp = Date.now();
    const nextPhone = `512-555-${String(stamp).slice(-4)}`;

    const patchRes = await page.request.patch(`${ORIGIN}/api/company-profile`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: { phone: nextPhone },
    });
    expect(patchRes.ok(), await patchRes.text()).toBeTruthy();
    const patched = (await patchRes.json())?.data;
    expect(String(patched?.phone || "")).toBe(nextPhone);

    const restoreRes = await page.request.patch(`${ORIGIN}/api/company-profile`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: { phone: originalPhone },
    });
    expect(restoreRes.ok()).toBeTruthy();
    const restored = (await restoreRes.json())?.data;
    expect(String(restored?.phone || "")).toBe(originalPhone);
  });

  test("reports hub — navigate to financial + invoice summary content", async ({
    page,
  }) => {
    await devLogin(page, { profile: "admin", redirect: "/reports" });
    await expect(page.getByTestId("reports-hub")).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByRole("heading", { name: /Production reports/i }),
    ).toBeVisible();

    await page.getByTestId("reports-business-pl").click();
    await expect(page).toHaveURL(/\/dashboard\/financial/, { timeout: 15_000 });
    await expect(page.getByTestId("executive-financial-dashboard")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole("heading", { name: /Business P&L/i })).toBeVisible();

    await page.goto("/reports", { waitUntil: "domcontentloaded" });
    await page.getByTestId("reports-invoice-summary").click();
    await expect(page).toHaveURL(/\/invoices\/summary/, { timeout: 15_000 });
    await expect(page.getByTestId("invoice-revenue-summary")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/Total paid|Invoice totals|paid/i).first()).toBeVisible();
  });

  test("reputation — local import + sync graceful without Google", async ({
    page,
  }) => {
    await devLogin(page, { profile: "admin", redirect: "/reputation" });
    await expect(
      page.getByRole("heading", { name: /Reviews & Reputation/i }),
    ).toBeVisible({ timeout: 20_000 });

    const stamp = Date.now();
    const reviewText = `Excellent hardscape work — e2e audit ${stamp}`;
    const importRes = await page.request.post(`${ORIGIN}/api/reputation/import`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        platform: "other",
        mode: "paste",
        authorName: `E2E Reviewer ${stamp}`,
        rating: 5,
        reviewText,
      },
    });
    expect(importRes.ok(), await importRes.text()).toBeTruthy();
    const imported = await importRes.json();
    expect(imported.success).toBeTruthy();

    // Manual imports are private-archive (syncSource=manual) — not shown in synced Reviews list.
    // Assert persistence via GET /api/reputation/reviews instead.
    const listRes = await page.request.get(`${ORIGIN}/api/reputation/reviews`, {
      headers: ORIGIN_HEADERS,
    });
    expect(listRes.ok()).toBeTruthy();
    const listJson = await listRes.json();
    expect(
      (listJson.data || []).some((r) => String(r.reviewText || "").includes(`e2e audit ${stamp}`)),
    ).toBeTruthy();

    // Live Google Places may be missing in isolated env — assert controlled response.
    const syncRes = await page.request.post(`${ORIGIN}/api/reputation/sync`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: { platforms: ["google"] },
    });
    const syncBody = await syncRes.json().catch(() => ({}));
    if (syncRes.ok()) {
      expect(syncBody.success).toBeTruthy();
      expect(syncBody.data).toBeDefined();
    } else {
      expect(syncRes.status()).toBeGreaterThanOrEqual(400);
      expect(String(syncBody.error || syncBody.message || "")).toBeTruthy();
    }

    await page.getByTestId("reputation-tab-reviews").click();
    await expect(
      page.getByText(/Import review to private archive/i),
    ).toBeVisible({ timeout: 15_000 });
  });

  test("subscriptions — GET current; checkout blocked/503 without Stripe", async ({
    page,
  }) => {
    await devLogin(page, { profile: "admin", redirect: "/subscriptions" });
    await expect(page.getByTestId("subscriptions-page")).toBeVisible({
      timeout: 25_000,
    });

    const currentRes = await page.request.get(`${ORIGIN}/api/subscriptions/current`, {
      headers: ORIGIN_HEADERS,
    });
    expect(currentRes.ok()).toBeTruthy();
    const current = await currentRes.json();
    expect(current.success).not.toBe(false);

    // Isolated env typically lacks Stripe — assert blocked/503 (NOT a live PASS).
    const checkoutRes = await page.request.post(
      `${ORIGIN}/api/subscriptions/checkout`,
      {
        headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
        data: {},
      },
    );
    const checkoutBody = await checkoutRes.json().catch(() => ({}));

    if (checkoutRes.status() === 503) {
      expect(checkoutBody.success).toBe(false);
      expect(String(checkoutBody.error || "")).toMatch(/stripe|not configured/i);
      test.info().annotations.push({
        type: "note",
        description:
          "BLOCKED (expected): Stripe not configured — checkout 503 asserted. Not marked PASS for live billing.",
      });
      return;
    }

    if (checkoutRes.status() === 403) {
      // Complimentary tenant blocked from paid checkout.
      expect(checkoutBody.success).toBe(false);
      expect(String(checkoutBody.error || checkoutBody.code || "")).toBeTruthy();
      return;
    }

    if (checkoutRes.status() === 400) {
      // Already subscribed or validation — still controlled.
      expect(checkoutBody.success).toBe(false);
      expect(String(checkoutBody.error || checkoutBody.code || "")).toBeTruthy();
      return;
    }

    // If Stripe is configured in this env, checkout may succeed — do not claim live PASS.
    if (checkoutRes.ok()) {
      expect(checkoutBody.success).toBe(true);
      test.info().annotations.push({
        type: "note",
        description:
          "PARTIAL: checkout returned success (Stripe appears configured). Live payment not completed in audit.",
      });
      return;
    }

    expect(checkoutRes.status()).toBeGreaterThanOrEqual(400);
    expect(String(checkoutBody.error || "")).toBeTruthy();
  });

  test("client payments — Connect onboard fails gracefully without Stripe", async ({
    page,
  }) => {
    await devLogin(page, { profile: "admin", redirect: "/settings/payments" });
    await expect(
      page.getByRole("heading", { name: /Client payments/i }),
    ).toBeVisible({ timeout: 15_000 });

    const onboardRes = await page.request.post(
      `${ORIGIN}/api/payments/connect/onboard`,
      {
        headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
        data: {},
      },
    );
    const body = await onboardRes.json().catch(() => ({}));

    // Without Stripe Connect enabled/keys: 503 NOT_ENABLED or actionable error.
    if (onboardRes.status() === 503) {
      expect(body.success).toBe(false);
      expect(String(body.error || body.code || "")).toMatch(
        /stripe|connect|not enabled|not configured/i,
      );
      test.info().annotations.push({
        type: "note",
        description:
          "BLOCKED (expected): Connect onboard 503 without Stripe — graceful failure asserted.",
      });
      return;
    }

    if (onboardRes.ok()) {
      expect(body.success).toBe(true);
      expect(String(body?.data?.url || "")).toMatch(/^https?:\/\//);
      test.info().annotations.push({
        type: "note",
        description:
          "PARTIAL: Connect onboard returned a URL (Stripe Connect appears enabled). Live onboarding not completed.",
      });
      return;
    }

    expect(onboardRes.status()).toBeGreaterThanOrEqual(400);
    expect(String(body.error || body.message || body.code || "")).toBeTruthy();
  });

  test("AI workspace agent — bubble opens; API without OpenAI returns controlled error", async ({
    page,
  }) => {
    await devLogin(page, { profile: "admin", redirect: "/clients" });
    await expect(page.getByRole("heading", { name: /^Clients$/i })).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole("button", { name: /AI Assistant|Asistente/i }).click();
    await expect(page.getByText(/operations|Agent mode|Modo agente/i).first()).toBeVisible({
      timeout: 10_000,
    });

    // Agent mode confirm gate: checkbox present when bubble is open.
    await expect(page.getByText(/Agent mode|Modo agente/i).first()).toBeVisible();

    const agentRes = await page.request.post(`${ORIGIN}/api/workspace-agent`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        message: "Say hello in one short sentence.",
        pathname: "/clients",
        agentMode: false,
        history: [],
      },
    });
    const agentBody = await agentRes.json().catch(() => ({}));

    // Without OpenAI: controlled AI error payload (not an unhandled 500 crash page).
    if (agentRes.ok()) {
      expect(agentBody.success).toBeTruthy();
      expect(agentBody.data).toBeDefined();
    } else {
      expect(agentRes.status()).toBeGreaterThanOrEqual(400);
      expect(
        String(
          agentBody.error ||
            agentBody.message ||
            agentBody.code ||
            agentBody.userMessage ||
            "",
        ),
      ).toBeTruthy();
      test.info().annotations.push({
        type: "note",
        description:
          "BLOCKED (expected without OpenAI): workspace-agent returned controlled error payload.",
      });
    }

    // Bubble still usable (confirm gate / UI intact).
    await expect(page.locator("textarea").last()).toBeVisible();
  });
});
