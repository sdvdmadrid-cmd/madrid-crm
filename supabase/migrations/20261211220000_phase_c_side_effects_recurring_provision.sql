begin;

-- Phase C: idempotent bill-payment side effects, recurring uniqueness,
-- and durable subscription provision locks (create/checkout race).

-- ── 1) Bill payment side-effect outbox (no network inside these RPCs) ───────

create table if not exists public.bill_payment_side_effects (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  transaction_id uuid not null references public.bill_payment_transactions(id) on delete cascade,
  effect_type text not null check (effect_type in ('notification', 'recurring_bill')),
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'completed', 'failed')),
  holder_key text,
  claim_expires_at timestamptz,
  attempt_count integer not null default 0,
  last_error text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  completed_at timestamptz,
  constraint bill_payment_side_effects_txn_type_uidx unique (transaction_id, effect_type)
);

create index if not exists bill_payment_side_effects_recoverable_idx
  on public.bill_payment_side_effects (claim_expires_at nulls first, created_at)
  where status in ('pending', 'processing', 'failed');

alter table public.bill_payment_side_effects enable row level security;
alter table public.bill_payment_side_effects force row level security;

drop policy if exists bill_payment_side_effects_service on public.bill_payment_side_effects;
create policy bill_payment_side_effects_service
  on public.bill_payment_side_effects
  for all
  to service_role
  using (true)
  with check (true);

create or replace function public.enqueue_bill_payment_side_effects(
  p_transaction_id uuid,
  p_tenant_id uuid,
  p_next_status text,
  p_payload jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text := lower(btrim(coalesce(p_next_status, '')));
  v_inserted integer := 0;
  v_batch integer := 0;
begin
  if p_transaction_id is null or p_tenant_id is null or v_status = '' then
    return jsonb_build_object('status', 'error', 'reason', 'missing_args');
  end if;

  insert into public.bill_payment_side_effects (
    tenant_id, transaction_id, effect_type, status, payload
  ) values (
    p_tenant_id, p_transaction_id, 'notification', 'pending',
    coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('next_status', v_status)
  )
  on conflict (transaction_id, effect_type) do nothing;
  get diagnostics v_batch = row_count;
  v_inserted := v_inserted + v_batch;

  if v_status = 'paid' then
    insert into public.bill_payment_side_effects (
      tenant_id, transaction_id, effect_type, status, payload
    ) values (
      p_tenant_id, p_transaction_id, 'recurring_bill', 'pending',
      coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('next_status', v_status)
    )
    on conflict (transaction_id, effect_type) do nothing;
    get diagnostics v_batch = row_count;
    v_inserted := v_inserted + v_batch;
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'enqueued_or_existing', true,
    'inserted', v_inserted
  );
end;
$$;

create or replace function public.claim_bill_payment_side_effect(
  p_effect_id uuid,
  p_holder_key text,
  p_lease_seconds integer default 120
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_holder text := btrim(coalesce(p_holder_key, ''));
  v_lease interval := make_interval(secs => greatest(coalesce(p_lease_seconds, 120), 30));
  v_row public.bill_payment_side_effects;
begin
  if p_effect_id is null or v_holder = '' then
    return jsonb_build_object('status', 'error', 'reason', 'missing_args');
  end if;

  select * into v_row
  from public.bill_payment_side_effects
  where id = p_effect_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'missing_row');
  end if;

  if v_row.status = 'completed' then
    return jsonb_build_object('status', 'already_completed', 'effect_type', v_row.effect_type);
  end if;

  if v_row.status = 'processing'
     and v_row.claim_expires_at is not null
     and v_row.claim_expires_at > timezone('utc', now())
     and v_row.holder_key is distinct from v_holder then
    return jsonb_build_object('status', 'busy', 'claim_expires_at', v_row.claim_expires_at);
  end if;

  update public.bill_payment_side_effects
  set
    status = 'processing',
    holder_key = v_holder,
    claim_expires_at = timezone('utc', now()) + v_lease,
    attempt_count = least(coalesce(attempt_count, 0) + 1, 100),
    updated_at = timezone('utc', now())
  where id = p_effect_id
  returning * into v_row;

  return jsonb_build_object(
    'status', 'claimed',
    'id', v_row.id,
    'effect_type', v_row.effect_type,
    'transaction_id', v_row.transaction_id,
    'tenant_id', v_row.tenant_id,
    'payload', v_row.payload,
    'attempt_count', v_row.attempt_count
  );
end;
$$;

create or replace function public.complete_bill_payment_side_effect(
  p_effect_id uuid,
  p_holder_key text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_holder text := btrim(coalesce(p_holder_key, ''));
  v_row public.bill_payment_side_effects;
begin
  if p_effect_id is null or v_holder = '' then
    return jsonb_build_object('status', 'error', 'reason', 'missing_args');
  end if;

  select * into v_row
  from public.bill_payment_side_effects
  where id = p_effect_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'missing_row');
  end if;

  if v_row.status = 'completed' then
    return jsonb_build_object('status', 'already_completed');
  end if;

  if v_row.holder_key is distinct from v_holder then
    return jsonb_build_object('status', 'stale_holder');
  end if;

  update public.bill_payment_side_effects
  set
    status = 'completed',
    claim_expires_at = null,
    last_error = null,
    completed_at = timezone('utc', now()),
    updated_at = timezone('utc', now())
  where id = p_effect_id;

  return jsonb_build_object('status', 'completed');
end;
$$;

create or replace function public.fail_bill_payment_side_effect(
  p_effect_id uuid,
  p_holder_key text,
  p_error text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_holder text := btrim(coalesce(p_holder_key, ''));
  v_row public.bill_payment_side_effects;
begin
  if p_effect_id is null or v_holder = '' then
    return jsonb_build_object('status', 'error', 'reason', 'missing_args');
  end if;

  select * into v_row
  from public.bill_payment_side_effects
  where id = p_effect_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'missing_row');
  end if;

  if v_row.status = 'completed' then
    return jsonb_build_object('status', 'already_completed');
  end if;

  if v_row.holder_key is distinct from v_holder then
    return jsonb_build_object('status', 'stale_holder');
  end if;

  update public.bill_payment_side_effects
  set
    status = 'failed',
    claim_expires_at = timezone('utc', now()),
    last_error = left(coalesce(p_error, ''), 500),
    updated_at = timezone('utc', now())
  where id = p_effect_id;

  return jsonb_build_object('status', 'failed');
end;
$$;

create or replace function public.list_recoverable_bill_payment_side_effects(
  p_limit integer default 25,
  p_max_attempts integer default 25
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_max integer := least(greatest(coalesce(p_max_attempts, 25), 1), 100);
  v_items jsonb;
begin
  select coalesce(jsonb_agg(row_to_json(q)::jsonb), '[]'::jsonb)
  into v_items
  from (
    select
      e.id,
      e.tenant_id,
      e.transaction_id,
      e.effect_type,
      e.status,
      e.payload,
      e.attempt_count,
      e.last_error
    from public.bill_payment_side_effects e
    where e.status in ('pending', 'processing', 'failed')
      and coalesce(e.attempt_count, 0) < v_max
      and (
        e.status in ('pending', 'failed')
        or e.claim_expires_at is null
        or e.claim_expires_at <= timezone('utc', now())
      )
    order by coalesce(e.claim_expires_at, e.created_at) asc
    limit v_limit
  ) q;

  return jsonb_build_object(
    'status', 'ok',
    'count', jsonb_array_length(v_items),
    'items', v_items
  );
end;
$$;

-- Notification dedupe for bill payment transaction effects
create unique index if not exists notifications_bill_payment_txn_uidx
  on public.notifications (tenant_id, type, ((metadata ->> 'transactionId')))
  where type in ('bill_payment_success', 'bill_payment_failed', 'bill_payment_processing')
    and coalesce(metadata ->> 'transactionId', '') <> '';

create unique index if not exists notifications_bill_recurring_uidx
  on public.notifications (tenant_id, type, ((metadata ->> 'sourceBillId')), ((metadata ->> 'nextDueDate')))
  where type = 'bill_recurring_created'
    and coalesce(metadata ->> 'sourceBillId', '') <> ''
    and coalesce(metadata ->> 'nextDueDate', '') <> '';

-- ── 2) Recurring bill uniqueness (identity matches maybeCreateNextRecurringBill) ─

-- Preconditions verified locally: 0 recurring rows / 0 collisions.
create unique index if not exists bills_one_recurring_occurrence_idx
  on public.bills (tenant_id, provider_name, account_label, due_date, frequency)
  where is_recurring = true and frequency is not null;

-- ── 3) Subscription create/checkout provision locks ─────────────────────────

create table if not exists public.subscription_provision_locks (
  tenant_id uuid primary key,
  plan_id uuid,
  purpose text not null check (purpose in ('create', 'checkout')),
  holder_key text not null,
  status text not null check (status in ('reserved', 'completed', 'released')),
  expires_at timestamptz not null,
  stripe_idempotency_key text not null,
  stripe_object_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists subscription_provision_locks_expires_idx
  on public.subscription_provision_locks (expires_at)
  where status = 'reserved';

alter table public.subscription_provision_locks enable row level security;
alter table public.subscription_provision_locks force row level security;

drop policy if exists subscription_provision_locks_service on public.subscription_provision_locks;
create policy subscription_provision_locks_service
  on public.subscription_provision_locks
  for all
  to service_role
  using (true)
  with check (true);

create or replace function public.reserve_subscription_provision(
  p_tenant_id uuid,
  p_plan_id uuid,
  p_purpose text,
  p_holder_key text,
  p_lease_seconds integer default 900
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purpose text := lower(btrim(coalesce(p_purpose, '')));
  v_holder text := btrim(coalesce(p_holder_key, ''));
  v_lease interval := make_interval(secs => greatest(coalesce(p_lease_seconds, 900), 60));
  v_row public.subscription_provision_locks;
  v_granting public.contractor_subscriptions;
  v_key text;
begin
  if p_tenant_id is null or v_purpose not in ('create', 'checkout') or v_holder = '' then
    return jsonb_build_object('status', 'error', 'reason', 'missing_args');
  end if;

  select * into v_granting
  from public.contractor_subscriptions
  where tenant_id = p_tenant_id
    and status in ('active', 'trialing')
  order by created_at desc, id desc
  limit 1
  for share;

  if found then
    return jsonb_build_object(
      'status', 'already_subscribed',
      'subscription_id', v_granting.id,
      'subscription_status', v_granting.status
    );
  end if;

  v_key := 'subprov_' || p_tenant_id::text || '_' || v_purpose || '_' || coalesce(p_plan_id::text, 'none');

  select * into v_row
  from public.subscription_provision_locks
  where tenant_id = p_tenant_id
  for update;

  if found then
    if v_row.status = 'reserved'
       and v_row.expires_at > timezone('utc', now())
       and v_row.holder_key is distinct from v_holder then
      return jsonb_build_object(
        'status', 'busy',
        'expires_at', v_row.expires_at,
        'purpose', v_row.purpose
      );
    end if;

    -- Same holder or expired/released/completed: re-reserve with stable Stripe idempotency key.
    update public.subscription_provision_locks
    set
      plan_id = coalesce(p_plan_id, plan_id),
      purpose = v_purpose,
      holder_key = v_holder,
      status = 'reserved',
      expires_at = timezone('utc', now()) + v_lease,
      stripe_idempotency_key = case
        when status = 'reserved'
             and expires_at > timezone('utc', now())
             and holder_key is not distinct from v_holder
          then stripe_idempotency_key
        when status = 'completed' and stripe_object_id is not null and purpose = v_purpose
          then stripe_idempotency_key
        else v_key
      end,
      updated_at = timezone('utc', now())
    where tenant_id = p_tenant_id
    returning * into v_row;

    return jsonb_build_object(
      'status', 'reserved',
      'stripe_idempotency_key', v_row.stripe_idempotency_key,
      'stripe_object_id', v_row.stripe_object_id,
      'expires_at', v_row.expires_at,
      'purpose', v_row.purpose
    );
  end if;

  insert into public.subscription_provision_locks (
    tenant_id, plan_id, purpose, holder_key, status, expires_at, stripe_idempotency_key
  ) values (
    p_tenant_id, p_plan_id, v_purpose, v_holder, 'reserved',
    timezone('utc', now()) + v_lease, v_key
  )
  returning * into v_row;

  return jsonb_build_object(
    'status', 'reserved',
    'stripe_idempotency_key', v_row.stripe_idempotency_key,
    'stripe_object_id', null,
    'expires_at', v_row.expires_at,
    'purpose', v_row.purpose
  );
exception
  when unique_violation then
    return jsonb_build_object('status', 'busy', 'reason', 'concurrent_insert');
end;
$$;

create or replace function public.attach_subscription_provision_object(
  p_tenant_id uuid,
  p_holder_key text,
  p_stripe_object_id text,
  p_extend_seconds integer default 1800
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_holder text := btrim(coalesce(p_holder_key, ''));
  v_object text := btrim(coalesce(p_stripe_object_id, ''));
  v_row public.subscription_provision_locks;
  v_lease interval := make_interval(secs => greatest(coalesce(p_extend_seconds, 1800), 60));
begin
  if p_tenant_id is null or v_holder = '' or v_object = '' then
    return jsonb_build_object('status', 'error', 'reason', 'missing_args');
  end if;

  select * into v_row
  from public.subscription_provision_locks
  where tenant_id = p_tenant_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'missing_row');
  end if;

  if v_row.status <> 'reserved' or v_row.holder_key is distinct from v_holder then
    return jsonb_build_object('status', 'stale_holder');
  end if;

  -- Keep reserved so concurrent checkout requests stay busy until expiry/activation.
  update public.subscription_provision_locks
  set
    stripe_object_id = v_object,
    expires_at = timezone('utc', now()) + v_lease,
    updated_at = timezone('utc', now())
  where tenant_id = p_tenant_id
  returning * into v_row;

  return jsonb_build_object(
    'status', 'attached',
    'stripe_object_id', v_row.stripe_object_id,
    'expires_at', v_row.expires_at
  );
end;
$$;

create or replace function public.complete_subscription_provision(
  p_tenant_id uuid,
  p_holder_key text,
  p_stripe_object_id text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_holder text := btrim(coalesce(p_holder_key, ''));
  v_row public.subscription_provision_locks;
begin
  if p_tenant_id is null or v_holder = '' then
    return jsonb_build_object('status', 'error', 'reason', 'missing_args');
  end if;

  select * into v_row
  from public.subscription_provision_locks
  where tenant_id = p_tenant_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'missing_row');
  end if;

  if v_row.holder_key is distinct from v_holder and v_row.status = 'reserved' then
    return jsonb_build_object('status', 'stale_holder');
  end if;

  update public.subscription_provision_locks
  set
    status = 'completed',
    stripe_object_id = coalesce(nullif(btrim(coalesce(p_stripe_object_id, '')), ''), stripe_object_id),
    expires_at = timezone('utc', now()),
    updated_at = timezone('utc', now())
  where tenant_id = p_tenant_id;

  return jsonb_build_object('status', 'completed');
end;
$$;

create or replace function public.release_subscription_provision(
  p_tenant_id uuid,
  p_holder_key text,
  p_error text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_holder text := btrim(coalesce(p_holder_key, ''));
  v_row public.subscription_provision_locks;
begin
  if p_tenant_id is null or v_holder = '' then
    return jsonb_build_object('status', 'error', 'reason', 'missing_args');
  end if;

  select * into v_row
  from public.subscription_provision_locks
  where tenant_id = p_tenant_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'missing_row');
  end if;

  if v_row.status = 'completed' then
    return jsonb_build_object('status', 'already_completed');
  end if;

  if v_row.holder_key is distinct from v_holder then
    return jsonb_build_object('status', 'stale_holder');
  end if;

  update public.subscription_provision_locks
  set
    status = 'released',
    expires_at = timezone('utc', now()),
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'released_at', timezone('utc', now()),
      'error', left(coalesce(p_error, ''), 500)
    ),
    updated_at = timezone('utc', now())
  where tenant_id = p_tenant_id;

  return jsonb_build_object('status', 'released');
end;
$$;

-- Ownership + grants
alter function public.enqueue_bill_payment_side_effects(uuid, uuid, text, jsonb) owner to postgres;
alter function public.claim_bill_payment_side_effect(uuid, text, integer) owner to postgres;
alter function public.complete_bill_payment_side_effect(uuid, text) owner to postgres;
alter function public.fail_bill_payment_side_effect(uuid, text, text) owner to postgres;
alter function public.list_recoverable_bill_payment_side_effects(integer, integer) owner to postgres;
alter function public.reserve_subscription_provision(uuid, uuid, text, text, integer) owner to postgres;
alter function public.attach_subscription_provision_object(uuid, text, text, integer) owner to postgres;
alter function public.complete_subscription_provision(uuid, text, text) owner to postgres;
alter function public.release_subscription_provision(uuid, text, text) owner to postgres;

revoke all on function public.enqueue_bill_payment_side_effects(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.claim_bill_payment_side_effect(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.complete_bill_payment_side_effect(uuid, text) from public, anon, authenticated;
revoke all on function public.fail_bill_payment_side_effect(uuid, text, text) from public, anon, authenticated;
revoke all on function public.list_recoverable_bill_payment_side_effects(integer, integer) from public, anon, authenticated;
revoke all on function public.reserve_subscription_provision(uuid, uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.attach_subscription_provision_object(uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.complete_subscription_provision(uuid, text, text) from public, anon, authenticated;
revoke all on function public.release_subscription_provision(uuid, text, text) from public, anon, authenticated;

grant execute on function public.enqueue_bill_payment_side_effects(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.claim_bill_payment_side_effect(uuid, text, integer) to service_role;
grant execute on function public.complete_bill_payment_side_effect(uuid, text) to service_role;
grant execute on function public.fail_bill_payment_side_effect(uuid, text, text) to service_role;
grant execute on function public.list_recoverable_bill_payment_side_effects(integer, integer) to service_role;
grant execute on function public.reserve_subscription_provision(uuid, uuid, text, text, integer) to service_role;
grant execute on function public.attach_subscription_provision_object(uuid, text, text, integer) to service_role;
grant execute on function public.complete_subscription_provision(uuid, text, text) to service_role;
grant execute on function public.release_subscription_provision(uuid, text, text) to service_role;

notify pgrst, 'reload schema';

commit;
