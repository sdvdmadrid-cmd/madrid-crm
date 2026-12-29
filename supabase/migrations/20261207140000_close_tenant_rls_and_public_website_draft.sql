-- Stop cross-tenant reads that trusted user-editable JWT claims, and stop
-- anonymous reads of unpublished website drafts.
--
-- The Next.js API uses the service role, which bypasses RLS. Public pages
-- also read contractor_websites through that server client. Direct PostgREST
-- calls with the anon or user key must not.

begin;

create or replace function public.request_tenant_id()
returns text
language sql
stable
set search_path = public
as $$
  select coalesce(
    nullif(auth.jwt() -> 'app_metadata' ->> 'tenant_id', ''),
    nullif(auth.jwt() -> 'app_metadata' ->> 'tenantId', ''),
    (
      select p.tenant_id::text
      from public.profiles p
      where p.id = auth.uid()
      limit 1
    )
  );
$$;

comment on function public.request_tenant_id() is
  'Tenant id from app_metadata or profiles. user_metadata is ignored because the signed-in user can edit it.';

create or replace function public.request_user_role()
returns text
language sql
stable
set search_path = public
as $$
  select lower(coalesce(
    (
      select p.role
      from public.profiles p
      where p.id = auth.uid()
      limit 1
    ),
    auth.jwt() -> 'app_metadata' ->> 'role',
    'worker'
  ));
$$;

comment on function public.request_user_role() is
  'Role from profiles, then app_metadata. user_metadata.role is ignored.';

revoke all on function public.get_dashboard_metrics(uuid) from public;
revoke all on function public.get_dashboard_metrics(uuid) from anon;
revoke all on function public.get_dashboard_metrics(uuid) from authenticated;
grant execute on function public.get_dashboard_metrics(uuid) to service_role;

revoke all on function public.get_revenue_dashboard(uuid, integer) from public;
revoke all on function public.get_revenue_dashboard(uuid, integer) from anon;
revoke all on function public.get_revenue_dashboard(uuid, integer) from authenticated;
grant execute on function public.get_revenue_dashboard(uuid, integer) to service_role;

drop policy if exists "Public can read published websites" on public.contractor_websites;

revoke all on table public.contractor_websites from anon;
revoke select on table public.contractor_websites from authenticated;
revoke select on table public.contractor_websites from public;

grant select, insert, update, delete on table public.contractor_websites to service_role;

alter table public.contractor_websites force row level security;

notify pgrst, 'reload schema';

commit;
