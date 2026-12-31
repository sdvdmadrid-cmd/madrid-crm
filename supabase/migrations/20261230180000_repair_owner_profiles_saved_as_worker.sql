-- Give "owner" back to company owners whose profile was saved as "worker".
-- Ship the application code first: older code saves new owners as "worker" again.
-- Safe to run more than once. Rows already repaired no longer match.
--
-- Same rule as isOwnerStoredAsWorker in src/lib/access-control.js:
--   1. the profile role is worker
--   2. the login's app_metadata role is owner or admin (never user_metadata)
--   3. the profile's company id is its own id
--
-- Read-only preview of the rows this changes:
--   select p.id, u.email, p.role, u.raw_app_meta_data ->> 'role' as app_role, u.created_at
--   from public.profiles p
--   join auth.users u on u.id::text = p.id::text
--   where p.role = 'worker'
--     and p.tenant_id::text = p.id::text
--     and lower(btrim(u.raw_app_meta_data ->> 'role')) in ('owner', 'admin');

begin;

-- Databases without 20261213140000 still reject "owner".
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('admin', 'worker', 'owner', 'viewer'));

-- profiles_protect_identity only lets the service role change a role.
-- Both settings end with this transaction.
select set_config('request.jwt.claim.role', 'service_role', true);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

update public.profiles p
set role = 'owner'
from auth.users u
where u.id::text = p.id::text
  and p.role = 'worker'
  and p.tenant_id::text = p.id::text
  and lower(btrim(u.raw_app_meta_data ->> 'role')) in ('owner', 'admin');

commit;
