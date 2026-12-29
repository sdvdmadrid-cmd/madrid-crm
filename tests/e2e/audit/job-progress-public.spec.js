/**
 * Public job progress /progress/[token] audit.
 * Mints a progress link via /api/jobs/[id]/progress-link then opens anonymously.
 * Middleware + AuthShell must allow /progress/* without login redirect.
 * Run: npx playwright test tests/e2e/audit/job-progress-public.spec.js
 */
const { test, expect } = require("@playwright/test");
const { devLogin } = require("../helpers/auth");

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { Origin: ORIGIN };

test.describe("Public job progress audit", () => {
  test.describe.configure({ timeout: 60_000 });

  test("mint progress link, open public page anonymously", async ({
    page,
    browser,
  }) => {
    await devLogin(page, { profile: "admin", redirect: "/jobs" });

    const stamp = Date.now();
    const title = `Progress Audit Job ${stamp}`;
    const jobRes = await page.request.post(`${ORIGIN}/api/jobs`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        title,
        clientName: `Progress Client ${stamp}`,
        price: "900",
        status: "In progress",
        description: "E2E public progress timeline",
      },
    });
    expect(jobRes.ok(), await jobRes.text()).toBeTruthy();
    const job = (await jobRes.json())?.data;
    const jobId = job?.id || job?._id;
    expect(jobId).toBeTruthy();

    // notify:false — avoid email/SMS side effects in isolated env.
    const linkRes = await page.request.post(
      `${ORIGIN}/api/jobs/${jobId}/progress-link`,
      {
        headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
        data: { notify: false, email: false, sms: false },
      },
    );
    expect(linkRes.ok(), await linkRes.text()).toBeTruthy();
    const linkPayload = await linkRes.json();
    expect(linkPayload.success).toBeTruthy();
    const progressUrl = String(linkPayload.data?.url || "");
    expect(progressUrl).toMatch(/\/progress\//);

    const path = progressUrl.replace(ORIGIN, "");
    const anon = await browser.newContext();
    const anonPage = await anon.newPage();
    try {
      await anonPage.goto(path, { waitUntil: "domcontentloaded" });

      // Must NOT bounce anonymous clients to login (AuthShell/middleware allowlist).
      await expect(anonPage).not.toHaveURL(/\/login/, { timeout: 15_000 });
      await expect(anonPage.getByTestId("public-job-progress")).toBeVisible({
        timeout: 20_000,
      });
      await expect(
        anonPage.getByRole("heading", { name: title }),
      ).toBeVisible();
      await expect(anonPage.getByText(/photos/i).first()).toBeVisible();
    } finally {
      await anon.close();
    }
  });
});
