const { test, expect } = require("@playwright/test");
const { devLogin } = require("../helpers/auth");

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { Origin: ORIGIN };

test.describe("CAD 2D phase 0", () => {
  test("editor loads and patio drawing persists a revision", async ({ page }) => {
    test.setTimeout(60_000);
    await devLogin(page, { profile: "admin", redirect: "/dashboard" });
    await page.goto("/cad", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("cad-workspace")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("cad-stage")).toBeVisible();

    const createRes = await page.request.post(`${ORIGIN}/api/cad/drawings`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        title: `CAD Audit ${Date.now()}`,
        templateKey: "patio_12x12",
        unitSystem: "imperial",
      },
    });
    expect(createRes.ok()).toBeTruthy();
    const created = await createRes.json();
    expect(created?.data?.id).toBeTruthy();
    const areaLine = (created?.data?.takeoffs || []).find((line) => line.unit === "sq_ft");
    expect(areaLine?.qty).toBe(144);

    const productsRes = await page.request.get(`${ORIGIN}/api/cad/products`, {
      headers: ORIGIN_HEADERS,
    });
    expect(productsRes.ok()).toBeTruthy();
    const products = await productsRes.json();
    expect(products?.data?.products?.length).toBeGreaterThan(80);

    const getRes = await page.request.get(
      `${ORIGIN}/api/cad/drawings/${created.data.id}`,
    );
    expect(getRes.ok()).toBeTruthy();
    const loaded = await getRes.json();
    const shapeCount = (loaded?.data?.revision?.geometry?.layers || []).reduce(
      (sum, layer) => sum + (layer.shapes?.length || 0),
      0,
    );
    expect(shapeCount).toBeGreaterThan(0);
  });
});
