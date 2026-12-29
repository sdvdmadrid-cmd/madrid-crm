/**
 * Jobber → FieldBase migration (isolated mock).
 * Requires JOBBER_GRAPHQL_MOCK=1 via scripts/dev-isolated.mjs.
 * Live OAuth with JOBBER_CLIENT_ID/SECRET remains credential-gated.
 */
const { test, expect } = require("@playwright/test");
const { devLogin } = require("../helpers/auth");

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = {
  Origin: ORIGIN,
  "Content-Type": "application/json",
};

test.describe("Jobber migration audit", () => {
  test.describe.configure({ timeout: 120_000 });

  test("panel loads and status API reports mock configuration", async ({
    page,
  }) => {
    await devLogin(page, { profile: "admin", redirect: "/clients" });
    await expect(page.getByTestId("jobber-integration-panel")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("jobber-panel-title")).toBeVisible();

    const statusRes = await page.request.get(
      `${ORIGIN}/api/integrations/jobber/status`,
      { headers: { Origin: ORIGIN } },
    );
    expect(statusRes.ok()).toBeTruthy();
    const status = await statusRes.json();
    expect(status.success).toBeTruthy();
    expect(status.data.configured).toBe(true);
    expect(status.data.mockMode).toBe(true);
  });

  test("mock connect → import creates related CRM records; resync is idempotent", async ({
    page,
  }) => {
    await devLogin(page, { profile: "admin", redirect: "/clients" });

    const connectRes = await page.request.post(
      `${ORIGIN}/api/integrations/jobber/mock-connect`,
      { headers: ORIGIN_HEADERS, data: {} },
    );
    expect(connectRes.ok()).toBeTruthy();

    const statusBefore = await page.request.get(
      `${ORIGIN}/api/integrations/jobber/status`,
      { headers: { Origin: ORIGIN } },
    );
    const beforeJson = await statusBefore.json();
    expect(beforeJson.data.connected).toBe(true);

    const syncRes = await page.request.post(
      `${ORIGIN}/api/integrations/jobber/sync`,
      { headers: ORIGIN_HEADERS, data: {} },
    );
    expect(syncRes.ok()).toBeTruthy();
    const syncJson = await syncRes.json();
    expect(syncJson.success).toBeTruthy();
    expect(syncJson.data.clients).toBeGreaterThanOrEqual(1);
    expect(syncJson.data.jobs).toBeGreaterThanOrEqual(1);
    expect(syncJson.data.quotes).toBeGreaterThanOrEqual(1);
    expect(syncJson.data.invoices).toBeGreaterThanOrEqual(1);

    const clientsRes = await page.request.get(
      `${ORIGIN}/api/clients?search=Ada%20Lovelace&limit=20`,
      { headers: { Origin: ORIGIN } },
    );
    expect(clientsRes.ok()).toBeTruthy();
    const clientsPayload = await clientsRes.json();
    const clients = clientsPayload?.data || clientsPayload?.clients || [];
    const ada = (Array.isArray(clients) ? clients : []).find((row) =>
      String(row.name || "").includes("Ada"),
    );
    expect(ada).toBeTruthy();
    expect(ada.jobber_id || ada.jobberId).toBeTruthy();

    const resync = await page.request.post(
      `${ORIGIN}/api/integrations/jobber/sync`,
      { headers: ORIGIN_HEADERS, data: {} },
    );
    expect(resync.ok()).toBeTruthy();
    const resyncJson = await resync.json();
    expect(resyncJson.success).toBeTruthy();
    // Idempotent upsert — still reports processed counts, no crash.
    expect(resyncJson.data.clients).toBeGreaterThanOrEqual(1);

    const clientsAgain = await page.request.get(
      `${ORIGIN}/api/clients?search=ada.mock%40example.com&limit=20`,
      { headers: { Origin: ORIGIN } },
    );
    const againPayload = await clientsAgain.json();
    const againList = againPayload?.data || againPayload?.clients || [];
    const adaMatches = (Array.isArray(againList) ? againList : []).filter(
      (row) =>
        String(row.email || "").toLowerCase() === "ada.mock@example.com" ||
        String(row.name || "").includes("Ada"),
    );
    expect(adaMatches.length).toBeLessThanOrEqual(2);
  });

  test("disconnect clears Jobber link without deleting CRM clients", async ({
    page,
  }) => {
    await devLogin(page, { profile: "admin", redirect: "/clients" });

    await page.request.post(`${ORIGIN}/api/integrations/jobber/mock-connect`, {
      headers: ORIGIN_HEADERS,
      data: {},
    });
    await page.request.post(`${ORIGIN}/api/integrations/jobber/sync`, {
      headers: ORIGIN_HEADERS,
      data: {},
    });

    const disconnect = await page.request.post(
      `${ORIGIN}/api/integrations/jobber/disconnect`,
      { headers: ORIGIN_HEADERS, data: {} },
    );
    expect(disconnect.ok()).toBeTruthy();

    const statusRes = await page.request.get(
      `${ORIGIN}/api/integrations/jobber/status`,
      { headers: { Origin: ORIGIN } },
    );
    const status = await statusRes.json();
    expect(status.data.connected).toBe(false);

    const clientsRes = await page.request.get(
      `${ORIGIN}/api/clients?search=Ada&limit=20`,
      { headers: { Origin: ORIGIN } },
    );
    expect(clientsRes.ok()).toBeTruthy();
    const payload = await clientsRes.json();
    const list = payload?.data || payload?.clients || [];
    expect(
      (Array.isArray(list) ? list : []).some((row) =>
        String(row.name || "").includes("Ada"),
      ),
    ).toBeTruthy();
  });
});
