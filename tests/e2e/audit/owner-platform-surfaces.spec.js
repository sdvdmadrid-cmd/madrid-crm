/**
 * Owner platform surfaces — super_admin command-center audit.
 * Covers /owner/* shells + APIs; asserts tenant/contractor denial.
 * Run: npx playwright test tests/e2e/audit/owner-platform-surfaces.spec.js
 */
const { test, expect } = require("@playwright/test");
const { devLogin } = require("../helpers/auth");

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { Origin: ORIGIN };

async function loginOwnerAndGoto(page, path) {
  await devLogin(page, { profile: "super_admin", redirect: "/owner/overview" });
  try {
    await page.goto(path, { waitUntil: "domcontentloaded" });
  } catch (err) {
    const message = String(err?.message || err);
    if (!/ERR_ABORTED|interrupted|Navigation/i.test(message)) {
      throw err;
    }
  }
  // Soft-nav settle: layout redirects can leave an intermediate URL briefly.
  if (!page.url().includes(path)) {
    await page.goto(path, { waitUntil: "domcontentloaded" }).catch(() => {});
  }
}

test.describe("Owner platform surfaces audit", () => {
  test.describe.configure({ timeout: 60_000 });

  test("/owner/ai-ops — shell + monitoring API (OpenAI may be missing)", async ({
    page,
  }) => {
    await loginOwnerAndGoto(page, "/owner/ai-ops");
    await expect(page).toHaveURL(/\/owner\/ai-ops/, { timeout: 20_000 });
    await expect(
      page.getByRole("heading", { name: /Owner AI Assistant/i }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByRole("heading", { name: /AI Monitoring/i }).first(),
    ).toBeVisible({ timeout: 20_000 });

    const monRes = await page.request.get(`${ORIGIN}/api/admin/ai/monitoring`, {
      headers: ORIGIN_HEADERS,
    });
    // Monitoring should answer without crashing the page even when OpenAI is unset.
    expect([200, 503, 500]).toContain(monRes.status());
    const monBody = await monRes.json().catch(() => ({}));
    expect(monBody).toBeTruthy();
    if (monRes.ok()) {
      expect(monBody.success).not.toBe(false);
      expect(monBody.data).toBeDefined();
    } else {
      expect(String(monBody.error || monBody.message || "")).toBeTruthy();
    }

    // Live OpenAI: POST may fail gracefully (controlled JSON, not a thrown crash).
    // Note: this endpoint can be slow (lists auth users); do not assert page URL after.
    const askRes = await page.request.post(`${ORIGIN}/api/admin/ai`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: { question: "How many tenants are active?" },
      timeout: 45_000,
    });
    expect(askRes.status()).toBeLessThan(600);
    const askBody = await askRes.json().catch(() => ({}));
    if (!askRes.ok()) {
      expect(String(askBody.error || askBody.message || "")).toBeTruthy();
    }
  });

  test("/owner/security — page + GET security-watch", async ({ page }) => {
    await loginOwnerAndGoto(page, "/owner/security");
    await expect(
      page.getByRole("heading", { name: /Security Watch/i }),
    ).toBeVisible({ timeout: 20_000 });

    const res = await page.request.get(`${ORIGIN}/api/admin/security-watch`, {
      headers: ORIGIN_HEADERS,
    });
    expect(res.ok()).toBeTruthy();
    const json = await res.json();
    expect(json.success).toBeTruthy();
    expect(json.data).toBeDefined();
  });

  test("/owner/support — list feedback + PATCH status", async ({ page }) => {
    // Seed as tenant admin first, then act as owner (avoids mid-test profile swap races).
    await devLogin(page, { profile: "admin", redirect: "/dashboard" });
    const stamp = Date.now();
    const createRes = await page.request.post(`${ORIGIN}/api/feedback`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        type: "suggestion",
        message: `E2E owner support audit ${stamp}`,
        currentPage: "/owner/support",
      },
    });
    expect(createRes.ok() || createRes.status() === 201).toBeTruthy();
    const created = (await createRes.json())?.data;
    expect(created?.id).toBeTruthy();

    await loginOwnerAndGoto(page, "/owner/support");
    await expect(
      page.getByRole("heading", { name: /Private Feedback Inbox/i }),
    ).toBeVisible({ timeout: 20_000 });

    const listRes = await page.request.get(
      `${ORIGIN}/api/platform/feedback?status=all&type=all&dir=desc`,
      { headers: ORIGIN_HEADERS },
    );
    expect(listRes.ok()).toBeTruthy();
    const listJson = await listRes.json();
    expect(listJson.success).toBeTruthy();
    expect(Array.isArray(listJson.data)).toBeTruthy();
    expect(listJson.data.some((row) => row.id === created.id)).toBeTruthy();

    const patchRes = await page.request.patch(
      `${ORIGIN}/api/platform/feedback/${created.id}`,
      {
        headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
        data: { status: "reviewed" },
      },
    );
    expect(patchRes.ok(), await patchRes.text()).toBeTruthy();
    const patched = (await patchRes.json())?.data;
    expect(String(patched?.status || "")).toMatch(/reviewed/i);

    await page.request.patch(`${ORIGIN}/api/platform/feedback/${created.id}`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: { status: "resolved" },
    });
  });

  test("/owner/feature-flags — GET + toggle disposable flag + restore", async ({
    page,
  }) => {
    await loginOwnerAndGoto(page, "/owner/feature-flags");
    await expect(
      page.getByRole("heading", { name: /Feature Flags/i }).first(),
    ).toBeVisible({ timeout: 20_000 });

    const getRes = await page.request.get(`${ORIGIN}/api/admin/feature-flags`, {
      headers: ORIGIN_HEADERS,
    });
    expect(getRes.ok()).toBeTruthy();
    const before = await getRes.json();
    expect(before.success).toBeTruthy();
    expect(Array.isArray(before.data)).toBeTruthy();

    // listPlatformFeatureFlags only returns known DEFAULT keys — toggle an existing one.
    const key = "platform_system_health";
    const current = before.data.find((f) => f.key === key);
    expect(current).toBeTruthy();
    const originalEnabled = current.enabled === true;
    const flipped = !originalEnabled;

    const toggleRes = await page.request.post(`${ORIGIN}/api/admin/feature-flags`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        key,
        enabled: flipped,
        description: current.description || "System health monitoring module.",
      },
    });
    expect(toggleRes.ok()).toBeTruthy();
    const toggled = await toggleRes.json();
    expect(
      toggled.data.some((f) => f.key === key && f.enabled === flipped),
    ).toBeTruthy();

    const restoreRes = await page.request.post(`${ORIGIN}/api/admin/feature-flags`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        key,
        enabled: originalEnabled,
        description: current.description || "System health monitoring module.",
      },
    });
    expect(restoreRes.ok()).toBeTruthy();
    const restored = await restoreRes.json();
    expect(
      restored.data.some((f) => f.key === key && f.enabled === originalEnabled),
    ).toBeTruthy();
  });

  test("/owner/monitoring — page + login-activity/usage/system-status", async ({
    page,
  }) => {
    await loginOwnerAndGoto(page, "/owner/monitoring");
    await expect(
      page.getByRole("heading", { name: /Platform monitoring/i }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByRole("heading", { name: /Platform usage/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Platform infrastructure/i }),
    ).toBeVisible();

    for (const path of [
      "/api/owner/login-activity",
      "/api/owner/usage",
      "/api/owner/system-status",
    ]) {
      const res = await page.request.get(`${ORIGIN}${path}`, {
        headers: ORIGIN_HEADERS,
      });
      expect(res.ok(), path).toBeTruthy();
      const json = await res.json();
      expect(json.success).toBeTruthy();
      expect(json.data).toBeDefined();
    }
  });

  test("/owner/emails — page + GET email-logs", async ({ page }) => {
    await loginOwnerAndGoto(page, "/owner/emails");
    await expect(
      page.getByRole("heading", { name: /Verification Email Delivery/i }),
    ).toBeVisible({ timeout: 20_000 });

    const res = await page.request.get(`${ORIGIN}/api/admin/email-logs?limit=25`, {
      headers: ORIGIN_HEADERS,
    });
    expect(res.ok()).toBeTruthy();
    const json = await res.json();
    expect(json.success).toBeTruthy();
    expect(json.data).toBeDefined();
  });

  test("/owner/settings — page + GET system-settings + safe POST", async ({
    page,
  }) => {
    await loginOwnerAndGoto(page, "/owner/settings");
    await expect(
      page.getByRole("heading", { name: /Platform Settings/i }),
    ).toBeVisible({ timeout: 20_000 });

    const getRes = await page.request.get(`${ORIGIN}/api/admin/system-settings`, {
      headers: ORIGIN_HEADERS,
    });
    expect(getRes.ok()).toBeTruthy();
    const before = await getRes.json();
    expect(before.success).toBeTruthy();
    expect(before.data?.emailProvider).toBeTruthy();

    // POST is a no-op refresh of env-derived settings (reversible / safe).
    const postRes = await page.request.post(`${ORIGIN}/api/admin/system-settings`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: { key: "noop", value: "audit" },
    });
    expect(postRes.ok()).toBeTruthy();
    const after = await postRes.json();
    expect(after.success).toBeTruthy();
    expect(after.data?.emailProvider).toBe(before.data.emailProvider);
  });

  test("/owner/tenants — page loads; tenant admin denied /owner/*", async ({
    page,
    browser,
  }) => {
    await loginOwnerAndGoto(page, "/owner/tenants");
    await expect(
      page.getByRole("heading", { name: /Tenant command center/i }),
    ).toBeVisible({ timeout: 20_000 });

    // Fresh context avoids leftover super_admin cookies from the prior step.
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    try {
      await devLogin(adminPage, { profile: "admin", redirect: "/dashboard" });
      await adminPage
        .goto("/owner/tenants", { waitUntil: "domcontentloaded" })
        .catch(() => {});
      await expect(adminPage).toHaveURL(/\/dashboard/, { timeout: 20_000 });
      await expect(adminPage).not.toHaveURL(/\/owner\//);
    } finally {
      await adminCtx.close();
    }
  });

  test("contractor/admin denied from /owner/ai-ops", async ({ browser }) => {
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    try {
      await devLogin(adminPage, { profile: "admin", redirect: "/dashboard" });
      await adminPage
        .goto("/owner/ai-ops", { waitUntil: "domcontentloaded" })
        .catch(() => {});
      await expect(adminPage).toHaveURL(/\/dashboard/, { timeout: 20_000 });
      await expect(
        adminPage.getByRole("heading", { name: /Owner AI Assistant/i }),
      ).toHaveCount(0);
    } finally {
      await adminCtx.close();
    }

    const contractorCtx = await browser.newContext();
    const contractorPage = await contractorCtx.newPage();
    try {
      await devLogin(contractorPage, {
        profile: "contractor",
        redirect: "/dashboard",
      });
      await contractorPage
        .goto("/owner/ai-ops", { waitUntil: "domcontentloaded" })
        .catch(() => {});
      await expect(contractorPage).not.toHaveURL(/\/owner\/ai-ops/, {
        timeout: 20_000,
      });
    } finally {
      await contractorCtx.close();
    }
  });
});
