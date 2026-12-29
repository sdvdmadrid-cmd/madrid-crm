/**
 * Workspace agent + clients integration smoke.
 */
const { test, expect } = require("@playwright/test");
const { devLogin } = require("../helpers/auth");

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { Origin: ORIGIN };

test.describe("Workspace agent clients integration", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, { profile: "admin", redirect: "/clients" });
    await expect(page.getByRole("heading", { name: /^Clients$/i })).toBeVisible({
      timeout: 15_000,
    });
  });

  test("agent mode search clients does not throw clientSummaries error", async ({
    page,
  }) => {
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.getByRole("button", { name: /AI Assistant|Asistente/i }).click();
    await page.locator("textarea").last().fill("Search clients named test");
    await page.getByRole("button", { name: /Send|Enviar|Wyślij/i }).click();

    await expect(page.getByText(/clientSummaries is not iterable/i)).toHaveCount(0, {
      timeout: 30_000,
    });

    const clientSummaryError = errors.find((m) =>
      /clientSummaries is not iterable/i.test(m),
    );
    expect(clientSummaryError).toBeUndefined();
  });

  test("bubble opens with confirm gate; API without OpenAI is controlled", async ({
    page,
  }) => {
    await page.getByRole("button", { name: /AI Assistant|Asistente/i }).click();
    await expect(page.getByText(/Agent mode|Modo agente/i).first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.locator('input[type="checkbox"]').first()).toBeVisible();

    const res = await page.request.post(`${ORIGIN}/api/workspace-agent`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        message: "Ping",
        pathname: "/clients",
        agentMode: false,
        history: [],
      },
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok()) {
      expect(body.success).toBeTruthy();
    } else {
      expect(res.status()).toBeGreaterThanOrEqual(400);
      expect(
        String(body.error || body.message || body.code || body.userMessage || ""),
      ).toBeTruthy();
    }
  });
});
