import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { TRANSITIONS } from "../../src/lib/vendor-payments/states.js";

import { existsSync } from "node:fs";

const heldPath =
  "C:/Users/sdvdm/madrid-app-local-backups/2026-12-11/held-migration/20261211120000_vendor_payment_ledger.sql";
const repoPath = "supabase/migrations/20261211120000_vendor_payment_ledger.sql";
const sqlPath = existsSync(heldPath) ? heldPath : repoPath;
const sql = readFileSync(sqlPath, "utf8");

describe("vendor payment ledger migration draft", () => {
  it("encodes every allowed transition from the JavaScript state machine", () => {
    const pairs = [];
    for (const [fromStatus, actions] of Object.entries(TRANSITIONS)) {
      for (const [action, toStatus] of Object.entries(actions)) {
        pairs.push(
          `when v_existing_status = '${fromStatus}' and v_action = '${action}' then '${toStatus}'`,
        );
      }
    }
    assert.equal(pairs.length, 17);
    for (const pair of pairs) {
      assert.equal(sql.includes(pair), true, pair);
    }
    assert.equal(
      sql.includes("when v_existing_status = 'created' and v_action = 'provider_completed'"),
      false,
    );
    assert.equal(
      sql.includes("when v_existing_status = 'completed' and v_action = 'provider_completed'"),
      false,
    );
    assert.equal(
      sql.includes("when v_existing_status = 'reversed' and v_action = 'provider_reversed'"),
      false,
    );
    assert.match(sql, /VENDOR_PAYMENT:INVALID_TRANSITION:/);
    assert.match(sql, /VENDOR_PAYMENT:DUPLICATE_SUBMISSION:/);
  });

  it("writes completion, reversal, and reconciliation timestamps once", () => {
    assert.match(
      sql,
      /completed_at = case when v_action = 'provider_completed' and r\.completed_at is null then v_occurred else r\.completed_at end/,
    );
    assert.match(
      sql,
      /reversed_at = case when v_action = 'provider_reversed' and r\.reversed_at is null then v_occurred else r\.reversed_at end/,
    );
    assert.match(
      sql,
      /when v_action = 'reconcile' and v_recon = 'reconciled' and r\.reconciled_at is null then v_occurred/,
    );
    assert.match(sql, /when v_action = 'provider_reversed' then null/);
    assert.equal(sql.includes("completed_at = case when v_status = 'completed'"), false);
    assert.equal(sql.includes("reversed_at = case when v_status = 'reversed'"), false);
    assert.match(sql, /idempotentReplay', true/);
  });

  it("keeps the draft limited to the new ledger and the writer role", () => {
    const lowered = sql.toLowerCase();
    assert.equal(lowered.includes("alter table public.bills"), false);
    assert.equal(lowered.includes("alter table public.vendors"), false);
    assert.equal(lowered.includes("drop policy"), false);
    assert.equal(lowered.includes("row_security"), false);
    assert.match(lowered, /nobypassrls/);
    assert.equal((lowered.match(/force row level security/g) || []).length, 3);
    assert.match(lowered, /grant vendor_payment_writer to current_user/);
    assert.match(lowered, /revoke create on schema public from vendor_payment_writer/);
    assert.match(lowered, /grant execute on function public\.vendor_payment_apply\(uuid, uuid, jsonb\) to service_role/);
    assert.match(lowered, /owner to vendor_payment_writer/);
  });
});
