/**
 * Runs the real payment modules against an in-memory database and a fake Stripe.
 * Nothing here can reach Supabase, Stripe or an email provider.
 */
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "unit-test-session-secret-0123456789abcdef";
process.env.STRIPE_SECRET_KEY = "fake_key_never_sent";
process.env.APP_URL = "http://localhost:3000";
process.env.APP_BASE_URL = "http://localhost:3000";
for (const key of [
  "FIELDBASE_PLATFORM_FEE_BPS",
  "FIELDBASE_PLATFORM_FEE_FIXED_CENTS",
  "FIELDBASE_STRIPE_PROCESSING_FEE_BPS",
  "FIELDBASE_STRIPE_PROCESSING_FEE_FIXED_CENTS",
]) {
  delete process.env[key];
}

export const TENANT = "11111111-1111-4111-8111-111111111111";
export const INVOICE_ID = "22222222-2222-4222-8222-222222222222";
export const CLIENT_ID = "33333333-3333-4333-8333-333333333333";
export const ACCOUNT = "acct_contractor";

const state = {
  tables: {},
  sessions: new Map(),
  created: [],
  expired: [],
  emails: [],
  stripeDown: false,
  beforeCreate: null,
  charges: new Map(),
  refunds: [],
  disputes: [],
  refundCalls: [],
  refundKeys: new Map(),
  connectedBalance: Number.MAX_SAFE_INTEGER,
  transfers: new Map(),
  reversals: [],
  reversalCalls: [],
  reversalKeys: new Map(),
  reversalError: null,
  refundError: null,
  beforeChargeRead: null,
  emailDown: false,
};
globalThis.__payHarness = state;

class Query {
  constructor(table) {
    this.table = table;
    this.filters = [];
    this.action = "select";
  }
  get rows() {
    state.tables[this.table] ||= [];
    return state.tables[this.table];
  }
  select() {
    return this;
  }
  insert(value) {
    this.action = "insert";
    this.value = value;
    return this;
  }
  update(value) {
    this.action = "update";
    this.value = value;
    return this;
  }
  delete() {
    this.action = "delete";
    return this;
  }
  eq(column, expected) {
    this.filters.push((row) => String(row[column]) === String(expected));
    return this;
  }
  in(column, expected) {
    this.filters.push((row) => expected.includes(row[column]));
    return this;
  }
  lte(column, expected) {
    this.filters.push((row) => {
      const [name, key] = column.split("->>");
      const value = key ? row[name]?.[key] : row[name];
      return value != null && String(value) <= String(expected);
    });
    return this;
  }
  gte(column, expected) {
    this.filters.push((row) => String(row[column]) >= String(expected));
    return this;
  }
  order(column) {
    this.sort = column;
    return this;
  }
  limit() {
    return this;
  }
  maybeSingle() {
    this.one = true;
    return this;
  }
  single() {
    return this.maybeSingle();
  }
  run() {
    if (this.action === "insert") {
      const added = [this.value].flat().map((row) => structuredClone(row));
      this.rows.push(...added);
      return added;
    }
    const matched = this.rows.filter((row) => this.filters.every((f) => f(row)));
    if (this.action === "update") {
      for (const row of matched) Object.assign(row, structuredClone(this.value));
    }
    if (this.action === "delete") {
      state.tables[this.table] = this.rows.filter((row) => !matched.includes(row));
    }
    if (this.sort) {
      matched.sort((a, b) =>
        String(a[this.sort]).localeCompare(String(b[this.sort])),
      );
    }
    return structuredClone(matched);
  }
  // biome-ignore lint/suspicious/noThenProperty: Supabase query builders are thenable
  then(onDone, onError) {
    return Promise.resolve()
      .then(() => {
        const rows = this.run();
        return { data: this.one ? rows[0] || null : rows, error: null };
      })
      .then(onDone, onError);
  }
}

state.supabaseAdmin = {
  from: (table) => new Query(table),
  schema() {
    return this;
  },
  async rpc(name, args) {
    if (name === "apply_payment_status_from_stripe") {
      const row = state.tables.payments.find((p) => p.id === args.p_payment_id);
      row.status = args.p_next_status;
      row.stripe_session_id = args.p_stripe_session_id;
      row.stripe_payment_intent_id =
        args.p_stripe_payment_intent_id || row.stripe_payment_intent_id;
      row.completed_at = new Date().toISOString();
      row.updated_at = row.completed_at;
      return { data: { status: "applied" }, error: null };
    }
    if (name === "claim_stripe_webhook_event") {
      return { data: { status: "claimed" }, error: null };
    }
    return { data: { status: "ok" }, error: null };
  },
  auth: {
    admin: {
      getUserById: async (id) => ({
        data: { user: { id, email: `${id}@example.com` } },
        error: null,
      }),
    },
  },
};

function requireStripe() {
  if (state.stripeDown) throw new Error("connection failed");
}

export const stripeError = (type, code, message = "Stripe error") =>
  Object.assign(new Error(message), { type, code });

const findCharge = (id) => {
  const charge = state.charges.get(id);
  if (!charge) {
    throw stripeError("StripeInvalidRequestError", "resource_missing", "No such charge");
  }
  return structuredClone(charge);
};

const createRefund = (params, options) => {
  state.refundCalls.push({ params, options });
  if (state.refundError?.before) throw state.refundError.before;
  const known = state.refundKeys.get(options.idempotencyKey);
  if (known) return structuredClone(known);
  if (params.reverse_transfer && params.amount > state.connectedBalance) {
    throw stripeError(
      "StripeInvalidRequestError",
      "balance_insufficient",
      "Insufficient funds in the connected account",
    );
  }
  const refund = addRefund(params.charge, params.amount, { metadata: params.metadata });
  if (params.reverse_transfer) {
    addReversal(params.charge, params.amount, { source_refund: refund.id });
  }
  state.refundKeys.set(options.idempotencyKey, refund);
  if (state.refundError?.after) {
    const error = state.refundError.after;
    state.refundError = null;
    throw error;
  }
  return structuredClone(refund);
};

/** Like Stripe, the same key gives the same answer, also when that was a refusal. */
const createReversal = (transferId, params, options) => {
  state.reversalCalls.push({ transferId, params, options });
  if (state.reversalError?.before) throw state.reversalError.before;
  const known = state.reversalKeys.get(options.idempotencyKey);
  if (known instanceof Error) throw known;
  if (known) return structuredClone(known);
  const transfer = state.transfers.get(transferId);
  if (params.amount > transfer.amount - transfer.amount_reversed) {
    throw stripeError("StripeInvalidRequestError", "", "More than is left on the transfer");
  }
  if (params.amount > state.connectedBalance) {
    const refusal = stripeError("StripeInvalidRequestError", "balance_insufficient");
    state.reversalKeys.set(options.idempotencyKey, refusal);
    throw refusal;
  }
  const reversal = addReversal(transfer.source_transaction, params.amount, {
    metadata: params.metadata,
  });
  state.reversalKeys.set(options.idempotencyKey, reversal);
  if (state.reversalError?.after) {
    const error = state.reversalError.after;
    state.reversalError = null;
    throw error;
  }
  return structuredClone(reversal);
};

state.Stripe = class FakeStripe {
  balance = {
    retrieve: async (_params, options) => {
      requireStripe();
      if (options?.stripeAccount !== ACCOUNT) throw new Error("Wrong connected account");
      return { available: [{ currency: "usd", amount: state.connectedBalance }] };
    },
  };
  transfers = {
    retrieve: async (id) => {
      requireStripe();
      return structuredClone(state.transfers.get(id));
    },
    listReversals: async (id) => {
      requireStripe();
      return { data: structuredClone(state.reversals.filter((r) => r.transfer === id)) };
    },
    createReversal: async (id, params, options) => {
      requireStripe();
      return createReversal(id, params, options);
    },
  };
  charges = {
    retrieve: async (id) => {
      requireStripe();
      await state.beforeChargeRead?.();
      return findCharge(id);
    },
  };
  paymentIntents = {
    retrieve: async (id) => {
      requireStripe();
      const charge = [...state.charges.values()].find((c) => c.payment_intent === id);
      return { id, latest_charge: charge ? structuredClone(charge) : null };
    },
  };
  refunds = {
    list: async ({ charge }) => {
      requireStripe();
      return { data: structuredClone(state.refunds.filter((r) => r.charge === charge)) };
    },
    create: async (params, options) => {
      requireStripe();
      return createRefund(params, options);
    },
  };
  disputes = {
    list: async ({ charge }) => {
      requireStripe();
      return { data: structuredClone(state.disputes.filter((d) => d.charge === charge)) };
    },
  };
  checkout = {
    sessions: {
      list: async ({ payment_intent }) => {
        requireStripe();
        return {
          data: [...state.sessions.values()].filter(
            (session) => session.payment_intent === payment_intent,
          ),
        };
      },
      create: async (params, options) => {
        requireStripe();
        await state.beforeCreate?.();
        const session = {
          id: `cs_${state.created.length + 1}`,
          url: `https://checkout.stripe.com/c/pay/cs_${state.created.length + 1}`,
          mode: params.mode,
          status: "open",
          payment_status: "unpaid",
          amount_total: params.line_items[0].price_data.unit_amount,
          expires_at: params.expires_at ?? Math.floor(Date.now() / 1000) + 86_400,
          metadata: params.metadata,
          client_reference_id: params.client_reference_id,
        };
        state.sessions.set(session.id, session);
        state.created.push({ params, options, session });
        return { ...session };
      },
      retrieve: async (id) => {
        requireStripe();
        const session = state.sessions.get(id);
        if (!session) {
          throw Object.assign(new Error("No such session"), {
            code: "resource_missing",
          });
        }
        return { ...session };
      },
      expire: async (id) => {
        requireStripe();
        const session = state.sessions.get(id);
        if (session?.status !== "open") throw new Error("Session is not open");
        session.status = "expired";
        state.expired.push(id);
        return { ...session };
      },
    },
  };
};

state.context = {
  authenticated: true,
  tenantDbId: TENANT,
  role: "owner",
  userId: "user-1",
};

const stub = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const STUBS = {
  "server-only": stub("export {}"),
  stripe: stub("export default globalThis.__payHarness.Stripe"),
  "@/lib/supabase-admin": stub(
    "export const supabaseAdmin = globalThis.__payHarness.supabaseAdmin",
  ),
  // The real module, so every export and role rule stays in step with the app.
  // Only the two functions that need a signed-in request are replaced.
  "@/lib/tenant": stub(`
    export * from "${pathToFileURL(resolve(root, "src/lib/tenant.js")).href}";
    export const getAuthenticatedTenantContext = async () => globalThis.__payHarness.context;
    export const getSubscriptionBlockedResponse = () => null;
  `),
  "@/lib/email": stub(`
    export const logEmailAttempt = async () => {};
    export const normalizeRecipients = (list) => list.filter(Boolean);
    export const sendEmail = async (email) => {
      if (globalThis.__payHarness.emailDown) return { success: false, error: "email down" };
      globalThis.__payHarness.emails.push(email);
      return { success: true, provider: "fake" };
    };
  `),
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    // "./email.js" and "@/lib/email" are the same module, so both get the stub.
    const parent = context.parentURL?.startsWith("file:")
      ? dirname(fileURLToPath(context.parentURL))
      : root;
    const target = specifier.startsWith("@/")
      ? resolve(root, "src", specifier.slice(2))
      : specifier.startsWith(".")
        ? resolve(parent, specifier)
        : "";
    const alias = target.startsWith(resolve(root, "src"))
      ? `@/${relative(resolve(root, "src"), target).replaceAll("\\", "/").replace(/\.js$/, "")}`
      : specifier;
    if (STUBS[alias]) return { url: STUBS[alias], shortCircuit: true };
    if (specifier.startsWith("next/") && !specifier.endsWith(".js")) {
      return nextResolve(`${specifier}.js`, context);
    }
    if (alias.startsWith("@/")) {
      const base = target;
      const match = [`${base}.js`, `${base}.jsx`, resolve(base, "index.js"), base].find(
        (file) => existsSync(file) && statSync(file).isFile(),
      );
      if (match) return { url: pathToFileURL(match).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

/** Fresh $1,000 invoice for a contractor with Connect ready. */
export function resetHarness({ invoice = {}, company = {}, connect = true } = {}) {
  process.env.STRIPE_CONNECT_ENABLED = connect ? "true" : "false";
  state.sessions.clear();
  state.created.length = 0;
  state.expired.length = 0;
  state.emails.length = 0;
  state.stripeDown = false;
  state.beforeCreate = null;
  state.charges.clear();
  state.refunds.length = 0;
  state.disputes.length = 0;
  state.refundCalls.length = 0;
  state.refundKeys.clear();
  state.connectedBalance = Number.MAX_SAFE_INTEGER;
  state.transfers.clear();
  state.reversals.length = 0;
  state.reversalCalls.length = 0;
  state.reversalKeys.clear();
  state.reversalError = null;
  state.refundError = null;
  state.beforeChargeRead = null;
  state.emailDown = false;
  Object.assign(state.context, { tenantDbId: TENANT, role: "owner" });
  state.tables = {
    invoices: [
      {
        id: INVOICE_ID,
        tenant_id: TENANT,
        client_id: CLIENT_ID,
        job_id: null,
        invoice_number: "INV-1042",
        invoice_title: "Kitchen repaint",
        client_name: "Dana Private",
        client_email: "dana.private@example.com",
        client_phone: "3125550188",
        client_address: "9 Secret Street",
        items: [],
        amount: 1000,
        paid_amount: 0,
        balance_due: 1000,
        payments: [],
        status: "Sent",
        ...invoice,
      },
    ],
    clients: [{ id: CLIENT_ID, tenant_id: TENANT, name: "Dana Private" }],
    company_profiles: [
      {
        tenant_id: TENANT,
        company_name: "Rivera Painting",
        document_language: "es",
        stripe_connect_account_id: ACCOUNT,
        stripe_connect_charges_enabled: true,
        stripe_connect_payouts_enabled: true,
        ...company,
      },
    ],
    payments: [],
    profiles: [
      { id: "owner-1", tenant_id: TENANT, role: "owner" },
      { id: "worker-1", tenant_id: TENANT, role: "worker" },
    ],
  };
  return state;
}

export const getInvoice = () => state.tables.invoices[0];

export function addPayment(fields = {}) {
  const now = new Date().toISOString();
  const row = {
    id: randomUUID(),
    tenant_id: TENANT,
    contractor_id: TENANT,
    invoice_id: INVOICE_ID,
    amount: 400,
    provider: "manual",
    status: "paid",
    metadata: {},
    created_at: now,
    updated_at: now,
    completed_at: now,
    ...fields,
  };
  state.tables.payments.push(row);
  return row;
}

/** The card was charged. The checkout webhook may still be on its way. */
export function chargeSession(session) {
  session.payment_intent ||= session.id.replace("cs_", "pi_");
  const id = session.id.replace("cs_", "ch_");
  if (!state.charges.has(id)) {
    const transfer = session.id.replace("cs_", "tr_");
    // Stripe transfers the full charge and then collects the application fee.
    state.transfers.set(transfer, {
      id: transfer,
      object: "transfer",
      amount: session.amount_total,
      amount_reversed: 0,
      currency: "usd",
      destination: ACCOUNT,
      source_transaction: id,
    });
    state.charges.set(id, {
      id,
      object: "charge",
      amount: session.amount_total,
      payment_intent: session.payment_intent,
      transfer,
      application_fee_amount: Number(session.metadata.applicationFeeCents || 0),
      invoice: null,
    });
  }
  return id;
}

export function addRefund(charge, amount, fields = {}) {
  const refund = {
    id: `re_${state.refunds.length + 1}`,
    object: "refund",
    charge,
    amount,
    status: "succeeded",
    metadata: {},
    ...fields,
  };
  state.refunds.push(refund);
  return refund;
}

/** Money that went from the contractor back to FieldBase. */
export function addReversal(charge, amount, fields = {}) {
  const transfer = state.transfers.get(state.charges.get(charge).transfer);
  const reversal = {
    id: `trr_${state.reversals.length + 1}`,
    object: "transfer_reversal",
    transfer: transfer.id,
    amount,
    metadata: {},
    source_refund: null,
    ...fields,
  };
  state.reversals.push(reversal);
  transfer.amount_reversed += amount;
  state.connectedBalance -= amount;
  return reversal;
}

export function addDispute(charge, fields = {}) {
  const dispute = {
    id: `dp_${state.disputes.length + 1}`,
    object: "dispute",
    charge,
    amount: state.charges.get(charge).amount,
    status: "needs_response",
    reason: "fraudulent",
    evidence_details: { due_by: 1_800_000_000 },
    ...fields,
  };
  state.disputes.push(dispute);
  return dispute;
}

/** What Stripe does when the client pays: the session completes, then a webhook. */
export function completeSession(sessionId) {
  const session = state.sessions.get(sessionId);
  session.status = "complete";
  session.payment_status = "paid";
  chargeSession(session);
  return webhookEvent("checkout.session.completed", session);
}

export function webhookEvent(type, session) {
  return {
    id: `evt_${randomUUID()}`,
    type,
    created: Math.floor(Date.now() / 1000),
    data: { object: { ...session } },
  };
}

export const request = (path = "/", init) =>
  new Request(`http://localhost:3000${path}`, init);
