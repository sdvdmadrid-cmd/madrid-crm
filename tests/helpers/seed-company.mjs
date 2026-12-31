/** Two seeded companies share this shape. Ids are fixed so runs can be compared. */
export async function seedCompany(db, { n = 1, name = "Acme" } = {}) {
  const id = (kind) => `${n}${kind}000000-0000-4000-8000-000000000000`.slice(0, 36);
  const tenantId = id("a");
  const adminId = id("b");
  const workerId = id("c");
  const viewerId = id("d");
  const employeeId = id("e");
  const jobId = id("1");
  const clientId = id("2");
  const estimateId = id("3");
  const invoiceId = id("4");
  const slug = name.toLowerCase();

  const addUser = (userId, email, role) =>
    db.client.auth.admin.createUser({
      id: userId,
      email,
      password: `${name}-password-1`,
      email_confirm: true,
      app_metadata: { role, tenant_db_id: tenantId },
      user_metadata: { name: `${name} ${role}`, isSubscribed: true, status: "active" },
    });
  await addUser(tenantId, `owner@${slug}.test`, "owner");
  await addUser(adminId, `admin@${slug}.test`, "admin");
  await addUser(workerId, `worker@${slug}.test`, "worker");
  await addUser(viewerId, `viewer@${slug}.test`, "viewer");

  const put = (table, rows) => {
    db.tables[table] = [...(db.tables[table] || []), ...rows];
  };
  const at = "2026-12-01T12:00:00.000Z";
  put("profiles", [
    { id: tenantId, tenant_id: tenantId, role: "owner" },
    { id: adminId, tenant_id: tenantId, role: "admin" },
    { id: workerId, tenant_id: tenantId, role: "worker" },
    { id: viewerId, tenant_id: tenantId, role: "viewer" },
  ]);
  put("contractor_subscriptions", [
    { id: id("5"), tenant_id: tenantId, status: "active", created_at: at },
  ]);
  put("clients", [
    { id: clientId, tenant_id: tenantId, name: `${name} Client`, email: `client@${slug}.test`, created_at: at },
  ]);
  put("jobs", [
    {
      id: jobId,
      tenant_id: tenantId,
      client_id: clientId,
      client_name: `${name} Client`,
      title: `${name} Job`,
      status: "Scheduled",
      price: "4321.00",
      total_amount: 4321,
      estimate_snapshot: { total: 4321, lines: [{ unitPrice: 10 }] },
      created_at: at,
      updated_at: at,
    },
  ]);
  put("estimates", [
    {
      id: estimateId,
      tenant_id: tenantId,
      client_id: clientId,
      client_name: `${name} Client`,
      estimate_number: `E-${n}`,
      status: "approved",
      total: 4321,
      amount: 4321,
      line_items: [{ description: "Work", quantity: 1, unitPrice: 4321 }],
      created_at: at,
      updated_at: at,
    },
  ]);
  put("invoices", [
    {
      id: invoiceId,
      tenant_id: tenantId,
      client_id: clientId,
      client_name: `${name} Client`,
      invoice_number: `I-${n}`,
      status: "Unpaid",
      amount: 4321,
      balance_due: 4321,
      line_items: [{ description: "Work", quantity: 1, unitPrice: 4321 }],
      created_at: at,
      updated_at: at,
    },
  ]);
  put("payroll_settings", [
    {
      id: id("6"),
      tenant_id: tenantId,
      default_pay_schedule: "weekly",
      standard_weekly_hours: 40,
      pay_week_start_day: 1,
      default_work_state: "TX",
      metadata: {},
    },
  ]);
  put("payroll_employees", [
    {
      id: employeeId,
      tenant_id: tenantId,
      user_id: workerId,
      first_name: name,
      last_name: "Worker",
      email: `worker@${slug}.test`,
      phone: "5125550100",
      address_street: "1 Main St",
      address_state: "TX",
      work_state: "TX",
      tax_form: "w2",
      pay_type: "hourly",
      hourly_rate: 31.5,
      annual_salary: 0,
      filing_status: "married",
      ssn_last4: "1234",
      pto_balance_hours: 8,
      sick_balance_hours: 4,
      status: "active",
      hire_date: "2026-01-05",
      metadata: { crew: "A" },
      created_at: at,
      updated_at: at,
    },
  ]);

  const session = (userId, role, extra = {}) => ({
    userId,
    tenantId,
    tenantDbId: tenantId,
    email: `${role}@${slug}.test`,
    name: `${name} ${role}`,
    role,
    isSubscribed: true,
    hasBusinessAccess: true,
    stripeSubscriptionStatus: "active",
    ...extra,
  });

  return {
    tenantId,
    adminId,
    workerId,
    viewerId,
    employeeId,
    jobId,
    clientId,
    estimateId,
    invoiceId,
    password: `${name}-password-1`,
    sessions: {
      owner: session(tenantId, "owner"),
      admin: session(adminId, "admin"),
      worker: session(workerId, "worker"),
      viewer: session(viewerId, "viewer"),
    },
    params: {
      jobs: { id: jobId },
      clients: { id: clientId },
      estimates: { id: estimateId },
      invoices: { id: invoiceId },
      payroll: { id: employeeId, jobId },
    },
  };
}
