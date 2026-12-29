/**
 * Cross-module CRM sync — renaming a client updates jobs, estimates,
 * invoices, appointments, and calendar events.
 */
const { test, expect } = require("@playwright/test");
const { devLogin } = require("../helpers/auth");

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { Origin: ORIGIN };

function ymdFromParts(year, monthIndex, day) {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function futureDate(offsetDays) {
  const base = new Date();
  const d = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + offsetDays,
  );
  return ymdFromParts(d.getFullYear(), d.getMonth(), d.getDate());
}

test.describe("Cross-module client sync", () => {
  test("renaming a client updates related operational records", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await devLogin(page, { profile: "admin", redirect: "/dashboard" });
    await page.waitForURL(/\/dashboard/, { timeout: 30_000 });

    const stamp = Date.now();
    const oldName = `Sync Client ${stamp}`;
    const newName = `Sync Client Renamed ${stamp}`;
    const dueDate = futureDate(45);

    const clientRes = await page.request.post(`${ORIGIN}/api/clients`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        name: oldName,
        email: `sync.client+${stamp}@example.com`,
        phone: "+15550007777",
        address: "77 Sync Ave",
        city: "Austin",
        state: "TX",
        zip: "73301",
      },
    });
    expect(clientRes.ok()).toBeTruthy();
    const clientId = (await clientRes.json())?.data?.id;
    expect(clientId).toBeTruthy();

    const jobRes = await page.request.post(`${ORIGIN}/api/jobs`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        title: `Sync Job ${stamp}`,
        clientId,
        clientName: oldName,
        service: "Fence",
        status: "Pending",
        dueDate,
      },
    });
    expect(jobRes.ok()).toBeTruthy();
    const jobId = (await jobRes.json())?.data?.id;
    expect(jobId).toBeTruthy();

    const estRes = await page.request.post(`${ORIGIN}/api/estimates`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        clientName: oldName,
        clientUuid: clientId,
        address: "77 Sync Ave",
        status: "draft",
        services: [{ description: "Fence", qty: 1, unitPrice: 250 }],
      },
    });
    expect(estRes.ok()).toBeTruthy();
    const estimateId = (await estRes.json())?.data?.id;
    expect(estimateId).toBeTruthy();

    const invRes = await page.request.post(`${ORIGIN}/api/invoices`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        invoiceNumber: `INV-SYNC-${stamp}`,
        clientName: oldName,
        clientId,
        amount: "250",
        dueDate,
        status: "Unpaid",
      },
    });
    expect(invRes.ok()).toBeTruthy();
    const invoiceId = (await invRes.json())?.data?._id;
    expect(invoiceId).toBeTruthy();

    const aptRes = await page.request.post(`${ORIGIN}/api/appointments`, {
      headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
      data: {
        title: `Sync Apt ${stamp}`,
        clientName: oldName,
        date: dueDate,
        time: "09:00",
        status: "Scheduled",
      },
    });
    expect(aptRes.ok()).toBeTruthy();
    const appointmentId = (await aptRes.json())?.data?._id;
    expect(appointmentId).toBeTruthy();

    const patchRes = await page.request.patch(
      `${ORIGIN}/api/clients/${clientId}`,
      {
        headers: { ...ORIGIN_HEADERS, "Content-Type": "application/json" },
        data: { name: newName },
      },
    );
    expect(patchRes.ok()).toBeTruthy();

    const jobGet = await page.request.get(`${ORIGIN}/api/jobs/${jobId}`);
    expect(jobGet.ok()).toBeTruthy();
    const job = await jobGet.json();
    expect(job.clientName || job.client_name).toBe(newName);

    const estGet = await page.request.get(`${ORIGIN}/api/estimates/${estimateId}`);
    expect(estGet.ok()).toBeTruthy();
    const estimate = (await estGet.json())?.data || {};
    expect(estimate.clientName || estimate.client_name).toBe(newName);

    const invGet = await page.request.get(`${ORIGIN}/api/invoices/${invoiceId}`);
    expect(invGet.ok()).toBeTruthy();
    const invoice = await invGet.json();
    expect(invoice.clientName || invoice.client_name).toBe(newName);

    const aptGet = await page.request.get(
      `${ORIGIN}/api/appointments/${appointmentId}`,
    );
    expect(aptGet.ok()).toBeTruthy();
    const appointment = await aptGet.json();
    expect(appointment.clientName || appointment.client).toBe(newName);

    const eventsRes = await page.request.get(
      `${ORIGIN}/api/calendar/events?from=${dueDate}&to=${dueDate}`,
    );
    expect(eventsRes.ok()).toBeTruthy();
    const events = await eventsRes.json();
    const calendarJob = (events?.data?.jobs || []).find(
      (row) => String(row.id || row._id) === String(jobId),
    );
    expect(calendarJob).toBeTruthy();
    expect(calendarJob.clientName || calendarJob.client_name).toBe(newName);
  });
});
