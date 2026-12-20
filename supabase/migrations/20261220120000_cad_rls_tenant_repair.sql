-- Repair CAD tenant isolation:
-- 1. Stop recursive profile lookups used by RLS helpers.
-- 2. Keep helper search paths locked and limited to the current auth.uid().
-- 3. Remove the implicit super-admin JWT bypass from CAD tables.
-- 4. Revoke unused CAD table privileges, including TRUNCATE, from anon/authenticated.
--
-- Apply only to isolated/local databases until a later approved release.
-- Do not run this file against production or hosted databases from this change set.

begin;

-- Helpers read only the signed-in user's profile row. SECURITY DEFINER is required
-- so profiles RLS cannot recurse back into these lookups. They accept no caller-
-- supplied user id and return only tenant/role for auth.uid().
create or replace function public.current_profile_tenant_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p.tenant_id
  from public.profiles as p
  where p.id = (select auth.uid())
  limit 1;
$$;

create or replace function public.current_profile_role()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    (
      select p.role
      from public.profiles as p
      where p.id = (select auth.uid())
      limit 1
    ),
    lower(coalesce((select auth.jwt()) -> 'app_metadata' ->> 'role', 'worker'))
  );
$$;

create or replace function public.is_admin_profile()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.current_profile_role() = 'admin'
    or lower(coalesce((select auth.jwt()) -> 'app_metadata' ->> 'role', '')) = 'super_admin';
$$;

-- Non-CAD modules keep the existing platform-owner JWT capability.
create or replace function public.can_access_tenant(row_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select (select auth.uid()) is not null
    and row_tenant_id is not null
    and (
      lower(coalesce((select auth.jwt()) -> 'app_metadata' ->> 'role', '')) = 'super_admin'
      or row_tenant_id = public.current_profile_tenant_id()
    );
$$;

create or replace function public.safe_can_access_tenant(row_tenant_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if (select auth.uid()) is null or row_tenant_id is null then
    return false;
  end if;
  return public.can_access_tenant(row_tenant_id);
end;
$$;

-- CAD access is tenant-membership only. A platform-owner JWT does not open
-- another tenant's drawings, revisions, or takeoffs.
create or replace function public.cad_can_access_tenant(row_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select (select auth.uid()) is not null
    and row_tenant_id is not null
    and row_tenant_id = public.current_profile_tenant_id()
    and public.current_profile_role() in ('admin', 'owner', 'worker');
$$;

create or replace function public.cad_can_delete_tenant(row_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.cad_can_access_tenant(row_tenant_id)
    and public.current_profile_role() in ('admin', 'owner');
$$;

revoke all on function public.current_profile_tenant_id() from public, anon;
revoke all on function public.current_profile_role() from public, anon;
revoke all on function public.is_admin_profile() from public, anon;
revoke all on function public.can_access_tenant(uuid) from public, anon;
revoke all on function public.safe_can_access_tenant(uuid) from public, anon;
revoke all on function public.cad_can_access_tenant(uuid) from public, anon;
revoke all on function public.cad_can_delete_tenant(uuid) from public, anon;

grant execute on function public.current_profile_tenant_id() to authenticated, service_role;
grant execute on function public.current_profile_role() to authenticated, service_role;
grant execute on function public.is_admin_profile() to authenticated, service_role;
grant execute on function public.can_access_tenant(uuid) to authenticated, service_role;
grant execute on function public.safe_can_access_tenant(uuid) to authenticated, service_role;
grant execute on function public.cad_can_access_tenant(uuid) to authenticated, service_role;
grant execute on function public.cad_can_delete_tenant(uuid) to authenticated, service_role;

-- Own-row profile reads must not depend on helper functions.
drop policy if exists profiles_select_self on public.profiles;
create policy profiles_select_self
  on public.profiles
  for select
  to authenticated
  using (id = (select auth.uid()));

alter table public.cad_drawings enable row level security;
alter table public.cad_drawings force row level security;
alter table public.cad_revisions enable row level security;
alter table public.cad_revisions force row level security;
alter table public.cad_takeoffs enable row level security;
alter table public.cad_takeoffs force row level security;

drop policy if exists cad_drawings_tenant on public.cad_drawings;
drop policy if exists cad_drawings_select on public.cad_drawings;
drop policy if exists cad_drawings_insert on public.cad_drawings;
drop policy if exists cad_drawings_update on public.cad_drawings;
drop policy if exists cad_drawings_delete on public.cad_drawings;

create policy cad_drawings_select on public.cad_drawings
  for select to authenticated
  using (public.cad_can_access_tenant(tenant_id));
create policy cad_drawings_insert on public.cad_drawings
  for insert to authenticated
  with check (public.cad_can_access_tenant(tenant_id));
create policy cad_drawings_update on public.cad_drawings
  for update to authenticated
  using (public.cad_can_access_tenant(tenant_id))
  with check (public.cad_can_access_tenant(tenant_id));
create policy cad_drawings_delete on public.cad_drawings
  for delete to authenticated
  using (public.cad_can_delete_tenant(tenant_id));

drop policy if exists cad_revisions_tenant on public.cad_revisions;
drop policy if exists cad_revisions_select on public.cad_revisions;
drop policy if exists cad_revisions_insert on public.cad_revisions;
drop policy if exists cad_revisions_update on public.cad_revisions;
drop policy if exists cad_revisions_delete on public.cad_revisions;

create policy cad_revisions_select on public.cad_revisions
  for select to authenticated
  using (public.cad_can_access_tenant(tenant_id));
create policy cad_revisions_insert on public.cad_revisions
  for insert to authenticated
  with check (public.cad_can_access_tenant(tenant_id));
create policy cad_revisions_update on public.cad_revisions
  for update to authenticated
  using (public.cad_can_access_tenant(tenant_id))
  with check (public.cad_can_access_tenant(tenant_id));
create policy cad_revisions_delete on public.cad_revisions
  for delete to authenticated
  using (public.cad_can_delete_tenant(tenant_id));

drop policy if exists cad_takeoffs_tenant on public.cad_takeoffs;
drop policy if exists cad_takeoffs_select on public.cad_takeoffs;
drop policy if exists cad_takeoffs_insert on public.cad_takeoffs;
drop policy if exists cad_takeoffs_update on public.cad_takeoffs;
drop policy if exists cad_takeoffs_delete on public.cad_takeoffs;

create policy cad_takeoffs_select on public.cad_takeoffs
  for select to authenticated
  using (public.cad_can_access_tenant(tenant_id));
create policy cad_takeoffs_insert on public.cad_takeoffs
  for insert to authenticated
  with check (public.cad_can_access_tenant(tenant_id));
create policy cad_takeoffs_update on public.cad_takeoffs
  for update to authenticated
  using (public.cad_can_access_tenant(tenant_id))
  with check (public.cad_can_access_tenant(tenant_id));
create policy cad_takeoffs_delete on public.cad_takeoffs
  for delete to authenticated
  using (public.cad_can_delete_tenant(tenant_id));

revoke all on table public.cad_drawings from public, anon, authenticated;
revoke all on table public.cad_revisions from public, anon, authenticated;
revoke all on table public.cad_takeoffs from public, anon, authenticated;

grant select, insert, update, delete on table public.cad_drawings to authenticated;
grant select, insert, update, delete on table public.cad_revisions to authenticated;
grant select, insert, update, delete on table public.cad_takeoffs to authenticated;

grant select, insert, update, delete, truncate, references, trigger
  on table public.cad_drawings to service_role;
grant select, insert, update, delete, truncate, references, trigger
  on table public.cad_revisions to service_role;
grant select, insert, update, delete, truncate, references, trigger
  on table public.cad_takeoffs to service_role;

notify pgrst, 'reload schema';

commit;
