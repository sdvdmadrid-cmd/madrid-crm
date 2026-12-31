-- A worker login can clock in, clock out and see its own hours, all through the app's API.
-- The API uses the service role, which skips row level security, so workers need no
-- direct table access. This closes it, including prices, payroll and company settings.
--
-- Restrictive policies are combined with AND, so existing policies keep deciding what
-- owners, admins and viewers can reach. Nothing here grants access.
-- Owners whose profile is still saved as "worker" are not treated as workers.
--
-- Limits: tables created later need the same policy, tables without row level security
-- are not covered, and storage buckets keep their own policies.
--
-- Undo:
--   do $$ declare t record; begin
--     for t in select schemaname, tablename from pg_policies
--       where schemaname = 'public' and policyname = 'workers_use_api_only' loop
--       execute format('drop policy workers_use_api_only on %I.%I', t.schemaname, t.tablename);
--     end loop;
--   end $$;

begin;

create or replace function public.is_company_worker()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    left join public.profiles p on p.id::text = u.id::text
    cross join lateral (
      select
        lower(btrim(coalesce(u.raw_app_meta_data ->> 'role', ''))) as app_role,
        lower(btrim(coalesce(p.role, ''))) as profile_role
    ) r
    where u.id = auth.uid()
      and coalesce(nullif(r.profile_role, ''), r.app_role) in ('worker', 'contractor')
      and r.app_role <> 'super_admin'
      and not (
        r.app_role in ('owner', 'admin')
        and p.tenant_id::text = p.id::text
      )
  );
$$;

revoke all on function public.is_company_worker() from public, anon;
grant execute on function public.is_company_worker() to authenticated, service_role;

do $$
declare
  target record;
begin
  for target in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and c.relrowsecurity
  loop
    execute format('drop policy if exists workers_use_api_only on public.%I', target.relname);
    execute format(
      'create policy workers_use_api_only on public.%I as restrictive for all to authenticated '
      || 'using (not (select public.is_company_worker())) '
      || 'with check (not (select public.is_company_worker()))',
      target.relname
    );
  end loop;
end $$;

notify pgrst, 'reload schema';

commit;
