import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
function read(rel) {
  return readFileSync(path.join(root, rel), "utf8");
}

describe("Phase D functional defect fixes", () => {
  it("estimate list send surfaces email delivery failures", () => {
    const src = read("src/app/estimates/EstimatesPageClient.js");
    assert.match(src, /emailDelivery\.attempted && !emailDelivery\.sent/);
    assert.match(src, /email failed/);
  });

  it("estimate duplicate preserves clientUuid and clears job_id", () => {
    const src = read("src/app/api/estimates/[id]/duplicate/route.js");
    assert.match(src, /clientUuid: String\(parsed\.clientUuid/);
    assert.match(src, /serviceTitle: String\(parsed\.serviceTitle/);
    assert.match(src, /job_id: null/);
    assert.doesNotMatch(src, /job_id: source\.job_id/);
  });

  it("payroll ACH approve/export/transmit require canManageSensitive", () => {
    const batches = read("src/app/api/payroll/ach/batches/route.js");
    const exportRoute = read("src/app/api/payroll/ach/export/route.js");
    assert.match(batches, /canManageSensitive/);
    assert.match(batches, /sensitiveActions/);
    assert.match(exportRoute, /canManageSensitive\(role\)/);
    assert.doesNotMatch(exportRoute, /canWrite\(role\)/);
  });

  it("admin bill-pay operations POST is disabled", () => {
    const src = read("src/app/api/admin/bill-payments/operations/route.js");
    assert.match(src, /billPayDisabledResponse/);
    assert.doesNotMatch(src, /processBillPayment\(/);
    assert.doesNotMatch(src, /processBillPaymentsMonthlyPlatformFees/);
  });

  it("admin bill-pay platform-fee retry is disabled", () => {
    const src = read("src/app/api/admin/bill-payments/platform-fee/retry/route.js");
    assert.match(src, /billPayDisabledResponse/);
    assert.doesNotMatch(src, /paymentIntents\.create/);
  });

  it("change order invoice prompts for amount", () => {
    const src = read("src/components/jobs/JobFinancialDashboardClient.jsx");
    assert.match(src, /changeOrderAmount/);
    assert.match(src, /Change order amount/);
  });

  it("auth redirect uses expenses instead of retired bill-pay paths", () => {
    const src = read("src/lib/auth-redirect.js");
    assert.match(src, /"\/expenses"/);
    assert.doesNotMatch(src, /"\/bill-payments"/);
    assert.doesNotMatch(src, /"\/payment-methods"/);
  });

  it("owner role is admin-equivalent in getRoleCapabilities", () => {
    const src = read("src/lib/access-control.js");
    assert.match(src, /isAdmin:\s*isAdminRole\(normalizedRole\)/);
  });

  it("payroll employee and settings GET require canRead", () => {
    const employees = read("src/app/api/payroll/employees/route.js");
    const settings = read("src/app/api/payroll/settings/route.js");
    assert.match(employees, /if \(!canRead\(role\)\) return forbiddenResponse\(\)/);
    assert.match(settings, /if \(!canRead\(role\)\) return forbiddenResponse\(\)/);
  });

  it("private tenant API guard requires canReadTenantData", () => {
    const src = read("src/lib/api-zone-guard.js");
    assert.match(src, /canReadTenantData/);
    assert.match(src, /if \(!canReadTenantData\(ctx\.role\)\)/);
  });

  it("client detail routes and services catalog GET require canRead", () => {
    const byId = read("src/app/api/clients/[id]/route.js");
    const details = read("src/app/api/clients/[id]/details/route.js");
    const catalog = read("src/app/api/services-catalog/route.js");
    assert.match(byId, /if \(!canRead\(role\)\) return forbiddenResponse\(\)/);
    assert.match(details, /if \(!canRead\(role\)\) return forbiddenResponse\(\)/);
    assert.match(catalog, /if \(!canRead\(role\)\) return forbiddenResponse\(\)/);
  });

  it("contracts list GET requires canRead", () => {
    const src = read("src/app/api/contracts/route.js");
    assert.match(src, /if \(!canRead\(role\)\) return forbiddenResponse\(\)/);
  });

  it("invoice save hydrates form from saved record to clear dirty state", () => {
    const src = read("src/app/invoices/InvoicesPageClient.js");
    assert.match(src, /function invoiceRecordToForm/);
    assert.match(src, /const nextForm = invoiceRecordToForm\(saved/);
    assert.match(src, /savedSnapshotRef\.current = JSON\.stringify\(nextForm\)/);
  });

  it("AuthShell hard-redirects subscription-restricted sessions", () => {
    const src = read("src/components/AuthShell.js");
    assert.match(src, /shouldRestrictForSubscription\(authUser\)/);
    assert.match(src, /performAuthHardNavigate\(EXPIRED_TRIAL_SUBSCRIBE_PATH\)/);
  });

  it("invoice send and checkout require same-origin CSRF", () => {
    const send = read("src/app/api/invoices/[id]/send/route.js");
    const checkout = read("src/app/api/invoices/[id]/checkout/route.js");
    assert.match(send, /enforceSameOriginForMutation/);
    assert.match(checkout, /enforceSameOriginForMutation/);
  });

  it("payroll W2 and run approve require canManageSensitive", () => {
    const w2 = read("src/app/api/payroll/employees/[id]/w2/[year]/route.js");
    const approve = read("src/app/api/payroll/runs/[id]/approve/route.js");
    assert.match(w2, /canManageSensitive/);
    assert.match(w2, /new Date\(\)\.getFullYear\(\)/);
    assert.doesNotMatch(w2, /new Date\.getFullYear/);
    assert.match(approve, /canManageSensitive\(role\)/);
    assert.doesNotMatch(approve, /canWrite\(role\)/);
  });

  it("portal payroll PATCH uses a self-service allowlist", () => {
    const src = read("src/app/api/portal/payroll/route.js");
    assert.doesNotMatch(src, /buildEmployeeInsertRow/);
    assert.match(src, /Self-service allowlist only/);
    assert.doesNotMatch(src, /status: toText\(body\.status/);
    assert.match(src, /\.eq\("tenant_id", tenantDbId\)/);
  });

  it("convert-to-job scopes existing job lookup by tenant", () => {
    const src = read("src/app/api/estimates/[id]/convert-to-job/route.js");
    assert.match(src, /jobQuery = jobQuery\.eq\("tenant_id", tenantDbId\)/);
    assert.match(src, /linkQuery = linkQuery\.eq\("tenant_id", tenantDbId\)/);
  });

  it("invoice send bounds Stripe checkout so email cannot hang", () => {
    const src = read("src/app/api/invoices/[id]/send/route.js");
    assert.match(src, /createCheckoutLinkWithTimeout/);
    assert.match(src, /CHECKOUT_LINK_TIMEOUT_MS/);
    assert.match(src, /Checkout link timed out/);
  });

  it("email helper forces mock delivery under e2e bypass flags", () => {
    const src = read("src/lib/email.js");
    assert.match(src, /E2E_FORCE_EMAIL_MOCK/);
    assert.match(src, /E2E_BYPASS_RATE_LIMIT/);
    assert.match(src, /forceE2eMock/);
  });
});

