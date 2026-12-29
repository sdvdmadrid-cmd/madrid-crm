import assert from "node:assert/strict";
import { describe, it, before, after } from "node:test";
import pg from "pg";
import { randomUUID } from "node:crypto";
import {
  decideStripeStatusTransition,
} from "../../src/lib/stripe-financial-integrity-core.js";
import { readFileSync } from "node:fs";
import path from "node:path";

const DATABASE_URL =
  process.env.FIELDBASE_LOCAL_DATABASE_URL ||
  "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

const root = process.cwd();
function read(rel) {
  return readFileSync(path.join(root, rel), "utf8");
}

describe("Phase C local reliability suite", () => {
  /** @type {pg.Client | null} */
  let client = null;
  let available = false;
  const cleanup = {
    payments: [],
    txns: [],
    bills: [],
    effects: [],
    tenants: [],
  };

  before(async () => {
    client = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 3000 });
    try {
      await client.connect();
      const check = await client.query(
        `select 1 from pg_proc where proname = 'reserve_subscription_provision'
         union all
         select 1 from pg_proc where proname = 'enqueue_bill_payment_side_effects'
         union all
         select 1 from pg_indexes where indexname = 'bills_one_recurring_occurrence_idx'`,
      );
      available = check.rowCount >= 3;
    } catch {
      available = false;
    }
  });

  after(async () => {
    if (!client) return;
    try {
      if (available) {
        if (cleanup.effects.length) {
          await client.query(
            `delete from public.bill_payment_side_effects where id = any($1::uuid[])`,
            [cleanup.effects],
          );
        }
        if (cleanup.txns.length) {
          await client.query(
            `delete from public.bill_payment_transactions where id = any($1::uuid[])`,
            [cleanup.txns],
          );
        }
        if (cleanup.bills.length) {
          await client.query(`delete from public.bills where id = any($1::uuid[])`, [
            cleanup.bills,
          ]);
        }
        if (cleanup.payments.length) {
          await client.query(`delete from public.payments where id = any($1::uuid[])`, [
            cleanup.payments,
          ]);
        }
        if (cleanup.tenants.length) {
          await client.query(
            `delete from public.subscription_provision_locks where tenant_id = any($1::uuid[])`,
            [cleanup.tenants],
          );
        }
        await client.query(
          `delete from public.stripe_webhook_events where id like 'evt_phase_c_%'`,
        );
      }
    } catch {
      // best effort
    }
    await client.end().catch(() => {});
  });

  it("source guards cover side effects, recurring index, and provision locks", () => {
    const webhook = read("src/lib/stripe-webhook-processing.js");
    const side = read("src/lib/bill-payment-side-effects.js");
    const payments = read("src/lib/stripe-payments.js");
    const sql = read(
      "supabase/migrations/20261211220000_phase_c_side_effects_recurring_provision.sql",
    );

    assert.match(webhook, /enqueueBillPaymentSideEffects/);
    assert.match(webhook, /processBillPaymentSideEffectsForTransaction/);
    assert.doesNotMatch(webhook, /await createNotification\(\{[\s\S]*bill_payment_success/);
    assert.match(side, /list_recoverable_bill_payment_side_effects/);
    assert.match(payments, /reserveSubscriptionProvision/);
    assert.match(payments, /idempotencyKey: reservation\.stripeIdempotencyKey/);
    assert.match(payments, /attachSubscriptionProvisionObject/);
    assert.match(sql, /bills_one_recurring_occurrence_idx/);
    assert.match(sql, /subscription_provision_locks/);
    assert.match(sql, /bill_payment_side_effects/);
  });

  it("duplicate / out-of-order / refund transition rules", () => {
    assert.equal(
      decideStripeStatusTransition({
        currentStatus: "paid",
        nextStatus: "failed",
        storedEventCreated: 200,
        incomingEventCreated: 100,
      }).decision,
      "stale",
    );
    assert.equal(
      decideStripeStatusTransition({
        currentStatus: "paid",
        nextStatus: "processing",
        storedEventCreated: 200,
        incomingEventCreated: 300,
      }).reason,
      "paid_sticky",
    );
    assert.equal(
      decideStripeStatusTransition({
        currentStatus: "paid",
        nextStatus: "refunded",
        storedEventCreated: 200,
        incomingEventCreated: 300,
      }).decision,
      "apply",
    );
    assert.equal(
      decideStripeStatusTransition({
        currentStatus: "refunded",
        nextStatus: "disputed",
        storedEventCreated: 300,
        incomingEventCreated: 400,
      }).decision,
      "apply",
    );
  });

  it("skips DB cases when Phase C RPCs unavailable", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }
    assert.equal(available, true);
  });

  it("webhook crash recovery remains discoverable without Stripe redelivery", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }
    const id = `evt_phase_c_crash_${randomUUID().slice(0, 8)}`;
    const payload = { id, type: "invoice.paid", object: "event", data: { object: {} } };
    const claim = await client.query(
      `select public.claim_stripe_webhook_event($1,'invoice.paid','holder_a',120,$2::jsonb) as r`,
      [id, JSON.stringify(payload)],
    );
    assert.equal(claim.rows[0].r.status, "claimed");
    await client.query(
      `update public.stripe_webhook_events
       set claim_expires_at = timezone('utc', now()) - interval '1 second'
       where id = $1`,
      [id],
    );
    const listed = await client.query(
      `select public.list_recoverable_stripe_webhook_events(25,25) as r`,
    );
    assert.ok((listed.rows[0].r.items || []).some((row) => row.id === id));
    const reclaim = await client.query(
      `select public.claim_stripe_webhook_event($1,'invoice.paid','holder_b',120,$2::jsonb) as r`,
      [id, JSON.stringify(payload)],
    );
    assert.equal(reclaim.rows[0].r.status, "claimed");
    await client.query(`select public.complete_stripe_webhook_event($1,'holder_b',true)`, [id]);
  });

  it("payment apply is atomic for stale/refund fencing", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }
    const invoice = await client.query(
      `select id, tenant_id from public.invoices order by created_at desc nulls last limit 1`,
    );
    if (!invoice.rowCount) return;

    const paymentId = randomUUID();
    cleanup.payments.push(paymentId);
    await client.query(
      `insert into public.payments (
         id, tenant_id, contractor_id, invoice_id, amount, currency, provider, status, checkout_url
       ) values ($1,$2,$2,$3,25,'usd','stripe','pending','')`,
      [paymentId, invoice.rows[0].tenant_id, invoice.rows[0].id],
    );

    const paid = await client.query(
      `select public.apply_payment_status_from_stripe(
         $1::uuid,$2::uuid,'paid','evt_c_pay_1',1000,'cs_c','pi_c',null
       ) as r`,
      [paymentId, invoice.rows[0].tenant_id],
    );
    assert.equal(paid.rows[0].r.status, "applied");

    const stale = await client.query(
      `select public.apply_payment_status_from_stripe(
         $1::uuid,$2::uuid,'failed','evt_c_pay_old',900,'cs_c','pi_c',null
       ) as r`,
      [paymentId, invoice.rows[0].tenant_id],
    );
    assert.equal(stale.rows[0].r.status, "stale");

    const refund = await client.query(
      `select public.apply_payment_status_from_stripe(
         $1::uuid,$2::uuid,'refunded','evt_c_pay_2',1100,'cs_c','pi_c',null
       ) as r`,
      [paymentId, invoice.rows[0].tenant_id],
    );
    assert.equal(refund.rows[0].r.status, "applied");
  });

  it("recurring unique index prevents duplicate occurrence inserts", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }
    const tenantId = randomUUID();
    cleanup.tenants.push(tenantId);
    // bills require user_id? check schema
    const cols = await client.query(
      `select column_name, is_nullable from information_schema.columns
       where table_schema='public' and table_name='bills'
         and column_name in ('user_id','amount_due','currency','status','source')`,
    );
    const required = Object.fromEntries(cols.rows.map((r) => [r.column_name, r.is_nullable]));

    const billA = randomUUID();
    const billB = randomUUID();
    cleanup.bills.push(billA, billB);
    const userId = randomUUID();

    await client.query(
      `insert into public.bills (
         id, tenant_id, user_id, provider_name, account_label, amount_due, currency,
         due_date, status, source, is_recurring, frequency
       ) values (
         $1,$2,$3,'Acme Water','acct',10,'usd','2030-01-15','open','recurring',true,'monthly'
       )`,
      [billA, tenantId, userId],
    );

    let duplicateBlocked = false;
    try {
      await client.query(
        `insert into public.bills (
           id, tenant_id, user_id, provider_name, account_label, amount_due, currency,
           due_date, status, source, is_recurring, frequency
         ) values (
           $1,$2,$3,'Acme Water','acct',10,'usd','2030-01-15','open','recurring',true,'monthly'
         )`,
        [billB, tenantId, userId],
      );
    } catch (error) {
      duplicateBlocked = String(error.message || "").includes("bills_one_recurring_occurrence_idx")
        || String(error.code) === "23505";
    }
    assert.equal(duplicateBlocked, true);
    void required;
  });

  it("subscription provision locks serialize concurrent create/checkout", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }
    const tenantId = randomUUID();
    const planId = randomUUID();
    cleanup.tenants.push(tenantId);

    // plan_id is uuid but not FK-required on locks
    const first = await client.query(
      `select public.reserve_subscription_provision($1::uuid,$2::uuid,'checkout','holder_1',1800) as r`,
      [tenantId, planId],
    );
    assert.equal(first.rows[0].r.status, "reserved");
    assert.ok(first.rows[0].r.stripe_idempotency_key);

    const second = await client.query(
      `select public.reserve_subscription_provision($1::uuid,$2::uuid,'checkout','holder_2',1800) as r`,
      [tenantId, planId],
    );
    assert.equal(second.rows[0].r.status, "busy");

    await client.query(
      `select public.attach_subscription_provision_object($1::uuid,'holder_1','cs_test_phase_c',1800)`,
      [tenantId],
    );

    const stillBusy = await client.query(
      `select public.reserve_subscription_provision($1::uuid,$2::uuid,'create','holder_3',1800) as r`,
      [tenantId, planId],
    );
    assert.equal(stillBusy.rows[0].r.status, "busy");
  });

  it("bill payment side effects enqueue once and survive crash-before-process", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }

    const bill = await client.query(
      `select id, tenant_id, user_id from public.bills order by created_at desc nulls last limit 1`,
    );
    if (!bill.rowCount) {
      // create a minimal bill if none exist
      const tenantId = randomUUID();
      const userId = randomUUID();
      const billId = randomUUID();
      cleanup.tenants.push(tenantId);
      cleanup.bills.push(billId);
      await client.query(
        `insert into public.bills (
           id, tenant_id, user_id, provider_name, account_label, amount_due, currency,
           due_date, status, source, is_recurring, frequency
         ) values ($1,$2,$3,'Utility','main',5,'usd','2030-02-01','open','manual',false,null)`,
        [billId, tenantId, userId],
      );
      bill.rows = [{ id: billId, tenant_id: tenantId, user_id: userId }];
      bill.rowCount = 1;
    }

    const txnId = randomUUID();
    cleanup.txns.push(txnId);
    await client.query(
      `insert into public.bill_payment_transactions (
         id, tenant_id, user_id, bill_id, amount, currency, status, source
       ) values ($1,$2,$3,$4,5,'usd','processing','manual')`,
      [
        txnId,
        bill.rows[0].tenant_id,
        bill.rows[0].user_id,
        bill.rows[0].id,
      ],
    );

    const enq1 = await client.query(
      `select public.enqueue_bill_payment_side_effects(
         $1::uuid,$2::uuid,'paid', jsonb_build_object('transactionId',$1::text,'billId',$3::text)
       ) as r`,
      [txnId, bill.rows[0].tenant_id, bill.rows[0].id],
    );
    assert.equal(enq1.rows[0].r.status, "ok");

    const enq2 = await client.query(
      `select public.enqueue_bill_payment_side_effects(
         $1::uuid,$2::uuid,'paid','{}'::jsonb
       ) as r`,
      [txnId, bill.rows[0].tenant_id],
    );
    assert.equal(enq2.rows[0].r.status, "ok");
    assert.equal(Number(enq2.rows[0].r.inserted), 0);

    const rows = await client.query(
      `select id, effect_type, status from public.bill_payment_side_effects where transaction_id = $1`,
      [txnId],
    );
    assert.equal(rows.rowCount, 2);
    for (const row of rows.rows) cleanup.effects.push(row.id);

    const listed = await client.query(
      `select public.list_recoverable_bill_payment_side_effects(25,25) as r`,
    );
    const recoverable = (listed.rows[0].r.items || []).filter(
      (row) => row.transaction_id === txnId,
    );
    assert.equal(recoverable.length, 2);

    const claim = await client.query(
      `select public.claim_bill_payment_side_effect($1::uuid,'sfx_holder',120) as r`,
      [recoverable[0].id],
    );
    assert.equal(claim.rows[0].r.status, "claimed");
    const busy = await client.query(
      `select public.claim_bill_payment_side_effect($1::uuid,'other',120) as r`,
      [recoverable[0].id],
    );
    assert.equal(busy.rows[0].r.status, "busy");
    await client.query(
      `select public.complete_bill_payment_side_effect($1::uuid,'sfx_holder')`,
      [recoverable[0].id],
    );
    const again = await client.query(
      `select public.claim_bill_payment_side_effect($1::uuid,'sfx_holder',120) as r`,
      [recoverable[0].id],
    );
    assert.equal(again.rows[0].r.status, "already_completed");
  });

  it("RPC permissions remain service_role-only for Phase C functions", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }
    const perms = await client.query(
      `select
         has_function_privilege('anon','public.reserve_subscription_provision(uuid,uuid,text,text,integer)','EXECUTE') as anon_reserve,
         has_function_privilege('authenticated','public.enqueue_bill_payment_side_effects(uuid,uuid,text,jsonb)','EXECUTE') as auth_enqueue,
         has_function_privilege('service_role','public.reserve_subscription_provision(uuid,uuid,text,text,integer)','EXECUTE') as service_reserve,
         has_function_privilege('service_role','public.list_recoverable_bill_payment_side_effects(integer,integer)','EXECUTE') as service_list`,
    );
    assert.equal(perms.rows[0].anon_reserve, false);
    assert.equal(perms.rows[0].auth_enqueue, false);
    assert.equal(perms.rows[0].service_reserve, true);
    assert.equal(perms.rows[0].service_list, true);

    const rls = await client.query(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public'
         and c.relname in ('bill_payment_side_effects','subscription_provision_locks')
       order by 1`,
    );
    assert.equal(rls.rowCount, 2);
    for (const row of rls.rows) {
      assert.equal(row.relrowsecurity, true);
      assert.equal(row.relforcerowsecurity, true);
    }
  });

  it("tenant isolation: provision lock is per tenant_id primary key", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }
    const t1 = randomUUID();
    const t2 = randomUUID();
    cleanup.tenants.push(t1, t2);
    const plan = randomUUID();
    const a = await client.query(
      `select public.reserve_subscription_provision($1::uuid,$2::uuid,'create','h1',600) as r`,
      [t1, plan],
    );
    const b = await client.query(
      `select public.reserve_subscription_provision($1::uuid,$2::uuid,'create','h2',600) as r`,
      [t2, plan],
    );
    assert.equal(a.rows[0].r.status, "reserved");
    assert.equal(b.rows[0].r.status, "reserved");
    assert.notEqual(
      a.rows[0].r.stripe_idempotency_key,
      b.rows[0].r.stripe_idempotency_key,
    );
  });
});
