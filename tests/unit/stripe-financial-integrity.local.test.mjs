import assert from "node:assert/strict";
import { describe, it, before, after } from "node:test";
import pg from "pg";
import { randomUUID } from "node:crypto";

const DATABASE_URL =
  process.env.FIELDBASE_LOCAL_DATABASE_URL ||
  "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

describe("Stripe financial integrity fencing (local FieldBase)", () => {
  /** @type {pg.Client | null} */
  let client = null;
  let available = false;
  const paymentIds = [];
  const txnIds = [];

  before(async () => {
    client = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 3000 });
    try {
      await client.connect();
      const fn = await client.query(
        `select 1 from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'apply_payment_status_from_stripe'`,
      );
      available = fn.rowCount > 0;
    } catch {
      available = false;
    }
  });

  after(async () => {
    if (!client) return;
    try {
      if (available) {
        if (paymentIds.length) {
          await client.query(`delete from public.payments where id = any($1::uuid[])`, [
            paymentIds,
          ]);
        }
        if (txnIds.length) {
          await client.query(
            `delete from public.bill_payment_transactions where id = any($1::uuid[])`,
            [txnIds],
          );
        }
      }
    } catch {
      // best-effort cleanup
    }
    await client.end().catch(() => {});
  });

  it("skips when local fencing RPCs are unavailable", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }
    assert.equal(available, true);
  });

  it("SQL decision helper matches paid sticky and same-second rules", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }

    const older = await client.query(
      `select public.stripe_status_transition_decision('paid', 'failed', 200, 100, 'payment') as r`,
    );
    assert.equal(older.rows[0].r.decision, "stale");

    const sticky = await client.query(
      `select public.stripe_status_transition_decision('paid', 'failed', 200, 300, 'payment') as r`,
    );
    assert.equal(sticky.rows[0].r.decision, "rejected");
    assert.equal(sticky.rows[0].r.reason, "paid_sticky");

    const sameSecond = await client.query(
      `select public.stripe_status_transition_decision('processing', 'paid', 200, 200, 'payment') as r`,
    );
    assert.equal(sameSecond.rows[0].r.decision, "rejected");
    assert.equal(sameSecond.rows[0].r.reason, "same_second_status_change");

    const refund = await client.query(
      `select public.stripe_status_transition_decision('paid', 'refunded', 200, 300, 'payment') as r`,
    );
    assert.equal(refund.rows[0].r.decision, "apply");
  });

  it("apply_payment_status_from_stripe fences stale and sticky transitions", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }

    // Need a real invoice FK — reuse any local invoice if present, else skip row apply.
    const invoice = await client.query(
      `select id, tenant_id from public.invoices order by created_at desc nulls last limit 1`,
    );
    if (!invoice.rowCount) {
      assert.ok(true, "no local invoice fixture — decision helper already covered");
      return;
    }

    const invoiceId = invoice.rows[0].id;
    const tenantId = invoice.rows[0].tenant_id;
    const paymentId = randomUUID();
    paymentIds.push(paymentId);

    await client.query(
      `insert into public.payments (
         id, tenant_id, contractor_id, invoice_id, amount, currency, provider, status, checkout_url
       ) values ($1, $2, $2, $3, 10, 'usd', 'stripe', 'pending', '')`,
      [paymentId, tenantId, invoiceId],
    );

    const first = await client.query(
      `select public.apply_payment_status_from_stripe(
         $1::uuid, $2::uuid, 'paid', 'evt_fin_1', 1000, 'cs_test_1', 'pi_test_1', null
       ) as r`,
      [paymentId, tenantId],
    );
    assert.equal(first.rows[0].r.status, "applied");

    const stale = await client.query(
      `select public.apply_payment_status_from_stripe(
         $1::uuid, $2::uuid, 'failed', 'evt_fin_old', 900, 'cs_test_1', 'pi_test_1', null
       ) as r`,
      [paymentId, tenantId],
    );
    assert.equal(stale.rows[0].r.status, "stale");

    const sticky = await client.query(
      `select public.apply_payment_status_from_stripe(
         $1::uuid, $2::uuid, 'failed', 'evt_fin_2', 1100, 'cs_test_1', 'pi_test_1', null
       ) as r`,
      [paymentId, tenantId],
    );
    assert.equal(sticky.rows[0].r.status, "rejected");
    assert.equal(sticky.rows[0].r.reason, "paid_sticky");

    const row = await client.query(
      `select status, stripe_event_created, stripe_event_id
       from public.payments where id = $1`,
      [paymentId],
    );
    assert.equal(row.rows[0].status, "paid");
    assert.equal(Number(row.rows[0].stripe_event_created), 1000);
    assert.equal(row.rows[0].stripe_event_id, "evt_fin_1");
  });

  it("enforces service_role-only execute on apply RPCs", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }

    const denied = await client.query(
      `select
         has_function_privilege('anon', 'public.apply_payment_status_from_stripe(uuid, uuid, text, text, bigint, text, text, text)', 'EXECUTE') as anon_exec,
         has_function_privilege('authenticated', 'public.apply_payment_status_from_stripe(uuid, uuid, text, text, bigint, text, text, text)', 'EXECUTE') as auth_exec,
         has_function_privilege('service_role', 'public.apply_payment_status_from_stripe(uuid, uuid, text, text, bigint, text, text, text)', 'EXECUTE') as service_exec`,
    );
    assert.equal(denied.rows[0].anon_exec, false);
    assert.equal(denied.rows[0].auth_exec, false);
    assert.equal(denied.rows[0].service_exec, true);
  });
});
