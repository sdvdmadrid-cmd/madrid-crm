import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const migration = readFileSync(
  path.join(
    root,
    "supabase/migrations/20261207140000_close_tenant_rls_and_public_website_draft.sql",
  ),
  "utf8",
);

function functionBody(name) {
  const start = migration.indexOf(`function public.${name}(`);
  assert.ok(start > 0, `${name} should be replaced`);
  const end = migration.indexOf("$$;", start);
  return migration.slice(start, end);
}

test("tenant resolver ignores user-editable metadata", () => {
  const tenant = functionBody("request_tenant_id");
  const role = functionBody("request_user_role");
  assert.match(tenant, /app_metadata/);
  assert.match(tenant, /public\.profiles/);
  assert.doesNotMatch(tenant, /user_metadata/);
  assert.doesNotMatch(tenant, /auth\.uid\(\)::text/);
  assert.doesNotMatch(role, /user_metadata/);
});

test("dashboard functions are not executable by signed-in users", () => {
  assert.match(
    migration,
    /revoke all on function public\.get_dashboard_metrics\(uuid\) from authenticated/,
  );
  assert.match(
    migration,
    /revoke all on function public\.get_revenue_dashboard\(uuid, integer\) from authenticated/,
  );
  assert.match(
    migration,
    /grant execute on function public\.get_dashboard_metrics\(uuid\) to service_role/,
  );
  assert.match(
    migration,
    /grant execute on function public\.get_revenue_dashboard\(uuid, integer\) to service_role/,
  );
});

test("published websites are no longer readable by anon", () => {
  assert.match(migration, /drop policy if exists "Public can read published websites"/);
  assert.match(migration, /revoke all on table public\.contractor_websites from anon/);
  assert.match(migration, /revoke select on table public\.contractor_websites from authenticated/);
  assert.match(migration, /force row level security/);
});

test("public job progress does not read website drafts", () => {
  const src = readFileSync(
    path.join(root, "src/app/api/public/jobs/progress/[token]/route.js"),
    "utf8",
  );
  assert.doesNotMatch(src, /draft_content/);
});
