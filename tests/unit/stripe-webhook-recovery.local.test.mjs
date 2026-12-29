import assert from "node:assert/strict";
import { describe, it, before, after } from "node:test";
import pg from "pg";

const DATABASE_URL =
  process.env.FIELDBASE_LOCAL_DATABASE_URL ||
  "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

const PREFIX = `evt_recovery_test_${Date.now().toString(36)}_`;

function eventPayload(id, type = "invoice.paid") {
  return {
    id,
    type,
    object: "event",
    data: { object: { id: `obj_${id}`, object: "invoice" } },
  };
}

describe("Stripe webhook durable recovery (local FieldBase)", () => {
  /** @type {pg.Client | null} */
  let client = null;
  let available = false;

  before(async () => {
    client = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 3000 });
    try {
      await client.connect();
      const fn = await client.query(
        `select 1
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname = 'list_recoverable_stripe_webhook_events'`,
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
        await client.query(`delete from public.stripe_webhook_events where id like $1`, [
          `${PREFIX}%`,
        ]);
      }
    } catch {
      // cleanup best-effort
    }
    await client.end().catch(() => {});
  });

  it("skips when local recovery RPCs are unavailable", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }
    assert.equal(available, true);
  });

  it("persists payload before ack and recovers after simulated crash past HTTP 200", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }

    const id = `${PREFIX}crash`;
    const payload = eventPayload(id);
    const holderA = "holder_crash_a";

    const claim = await client.query(
      `select public.claim_stripe_webhook_event($1, $2, $3, 120, $4::jsonb) as result`,
      [id, payload.type, holderA, JSON.stringify(payload)],
    );
    assert.equal(claim.rows[0].result.status, "claimed");
    assert.equal(claim.rows[0].result.attempt_count, 1);

    const stored = await client.query(
      `select claim_state, db_applied, processed_at, payload->>'id' as payload_id, attempt_count
       from public.stripe_webhook_events where id = $1`,
      [id],
    );
    assert.equal(stored.rows[0].claim_state, "processing");
    assert.equal(stored.rows[0].db_applied, false);
    assert.equal(stored.rows[0].processed_at, null);
    assert.equal(stored.rows[0].payload_id, id);

    // Simulate process death after HTTP 200: lease still active → not recoverable yet.
    let listed = await client.query(
      `select public.list_recoverable_stripe_webhook_events(25, 25) as result`,
    );
    const activeItems = (listed.rows[0].result.items || []).filter((row) => row.id === id);
    assert.equal(activeItems.length, 0);

    // Expire lease (crash left claim abandoned).
    await client.query(
      `update public.stripe_webhook_events
       set claim_expires_at = timezone('utc', now()) - interval '1 second'
       where id = $1`,
      [id],
    );

    listed = await client.query(
      `select public.list_recoverable_stripe_webhook_events(25, 25) as result`,
    );
    const expiredItems = (listed.rows[0].result.items || []).filter((row) => row.id === id);
    assert.equal(expiredItems.length, 1);
    assert.equal(expiredItems[0].payload.id, id);

    const holderB = "holder_crash_b";
    const reclaim = await client.query(
      `select public.claim_stripe_webhook_event($1, $2, $3, 120, $4::jsonb) as result`,
      [id, payload.type, holderB, JSON.stringify(payload)],
    );
    assert.equal(reclaim.rows[0].result.status, "claimed");
    assert.equal(reclaim.rows[0].result.reclaimed, true);
    assert.ok(reclaim.rows[0].result.attempt_count >= 2);

    const complete = await client.query(
      `select public.complete_stripe_webhook_event($1, $2, true) as result`,
      [id, holderB],
    );
    assert.equal(complete.rows[0].result.status, "completed");

    const after = await client.query(
      `select claim_state, db_applied, processed_at is not null as has_processed
       from public.stripe_webhook_events where id = $1`,
      [id],
    );
    assert.equal(after.rows[0].claim_state, "completed");
    assert.equal(after.rows[0].db_applied, true);
    assert.equal(after.rows[0].has_processed, true);
  });

  it("blocks overlapping dispatchers and preserves completed state", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }

    const id = `${PREFIX}overlap`;
    const payload = eventPayload(id, "customer.subscription.updated");
    const holderA = "holder_overlap_a";
    const holderB = "holder_overlap_b";

    const first = await client.query(
      `select public.claim_stripe_webhook_event($1, $2, $3, 300, $4::jsonb) as result`,
      [id, payload.type, holderA, JSON.stringify(payload)],
    );
    assert.equal(first.rows[0].result.status, "claimed");

    const second = await client.query(
      `select public.claim_stripe_webhook_event($1, $2, $3, 300, $4::jsonb) as result`,
      [id, payload.type, holderB, JSON.stringify(payload)],
    );
    assert.equal(second.rows[0].result.status, "busy");

    await client.query(`select public.complete_stripe_webhook_event($1, $2, true)`, [
      id,
      holderA,
    ]);

    const reopen = await client.query(
      `select public.claim_stripe_webhook_event($1, $2, $3, 120, $4::jsonb) as result`,
      [id, payload.type, holderB, JSON.stringify(payload)],
    );
    assert.equal(reopen.rows[0].result.status, "already_completed");

    const fail = await client.query(
      `select public.fail_stripe_webhook_event($1, $2, $3) as result`,
      [id, holderA, "should_not_reset"],
    );
    assert.equal(fail.rows[0].result.status, "already_completed");

    const row = await client.query(
      `select claim_state, db_applied from public.stripe_webhook_events where id = $1`,
      [id],
    );
    assert.equal(row.rows[0].claim_state, "completed");
    assert.equal(row.rows[0].db_applied, true);
  });

  it("handles duplicate deliveries and durable fail/retry with last_error", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }

    const id = `${PREFIX}dup`;
    const payload = eventPayload(id, "payment_intent.succeeded");
    const holderA = "holder_dup_a";
    const holderB = "holder_dup_b";

    await client.query(
      `select public.claim_stripe_webhook_event($1, $2, $3, 120, $4::jsonb)`,
      [id, payload.type, holderA, JSON.stringify(payload)],
    );

    const fail = await client.query(
      `select public.fail_stripe_webhook_event($1, $2, $3) as result`,
      [id, holderA, "simulated_handler_error"],
    );
    assert.equal(fail.rows[0].result.status, "failed");

    const row = await client.query(
      `select claim_state, last_error, db_applied from public.stripe_webhook_events where id = $1`,
      [id],
    );
    assert.equal(row.rows[0].claim_state, "failed");
    assert.equal(row.rows[0].last_error, "simulated_handler_error");
    assert.equal(row.rows[0].db_applied, false);

    const listed = await client.query(
      `select public.list_recoverable_stripe_webhook_events(25, 25) as result`,
    );
    assert.ok((listed.rows[0].result.items || []).some((item) => item.id === id));

    const reclaim = await client.query(
      `select public.claim_stripe_webhook_event($1, $2, $3, 120, null) as result`,
      [id, payload.type, holderB],
    );
    assert.equal(reclaim.rows[0].result.status, "claimed");

    // Payload must remain after reclaim with null p_payload.
    const kept = await client.query(
      `select payload->>'id' as payload_id from public.stripe_webhook_events where id = $1`,
      [id],
    );
    assert.equal(kept.rows[0].payload_id, id);

    await client.query(`select public.complete_stripe_webhook_event($1, $2, true)`, [
      id,
      holderB,
    ]);

    const dup = await client.query(
      `select public.claim_stripe_webhook_event($1, $2, $3, 120, $4::jsonb) as result`,
      [id, payload.type, "holder_dup_c", JSON.stringify(payload)],
    );
    assert.equal(dup.rows[0].result.status, "already_completed");
  });

  it("enforces RPC ownership, SECURITY DEFINER, search_path, and service_role-only execute", async (t) => {
    if (!available) {
      t.skip("local FieldBase Postgres is not available");
      return;
    }

    const meta = await client.query(
      `select p.proname,
              pg_get_userbyid(p.proowner) as owner,
              p.prosecdef as security_definer,
              p.proconfig
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in (
           'claim_stripe_webhook_event',
           'complete_stripe_webhook_event',
           'fail_stripe_webhook_event',
           'list_recoverable_stripe_webhook_events'
         )
       order by 1`,
    );
    assert.ok(meta.rowCount >= 4);
    for (const row of meta.rows) {
      assert.equal(row.owner, "postgres");
      assert.equal(row.security_definer, true);
      assert.ok(
        Array.isArray(row.proconfig) &&
          row.proconfig.some((cfg) => String(cfg).includes("search_path=public")),
      );
    }

    const grants = await client.query(
      `select routine_name, grantee, privilege_type
       from information_schema.routine_privileges
       where routine_schema = 'public'
         and routine_name in (
           'claim_stripe_webhook_event',
           'complete_stripe_webhook_event',
           'fail_stripe_webhook_event',
           'list_recoverable_stripe_webhook_events'
         )
       order by 1, 2`,
    );
    const byFn = new Map();
    for (const row of grants.rows) {
      if (!byFn.has(row.routine_name)) byFn.set(row.routine_name, new Set());
      byFn.get(row.routine_name).add(row.grantee);
    }
    for (const name of byFn.keys()) {
      assert.ok(byFn.get(name).has("service_role"), `${name} missing service_role`);
      assert.equal(byFn.get(name).has("anon"), false, `${name} granted to anon`);
      assert.equal(
        byFn.get(name).has("authenticated"),
        false,
        `${name} granted to authenticated`,
      );
    }

    const denied = await client.query(
      `select has_function_privilege('anon', 'public.list_recoverable_stripe_webhook_events(integer, integer)', 'EXECUTE') as anon_exec,
              has_function_privilege('authenticated', 'public.list_recoverable_stripe_webhook_events(integer, integer)', 'EXECUTE') as auth_exec,
              has_function_privilege('service_role', 'public.list_recoverable_stripe_webhook_events(integer, integer)', 'EXECUTE') as service_exec`,
    );
    assert.equal(denied.rows[0].anon_exec, false);
    assert.equal(denied.rows[0].auth_exec, false);
    assert.equal(denied.rows[0].service_exec, true);
  });
});
