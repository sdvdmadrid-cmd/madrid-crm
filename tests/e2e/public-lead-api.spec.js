const { test, expect } = require("@playwright/test");

test.describe("Public lead API", () => {
  test("returns friendly error for unknown slug", async ({ request }) => {
    const slug = `nonexistent-${Date.now()}`;
    const configRes = await request.get(`/api/site/${slug}/lead-form-config`);
    expect(configRes.status()).toBe(404);
    const configJson = await configRes.json();
    expect(configJson.success).toBe(false);
    expect(String(configJson.error || "")).not.toMatch(/website not found/i);
    expect(configJson.code).toBe("not_found");

    const submitRes = await request.post(`/api/site/${slug}/contact`, {
      data: {
        name: "Test User",
        phone: "5551234567",
        serviceNeeded: "General",
        description: "Test lead",
        formStartedAt: Date.now() - 5000,
      },
    });
    expect(submitRes.status()).toBe(404);
    const submitJson = await submitRes.json();
    expect(String(submitJson.error || "")).not.toMatch(/website not found/i);
    expect(submitJson.code).toBe("not_found");
  });

  test("published contractor site accepts lead-form-config when available", async ({
    request,
  }) => {
    const builderRes = await request.get("/api/website-builder");
    if (!builderRes.ok()) {
      test.skip();
      return;
    }
    const builderJson = await builderRes.json();
    const slug = String(builderJson?.data?.slug || "").trim();
    const published = builderJson?.data?.published === true;
    if (!slug || !published) {
      test.skip();
      return;
    }

    const configRes = await request.get(`/api/site/${slug}/lead-form-config`);
    expect(configRes.ok()).toBeTruthy();
    const configJson = await configRes.json();
    expect(configJson.success).toBe(true);
    expect(configJson.data.slug).toBe(slug);
    expect(Array.isArray(configJson.data.services)).toBe(true);
  });

  test("published site accepts a website lead and surfaces it for owner inbox", async ({
    request,
  }) => {
    const loginRes = await request.get(
      "/api/auth/dev-login?profile=admin&redirect=/website",
    );
    expect(loginRes.ok()).toBeTruthy();

    const builderRes = await request.get("/api/website-builder");
    if (!builderRes.ok()) {
      test.skip();
      return;
    }
    const builderJson = await builderRes.json();
    const slug = String(builderJson?.data?.slug || "").trim();
    const published = builderJson?.data?.published === true;
    if (!slug || !published) {
      test.skip();
      return;
    }

    const configRes = await request.get(`/api/site/${slug}/lead-form-config`);
    expect(configRes.ok()).toBeTruthy();
    const configJson = await configRes.json();
    const service =
      configJson.data?.services?.[0] ||
      builderJson?.data?.services?.[0]?.name ||
      "General";

    const unique = `e2e-lead-${Date.now()}`;
    const payload = {
      name: `Lead ${unique}`,
      email: `${unique}@example.com`,
      phone: "5558675309",
      addressLine1: "123 Main St",
      city: "Austin",
      state: "TX",
      zipCode: "78701",
      serviceNeeded: service,
      description: "Playwright lead flow test",
      timeline: "asap",
      contactPreference: "phone",
      packageTier: "better",
      formStartedAt: String(Date.now() - 5000),
      submissionId: unique,
    };

    const turnstile = configJson.data?.turnstile;
    if (turnstile?.required) {
      payload.turnstileToken = "XXXX.DUMMY.TOKEN.XXXX";
    }

    const submitRes = await request.post(`/api/site/${slug}/contact`, {
      data: payload,
    });
    expect(submitRes.ok()).toBeTruthy();
    const submitJson = await submitRes.json();
    expect(submitJson.success).toBe(true);
    expect(submitJson.leadId).toBeTruthy();

    const inboxRes = await request.get("/api/lead-inbox");
    expect(inboxRes.ok()).toBeTruthy();
    const inboxJson = await inboxRes.json();
    const match = (inboxJson.data || []).find((row) => row.id === submitJson.leadId);
    expect(match).toBeTruthy();
    expect(match.name).toContain("Lead e2e-lead");
  });
});
