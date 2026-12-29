begin;

-- Tenant-wide application lock. Stripe billing is not changed by these rows.
-- sequence is the committed order. created_at is the audit clock only.

create table if not exists public.tenant_access_locks (
  tenant_id uuid primary key
);

create table if not exists public.tenant_access_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  sequence bigint not null,
  action text not null check (action in ('revoke', 'restore')),
  actor_user_id uuid not null,
  target_user_id uuid not null,
  reason text not null check (char_length(btrim(reason)) > 0 and char_length(reason) <= 500),
  created_at timestamptz not null default timezone('utc', now()),
  unique (tenant_id, sequence)
);

create index if not exists tenant_access_events_tenant_sequence_idx
  on public.tenant_access_events (tenant_id, sequence desc);

alter table public.tenant_access_locks enable row level security;
alter table public.tenant_access_locks force row level security;
alter table public.tenant_access_events enable row level security;
alter table public.tenant_access_events force row level security;

create or replace function public.record_tenant_access_event(
  p_tenant_id uuid,
  p_action text,
  p_actor_user_id uuid,
  p_target_user_id uuid,
  p_reason text
) returns public.tenant_access_events
language plpgsql
security definer
set search_path = public
as $$
declare
  v_action text;
  v_reason text;
  v_sequence bigint;
  v_row public.tenant_access_events;
begin
  if p_tenant_id is null or p_actor_user_id is null or p_target_user_id is null then
    raise exception 'tenant, actor, and target user are required';
  end if;

  v_action := lower(btrim(coalesce(p_action, '')));
  if v_action not in ('revoke', 'restore') then
    raise exception 'invalid access action';
  end if;

  v_reason := btrim(coalesce(p_reason, ''));
  if v_reason = '' or char_length(v_reason) > 500 then
    raise exception 'access reason is required';
  end if;

  insert into public.tenant_access_locks (tenant_id)
  values (p_tenant_id)
  on conflict (tenant_id) do nothing;

  perform 1
  from public.tenant_access_locks
  where tenant_id = p_tenant_id
  for update;

  select coalesce(max(sequence), 0) + 1
    into v_sequence
  from public.tenant_access_events
  where tenant_id = p_tenant_id;

  insert into public.tenant_access_events (
    tenant_id,
    sequence,
    action,
    actor_user_id,
    target_user_id,
    reason
  ) values (
    p_tenant_id,
    v_sequence,
    v_action,
    p_actor_user_id,
    p_target_user_id,
    v_reason
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on table public.tenant_access_locks from public, anon, authenticated, service_role;
revoke all on table public.tenant_access_events from public, anon, authenticated, service_role;
revoke all on function public.record_tenant_access_event(uuid, text, uuid, uuid, text) from public, anon, authenticated;

grant select on table public.tenant_access_events to service_role;
grant execute on function public.record_tenant_access_event(uuid, text, uuid, uuid, text) to service_role;

comment on table public.tenant_access_events is
  'Append-only administrative application-access lock. sequence is the per-tenant commit order.';

notify pgrst, 'reload schema';

commit;
