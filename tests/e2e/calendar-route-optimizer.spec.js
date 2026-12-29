const { test, expect } = require("@playwright/test");
const { devLogin } = require("./helpers/auth");

function localTodayYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const ORIGIN = "http://localhost:3000";

test.describe("calendar route optimizer smoke", () => {
  test.beforeEach(async ({ page }) => {
    await devLogin(page, { profile: "admin", redirect: "/calendar" });
    await page.goto("/calendar", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("calendar-shell")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("calendar-route-optimizer")).toBeVisible({
      timeout: 15_000,
    });
  });

  test("status endpoint exposes quota and provider", async ({ page }) => {
    const res = await page.request.get("/api/operations/route-optimize");
    expect(res.ok()).toBeTruthy();
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(["google_routes", "google_directions"]).toContain(json.data?.provider);
    expect(json.data?.quota?.limit).toBeGreaterThan(0);
    expect(typeof json.data?.configured).toBe("boolean");
  });

  test("optimize succeeds when Maps configured, otherwise fails clearly", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const stamp = Date.now();
    const today = localTodayYmd();
    const headers = { Origin: ORIGIN, "Content-Type": "application/json" };

    const stops = [
      {
        title: `Route smoke A ${stamp}`,
        clientName: "Route Smoke",
        date: today,
        time: "09:00",
        location: "1000 Congress Ave, Austin, TX 78701",
        latitude: 30.2747,
        longitude: -97.7404,
        addressPlaceId: "ChIJRouteSmokeA",
      },
      {
        title: `Route smoke B ${stamp}`,
        clientName: "Route Smoke",
        date: today,
        time: "11:00",
        location: "200 E 6th St, Austin, TX 78701",
        latitude: 30.2672,
        longitude: -97.7429,
        addressPlaceId: "ChIJRouteSmokeB",
      },
    ];

    const createdIds = [];
    for (const body of stops) {
      const res = await page.request.post("/api/appointments", { headers, data: body });
      expect(res.ok(), await res.text()).toBeTruthy();
      const json = await res.json();
      const id = json.data?.id || json.data?._id || json.id || json._id;
      if (id) createdIds.push(id);
    }

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("calendar-route-optimize-btn")).toBeVisible();

    const statusRes = await page.request.get("/api/operations/route-optimize");
    const statusJson = await statusRes.json();
    const configured = Boolean(statusJson?.data?.configured);

    const optimizeRes = await page.request.post("/api/operations/route-optimize", {
      headers,
      data: {
        date: today,
        roundTrip: true,
        stopIds: createdIds.length ? createdIds : undefined,
      },
    });
    const optimizeJson = await optimizeRes.json().catch(() => ({}));

    const optimizeOk =
      configured && optimizeRes.ok() && optimizeJson.success === true;
    const googleBlocked =
      configured &&
      !optimizeOk &&
      /legacy|not enabled|request_denied|permission_denied|routes api/i.test(
        JSON.stringify(optimizeJson),
      );

    if (optimizeOk) {
      expect(optimizeJson.data?.orderedStops?.length).toBeGreaterThanOrEqual(2);
      expect(String(optimizeJson.data?.mapsUrl || "")).toContain("google.com/maps");
    } else if (!configured) {
      expect([400, 503]).toContain(optimizeRes.status());
      expect(optimizeJson.success).toBe(false);
    } else if (!googleBlocked) {
      expect(optimizeRes.ok(), JSON.stringify(optimizeJson)).toBeTruthy();
    }

    if (optimizeOk) {
      await page.getByTestId("calendar-route-optimize-btn").click();
      await expect
        .poll(
          async () => {
            const maps = page.getByRole("link", { name: /Open in Google Maps/i });
            const err = page.getByTestId("calendar-route-optimizer-error");
            return (
              (await maps.isVisible().catch(() => false)) ||
              (await err.isVisible().catch(() => false))
            );
          },
          { timeout: 45_000 },
        )
        .toBe(true);
      const mapsLink = page.getByRole("link", { name: /Open in Google Maps/i });
      if (await mapsLink.isVisible().catch(() => false)) {
        await expect(mapsLink).toHaveAttribute("href", /google\.com\/maps/);
      }
    } else if (!configured || googleBlocked) {
      await page.getByTestId("calendar-route-optimize-btn").click();
      await expect(page.getByTestId("calendar-route-optimizer-error")).toBeVisible({
        timeout: 15_000,
      });
    }

    for (const id of createdIds) {
      await page.request.delete(`/api/appointments/${id}`, { headers });
    }
  });
});