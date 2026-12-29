const { test, expect } = require("@playwright/test");
const { devLogin } = require("./helpers/auth");

const ORIGIN = "http://localhost:3000";

test("a second contractor cannot read the first contractor's client", async ({
  browser,
}) => {
  const stamp = Date.now();
  const ownerContext = await browser.newContext();
  const otherContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  const otherPage = await otherContext.newPage();

  await devLogin(ownerPage, { profile: "admin", redirect: "/dashboard" });
  await ownerPage.waitForURL(/\/dashboard/, { timeout: 30_000 });
  await devLogin(otherPage, { profile: "contractor", redirect: "/dashboard" });
  await otherPage.waitForURL(/\/dashboard/, { timeout: 30_000 });

  const created = await ownerPage.request.post("/api/clients", {
    headers: {
      Origin: ORIGIN,
      "Content-Type": "application/json",
    },
    data: {
      name: `Cross tenant ${stamp}`,
      email: `cross.tenant.${stamp}@example.com`,
    },
  });
  expect(created.ok()).toBeTruthy();
  const createdJson = await created.json();
  const clientId = String(createdJson?.data?._id || createdJson?.data?.id || "");
  expect(clientId).not.toBe("");

  const foreignRead = await otherPage.request.get(`/api/clients/${clientId}`);
  expect([403, 404]).toContain(foreignRead.status());

  const list = await otherPage.request.get("/api/clients");
  expect(list.ok()).toBeTruthy();
  const listJson = await list.json();
  const rows = Array.isArray(listJson?.data) ? listJson.data : [];
  expect(
    rows.some((row) => String(row?._id || row?.id || "") === clientId),
  ).toBeFalsy();

  await ownerContext.close();
  await otherContext.close();
});
