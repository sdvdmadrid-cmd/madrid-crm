import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const migration = readFileSync(
  path.join(process.cwd(), "supabase/migrations/20261220120000_cad_rls_tenant_repair.sql"),
  "utf8",
);

function functionBody(name) {
  const start = migration.indexOf(`function public.${name}(`);
  assert.ok(start > 0, `${name} should be defined`);
  const end = migration.indexOf("$$;", start);
  return migration.slice(start, end);
}

test("tenant helpers are security definer with a locked search path", () => {
  for (const name of [
    "current_profile_tenant_id",
    "current_profile_role",
    "is_admin_profile",
    "can_access_tenant",
    "cad_can_access_tenant",
  ]) {
    const body = functionBody(name);
    assert.match(body, /security definer/);
    assert.match(body, /set search_path = pg_catalog, public/);
    assert.doesNotMatch(body, /user_metadata/);
  }
});

test("CAD tenant helper does not grant a super-admin JWT bypass", () => {
  const body = functionBody("cad_can_access_tenant");
  assert.match(body, /current_profile_tenant_id/);
  assert.doesNotMatch(body, /super_admin/);
});

test("CAD policies are tenant-scoped and split by command", () => {
  assert.match(migration, /create policy cad_drawings_select/);
  assert.match(migration, /create policy cad_revisions_select/);
  assert.match(migration, /create policy cad_takeoffs_select/);
  assert.match(migration, /cad_can_access_tenant\(tenant_id\)/);
  assert.doesNotMatch(migration, /create policy cad_drawings_tenant/);
});

test("anon loses CAD table access and authenticated loses TRUNCATE", () => {
  assert.match(migration, /revoke all on table public\.cad_drawings from public, anon, authenticated/);
  assert.match(migration, /revoke all on table public\.cad_revisions from public, anon, authenticated/);
  assert.match(migration, /revoke all on table public\.cad_takeoffs from public, anon, authenticated/);
  assert.match(migration, /grant select, insert, update, delete on table public\.cad_drawings to authenticated/);
  assert.doesNotMatch(
    migration,
    /grant select, insert, update, delete, truncate[\s\S]*to authenticated/,
  );
});
