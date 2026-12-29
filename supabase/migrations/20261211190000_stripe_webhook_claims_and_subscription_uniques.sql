begin;

-- Phase B: durable Stripe webhook claims + unique Stripe ids for idempotent upserts.
-- claim_state NULL means a legacy row recorded after success (treat as completed).
-- db_applied is sticky: once true it is never cleared by lease expiry.

alter table public.stripe_webhook_events
  add column if not exists claim_state text,
  add column if not exists holder_key text,
  add column if not exists claim_expires_at timestamptz,
  add column if not exists attempt_count integer not null default 0,
  add column if not exists db_applied boolean not null default false;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'stripe_webhook_events_claim_state_check'
  ) then
    alter table public.stripe_webhook_events
      add constraint stripe_webhook_events_claim_state_check
      check (
        claim_state is null
        or claim_state in ('processing', 'failed', 'completed')
      );
  end if;
end $$;

create unique index if not exists contractor_subscriptions_stripe_subscription_id_uidx
  on public.contractor_subscriptions (stripe_subscription_id)
  where stripe_subscription_id is not null and stripe_subscription_id <> '';

create unique index if not exists subscription_invoices_stripe_invoice_id_uidx
  on public.subscription_invoices (stripe_invoice_id)
  where stripe_invoice_id is not null and stripe_invoice_id <> '';

create or replace function public.claim_stripe_webhook_event(
  p_event_id text,
  p_event_type text,
  p_holder_key text,
  p_lease_seconds integer default 120
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text := btrim(coalesce(p_event_id, ''));
  v_type text := btrim(coalesce(p_event_type, ''));
  v_holder text := btrim(coalesce(p_holder_key, ''));
  v_lease interval := make_interval(secs => greatest(coalesce(p_lease_seconds, 120), 30));
  v_row public.stripe_webhook_events;
begin
  if v_id = '' or v_holder = '' then
    return jsonb_build_object('status', 'error', 'reason', 'missing_event_or_holder');
  end if;

  insert into public.stripe_webhook_events as e (
    id,
    event_type,
    claim_state,
    holder_key,
    claim_expires_at,
    attempt_count,
    db_applied,
    metadata
  ) values (
    v_id,
    coalesce(nullif(v_type, ''), 'unknown'),
    'processing',
    v_holder,
    timezone('utc', now()) + v_lease,
    1,
    false,
    jsonb_build_object('claimed_at', timezone('utc', now()))
  )
  on conflict (id) do nothing;

  select * into v_row
  from public.stripe_webhook_events
  where id = v_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'missing_row');
  end if;

  if v_row.db_applied = true
     or v_row.claim_state is null
     or v_row.claim_state = 'completed' then
    return jsonb_build_object(
      'status', 'already_completed',
      'db_applied', v_row.db_applied,
      'claim_state', v_row.claim_state
    );
  end if;

  if v_row.claim_state = 'processing'
     and v_row.claim_expires_at is not null
     and v_row.claim_expires_at > timezone('utc', now())
     and v_row.holder_key is distinct from v_holder then
    return jsonb_build_object(
      'status', 'busy',
      'claim_expires_at', v_row.claim_expires_at
    );
  end if;

  update public.stripe_webhook_events
  set
    claim_state = 'processing',
    holder_key = v_holder,
    claim_expires_at = timezone('utc', now()) + v_lease,
    attempt_count = least(coalesce(attempt_count, 0) + 1, 100),
    event_type = case
      when coalesce(nullif(v_type, ''), '') = '' then event_type
      else v_type
    end,
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'last_claimed_at', timezone('utc', now()),
      'holder_key', v_holder
    )
  where id = v_id
  returning * into v_row;

  return jsonb_build_object(
    'status', 'claimed',
    'attempt_count', v_row.attempt_count,
    'claim_expires_at', v_row.claim_expires_at,
    'db_applied', v_row.db_applied
  );
end;
$$;

create or replace function public.complete_stripe_webhook_event(
  p_event_id text,
  p_holder_key text,
  p_db_applied boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text := btrim(coalesce(p_event_id, ''));
  v_holder text := btrim(coalesce(p_holder_key, ''));
  v_row public.stripe_webhook_events;
begin
  if v_id = '' or v_holder = '' then
    return jsonb_build_object('status', 'error', 'reason', 'missing_event_or_holder');
  end if;

  select * into v_row
  from public.stripe_webhook_events
  where id = v_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'missing_row');
  end if;

  if v_row.claim_state is null or v_row.claim_state = 'completed' or v_row.db_applied = true then
    update public.stripe_webhook_events
    set
      claim_state = 'completed',
      db_applied = case when p_db_applied then true else db_applied end,
      processed_at = timezone('utc', now())
    where id = v_id;
    return jsonb_build_object('status', 'already_completed');
  end if;

  if v_row.holder_key is distinct from v_holder then
    return jsonb_build_object('status', 'stale_holder');
  end if;

  update public.stripe_webhook_events
  set
    claim_state = 'completed',
    db_applied = case when p_db_applied then true else db_applied end,
    claim_expires_at = null,
    processed_at = timezone('utc', now()),
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'completed_at', timezone('utc', now())
    )
  where id = v_id;

  return jsonb_build_object('status', 'completed');
end;
$$;

create or replace function public.fail_stripe_webhook_event(
  p_event_id text,
  p_holder_key text,
  p_error text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text := btrim(coalesce(p_event_id, ''));
  v_holder text := btrim(coalesce(p_holder_key, ''));
  v_row public.stripe_webhook_events;
begin
  if v_id = '' or v_holder = '' then
    return jsonb_build_object('status', 'error', 'reason', 'missing_event_or_holder');
  end if;

  select * into v_row
  from public.stripe_webhook_events
  where id = v_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'missing_row');
  end if;

  if v_row.db_applied = true or v_row.claim_state = 'completed' or v_row.claim_state is null then
    return jsonb_build_object('status', 'already_completed', 'db_applied', v_row.db_applied);
  end if;

  if v_row.holder_key is distinct from v_holder then
    return jsonb_build_object('status', 'stale_holder');
  end if;

  -- Never clear db_applied. Release the lease so a later delivery can reclaim.
  update public.stripe_webhook_events
  set
    claim_state = 'failed',
    claim_expires_at = timezone('utc', now()),
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'failed_at', timezone('utc', now()),
      'error', left(coalesce(p_error, ''), 500)
    )
  where id = v_id;

  return jsonb_build_object('status', 'failed');
end;
$$;

revoke all on function public.claim_stripe_webhook_event(text, text, text, integer) from public, anon, authenticated;
revoke all on function public.complete_stripe_webhook_event(text, text, boolean) from public, anon, authenticated;
revoke all on function public.fail_stripe_webhook_event(text, text, text) from public, anon, authenticated;

grant execute on function public.claim_stripe_webhook_event(text, text, text, integer) to service_role;
grant execute on function public.complete_stripe_webhook_event(text, text, boolean) to service_role;
grant execute on function public.fail_stripe_webhook_event(text, text, text) to service_role;

notify pgrst, 'reload schema';

commit;
