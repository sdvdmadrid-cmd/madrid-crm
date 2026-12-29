const { test, expect } = require("@playwright/test");

function ymdFromParts(year, monthIndex, day) {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Spread scheduled dates so crowded days (+N more) don't hide chips. */
function uniqueFutureDate(stamp, salt = 0) {
  const base = new Date();
  const offsetDays = 40 + (Number(stamp) % 50) + salt;
  const d = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + offsetDays,
  );
  return ymdFromParts(d.getFullYear(), d.getMonth(), d.getDate());
}

async function devLoginAs(page, profile, redirect = "/calendar") {
  await page.goto(
    `/api/auth/dev-login?profile=${encodeURIComponent(profile)}&redirect=${encodeURIComponent(redirect)}`,
    { waitUntil: "commit" },
  );
  await page.waitForURL(/\/calendar/, { timeout: 45_000 });
}

async function waitForCalendarJobEvent(api, dateYmd, jobId) {
  await expect
    .poll(
      async () => {
        const res = await api.get(
          `/api/calendar/events?from=${dateYmd}&to=${dateYmd}`,
        );
        if (!res.ok()) return false;
        const payload = await res.json();
        const jobs = payload?.data?.jobs || [];
        return jobs.some((row) => String(row.id || row._id) === String(jobId));
      },
      { timeout: 20_000 },
    )
    .toBe(true);
}

async function openCalendarOnDate(page, dateYmd) {
  const eventsLoaded = page.waitForResponse(
    (resp) =>
      resp.request().method() === "GET" &&
      /\/api\/calendar\/events\?/.test(resp.url()) &&
      resp.ok(),
    { timeout: 30_000 },
  );
  await page.goto(`/calendar?date=${dateYmd}`, {
    waitUntil: "domcontentloaded",
  });
  await eventsLoaded;
  await expect(page.getByTestId("calendar-forecast-strip")).toBeVisible({
    timeout: 15_000,
  });
  const dayCell = page.getByTestId(`calendar-day-${dateYmd}`);
  await expect(dayCell).toBeVisible({ timeout: 15_000 });
  return dayCell;
}

async function expandDayIfNeeded(dayCell) {
  const moreBtn = dayCell.getByRole("button", { name: /^\+\d+ more$/ });
  if (await moreBtn.isVisible().catch(() => false)) {
    await moreBtn.click();
  }
}

async function expectCalendarChip(dayCell, testId, titleMatcher) {
  const byTestId = dayCell.getByTestId(testId);
  const byTitle =
    typeof titleMatcher === "string"
      ? dayCell.getByTitle(titleMatcher)
      : dayCell.getByText(titleMatcher);
  await expect
    .poll(
      async () => {
        await expandDayIfNeeded(dayCell);
        if (await byTestId.isVisible().catch(() => false)) return true;
        if (byTitle && (await byTitle.isVisible().catch(() => false))) return true;
        return false;
      },
      { timeout: 25_000 },
    )
    .toBe(true);
}

test.describe("calendar jobs and estimates", () => {
  test.setTimeout(90_000);

  test.beforeEach(async ({ page }) => {
    await devLoginAs(page, "admin", "/calendar");
  });

  test("shows scheduled job on calendar and opens job details", async ({
    page,
  }) => {
    const stamp = Date.now();
    const scheduleDate = uniqueFutureDate(stamp, 1);
    const title = `Cal Job ${stamp}`;

    const createRes = await page.request.post("/api/jobs", {
      headers: {
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
      },
      data: {
        title,
        clientName: "Calendar E2E Client",
        service: "Inspection",
        status: "Pending",
        dueDate: scheduleDate,
      },
    });
    expect(createRes.ok()).toBeTruthy();
    const created = await createRes.json();
    const jobId = created?.data?._id || created?.data?.id;
    expect(jobId).toBeTruthy();
    expect(String(created?.data?.dueDate || "").slice(0, 10)).toBe(scheduleDate);

    await waitForCalendarJobEvent(page.request, scheduleDate, jobId);

    const dayCell = await openCalendarOnDate(page, scheduleDate);
    await expectCalendarChip(dayCell, `calendar-job-${jobId}`, `Job: ${title}`);
    const jobChip = dayCell
      .getByTestId(`calendar-job-${jobId}`)
      .or(dayCell.getByTitle(`Job: ${title}`));
    await expect(jobChip).toContainText(title);

    await jobChip.click();
    await expect(page).toHaveURL(new RegExp(`/jobs\\?jobId=${jobId}`), {
      timeout: 15_000,
    });

    await page.request.delete(`/api/jobs/${jobId}`, {
      headers: { Origin: "http://localhost:3000" },
    });
  });

  test("shows scheduled estimate visit on calendar and opens estimate details", async ({
    page,
  }) => {
    const stamp = Date.now();
    const visitDate = uniqueFutureDate(stamp, 2);
    const clientName = `E2E Cal Est ${stamp}`;

    const createRes = await page.request.post("/api/estimates", {
      headers: {
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
      },
      data: {
        clientName,
        address: "123 Calendar Lane",
        status: "draft",
        services: [{ description: "Site visit", qty: 1, unitPrice: 100 }],
      },
    });
    expect(createRes.ok()).toBeTruthy();
    const created = await createRes.json();
    const estimateId = created?.data?.id;
    expect(estimateId).toBeTruthy();

    const patchRes = await page.request.patch(`/api/estimates/${estimateId}`, {
      headers: {
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
      },
      data: { scheduledVisitDate: visitDate },
    });
    expect(patchRes.ok()).toBeTruthy();
    const patched = await patchRes.json();
    expect(patched?.data?.scheduledVisitDate).toBe(visitDate);

    const eventsRes = await page.request.get(
      `/api/calendar/events?from=${visitDate}&to=${visitDate}`,
    );
    expect(eventsRes.ok()).toBeTruthy();
    const eventsPayload = await eventsRes.json();
    const estimates = eventsPayload?.data?.estimates || [];
    expect(estimates.some((row) => String(row.id) === String(estimateId))).toBe(
      true,
    );

    const dayCell = await openCalendarOnDate(page, visitDate);
    await expectCalendarChip(
      dayCell,
      `calendar-estimate-${estimateId}`,
      new RegExp(clientName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    );
    const estChip = dayCell.getByTestId(`calendar-estimate-${estimateId}`);

    await estChip.click();
    await expect(page).toHaveURL(
      new RegExp(`/estimates\\?estimateId=${estimateId}`),
      { timeout: 15_000 },
    );
  });

  test("job without due date does not appear on calendar", async ({ page }) => {
    const stamp = Date.now();
    const title = `Unscheduled Job ${stamp}`;

    const createRes = await page.request.post("/api/jobs", {
      headers: {
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
      },
      data: {
        title,
        clientName: "No Date Client",
        service: "TBD",
        status: "Pending",
      },
    });
    expect(createRes.ok()).toBeTruthy();
    const created = await createRes.json();
    const jobId = created?.data?._id || created?.data?.id;
    expect(jobId).toBeTruthy();

    await page.goto("/calendar", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("calendar-forecast-strip")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId(`calendar-job-${jobId}`)).toHaveCount(0, {
      timeout: 10_000,
    });

    await page.request.delete(`/api/jobs/${jobId}`, {
      headers: { Origin: "http://localhost:3000" },
    });
  });
});
