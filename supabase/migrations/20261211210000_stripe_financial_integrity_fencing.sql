begin;

-- Financial integrity: monotonic Stripe event.created fencing, sticky paid,
-- same-second first-wins, and unique payment_intent protection.
-- Does not order by evt_ ids. Never marks invoices paid here.

alter table public.payments
  add column if not exists stripe_event_created bigint,
  add column if not exists stripe_event_id text;

alter table public.bill_payment_transactions
  add column if not exists stripe_event_created bigint,
  add column if not exists stripe_event_id text;

alter table public.contractor_subscriptions
  add column if not exists stripe_event_created bigint,
  add column if not exists stripe_event_id text;

create unique index if not exists payments_stripe_payment_intent_id_uidx
  on public.payments (stripe_payment_intent_id)
  where stripe_payment_intent_id is not null and stripe_payment_intent_id <> '';

create or replace function public.stripe_status_transition_decision(
  p_current_status text,
  p_next_status text,
  p_stored_event_created bigint,
  p_incoming_event_created bigint,
  p_domain text default 'payment'
) returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_current text := lower(btrim(coalesce(p_current_status, '')));
  v_next text := lower(btrim(coalesce(p_next_status, '')));
  v_domain text := lower(btrim(coalesce(p_domain, 'payment')));
begin
  if v_current = 'completed' then
    v_current := 'paid';
  end if;
  if v_next = 'completed' then
    v_next := 'paid';
  end if;
  if v_current = '' then
    v_current := 'pending';
  end if;

  if v_next = '' then
    return jsonb_build_object('decision', 'rejected', 'reason', 'missing_next_status');
  end if;
  if p_incoming_event_created is null then
    return jsonb_build_object('decision', 'rejected', 'reason', 'missing_event_created');
  end if;

  if p_stored_event_created is null then
    return jsonb_build_object(
      'decision', 'apply',
      'reason', 'unfenced_row',
      'current', v_current,
      'next', v_next
    );
  end if;

  if p_incoming_event_created < p_stored_event_created then
    return jsonb_build_object(
      'decision', 'stale',
      'reason', 'older_event_created',
      'current', v_current,
      'next', v_next
    );
  end if;

  if p_incoming_event_created = p_stored_event_created then
    if v_current = v_next then
      return jsonb_build_object(
        'decision', 'idempotent',
        'reason', 'same_second_same_status',
        'current', v_current,
        'next', v_next
      );
    end if;
    return jsonb_build_object(
      'decision', 'rejected',
      'reason', 'same_second_status_change',
      'current', v_current,
      'next', v_next
    );
  end if;

  if v_current = v_next then
    return jsonb_build_object(
      'decision', 'idempotent',
      'reason', 'newer_same_status',
      'current', v_current,
      'next', v_next
    );
  end if;

  if v_domain in ('payment', 'bill_payment') then
    if v_current = 'paid'
       and v_next in ('pending', 'processing', 'failed', 'expired', 'canceled', 'scheduled') then
      return jsonb_build_object(
        'decision', 'rejected',
        'reason', 'paid_sticky',
        'current', v_current,
        'next', v_next
      );
    end if;
    if v_current = 'paid' and v_next in ('refunded', 'disputed') then
      return jsonb_build_object(
        'decision', 'apply',
        'reason', 'paid_forward',
        'current', v_current,
        'next', v_next
      );
    end if;
    if v_current = 'refunded' and v_next = 'disputed' then
      return jsonb_build_object(
        'decision', 'apply',
        'reason', 'refunded_to_disputed',
        'current', v_current,
        'next', v_next
      );
    end if;
    if v_current = 'disputed' and v_next <> 'disputed' then
      return jsonb_build_object(
        'decision', 'rejected',
        'reason', 'disputed_terminal',
        'current', v_current,
        'next', v_next
      );
    end if;
  end if;

  return jsonb_build_object(
    'decision', 'apply',
    'reason', case
      when v_domain = 'subscription' then 'newer_subscription_status'
      else 'newer_event'
    end,
    'current', v_current,
    'next', v_next
  );
end;
$$;

create or replace function public.apply_payment_status_from_stripe(
  p_payment_id uuid,
  p_contractor_id uuid,
  p_next_status text,
  p_event_id text,
  p_event_created bigint,
  p_stripe_session_id text default null,
  p_stripe_payment_intent_id text default null,
  p_checkout_url text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.payments;
  v_decision jsonb;
  v_next text := lower(btrim(coalesce(p_next_status, '')));
  v_event_id text := btrim(coalesce(p_event_id, ''));
  v_now timestamptz := timezone('utc', now());
begin
  if p_payment_id is null or v_event_id = '' or p_event_created is null then
    return jsonb_build_object('status', 'error', 'reason', 'missing_args');
  end if;

  select * into v_row
  from public.payments
  where id = p_payment_id
    and (p_contractor_id is null or contractor_id = p_contractor_id or tenant_id = p_contractor_id)
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'payment_not_found');
  end if;

  v_decision := public.stripe_status_transition_decision(
    v_row.status,
    v_next,
    v_row.stripe_event_created,
    p_event_created,
    'payment'
  );

  if v_decision->>'decision' in ('stale', 'rejected', 'idempotent') then
    return jsonb_build_object(
      'status', v_decision->>'decision',
      'reason', v_decision->>'reason',
      'current_status', v_row.status,
      'requested_status', v_next,
      'stripe_event_created', v_row.stripe_event_created,
      'stripe_event_id', v_row.stripe_event_id
    );
  end if;

  update public.payments
  set
    status = case when v_next = 'completed' then 'paid' else v_next end,
    stripe_session_id = coalesce(nullif(btrim(coalesce(p_stripe_session_id, '')), ''), stripe_session_id),
    stripe_payment_intent_id = coalesce(
      nullif(btrim(coalesce(p_stripe_payment_intent_id, '')), ''),
      stripe_payment_intent_id
    ),
    checkout_url = case
      when coalesce(nullif(btrim(coalesce(p_checkout_url, '')), ''), '') = '' then checkout_url
      else p_checkout_url
    end,
    contractor_id = coalesce(contractor_id, p_contractor_id),
    completed_at = case
      when v_next in ('paid', 'completed') then coalesce(completed_at, v_now)
      when v_next in ('refunded', 'disputed') then completed_at
      else null
    end,
    failed_at = case
      when v_next in ('failed', 'expired') then v_now
      else failed_at
    end,
    stripe_event_created = p_event_created,
    stripe_event_id = v_event_id,
    updated_at = v_now
  where id = v_row.id
  returning * into v_row;

  return jsonb_build_object(
    'status', 'applied',
    'reason', v_decision->>'reason',
    'payment_id', v_row.id,
    'current_status', v_row.status,
    'stripe_event_created', v_row.stripe_event_created,
    'stripe_event_id', v_row.stripe_event_id
  );
end;
$$;

create or replace function public.apply_bill_payment_status_from_stripe(
  p_transaction_id uuid,
  p_tenant_id uuid,
  p_next_status text,
  p_event_id text,
  p_event_created bigint,
  p_stripe_payment_intent_id text default null,
  p_stripe_payment_method_id text default null,
  p_failure_reason text default '',
  p_funding_status text default null,
  p_remittance_status text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.bill_payment_transactions;
  v_decision jsonb;
  v_next text := lower(btrim(coalesce(p_next_status, '')));
  v_event_id text := btrim(coalesce(p_event_id, ''));
  v_now timestamptz := timezone('utc', now());
  v_meta jsonb;
begin
  if p_transaction_id is null or p_tenant_id is null or v_event_id = '' or p_event_created is null then
    return jsonb_build_object('status', 'error', 'reason', 'missing_args');
  end if;

  select * into v_row
  from public.bill_payment_transactions
  where id = p_transaction_id
    and tenant_id = p_tenant_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'transaction_not_found');
  end if;

  v_decision := public.stripe_status_transition_decision(
    v_row.status,
    v_next,
    v_row.stripe_event_created,
    p_event_created,
    'bill_payment'
  );

  if v_decision->>'decision' in ('stale', 'rejected', 'idempotent') then
    return jsonb_build_object(
      'status', v_decision->>'decision',
      'reason', v_decision->>'reason',
      'current_status', v_row.status,
      'requested_status', v_next,
      'stripe_event_created', v_row.stripe_event_created,
      'stripe_event_id', v_row.stripe_event_id
    );
  end if;

  v_meta := coalesce(v_row.metadata, '{}'::jsonb);
  if p_funding_status is not null then
    v_meta := v_meta || jsonb_build_object('funding_status', p_funding_status);
  end if;
  if p_remittance_status is not null then
    v_meta := v_meta || jsonb_build_object(
      'remittance_status', p_remittance_status,
      'remittance_channel', coalesce(v_meta->>'remittance_channel', 'manual_portal'),
      'remittance_reference', coalesce(v_meta->>'remittance_reference', '')
    );
  end if;

  update public.bill_payment_transactions
  set
    status = v_next,
    stripe_payment_intent_id = coalesce(
      nullif(btrim(coalesce(p_stripe_payment_intent_id, '')), ''),
      stripe_payment_intent_id
    ),
    stripe_payment_method_id = coalesce(
      nullif(btrim(coalesce(p_stripe_payment_method_id, '')), ''),
      stripe_payment_method_id
    ),
    processed_at = case when v_next = 'paid' then coalesce(processed_at, v_now) else processed_at end,
    failed_at = case when v_next = 'failed' then v_now else null end,
    failure_reason = case
      when v_next = 'failed' then left(coalesce(p_failure_reason, ''), 500)
      else ''
    end,
    metadata = v_meta,
    stripe_event_created = p_event_created,
    stripe_event_id = v_event_id,
    updated_at = v_now
  where id = v_row.id
    and tenant_id = p_tenant_id
  returning * into v_row;

  return jsonb_build_object(
    'status', 'applied',
    'reason', v_decision->>'reason',
    'transaction_id', v_row.id,
    'current_status', v_row.status,
    'stripe_event_created', v_row.stripe_event_created,
    'stripe_event_id', v_row.stripe_event_id
  );
end;
$$;

create or replace function public.apply_subscription_status_from_stripe(
  p_subscription_id uuid,
  p_stripe_subscription_id text,
  p_tenant_id uuid,
  p_plan_id uuid,
  p_stripe_customer_id text,
  p_next_status text,
  p_event_id text,
  p_event_created bigint,
  p_current_period_start timestamptz default null,
  p_current_period_end timestamptz default null,
  p_metadata jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.contractor_subscriptions;
  v_decision jsonb;
  v_next text := lower(btrim(coalesce(p_next_status, '')));
  v_event_id text := btrim(coalesce(p_event_id, ''));
  v_stripe_sub text := btrim(coalesce(p_stripe_subscription_id, ''));
  v_now timestamptz := timezone('utc', now());
begin
  if p_tenant_id is null or v_stripe_sub = '' or v_event_id = '' or p_event_created is null then
    return jsonb_build_object('status', 'error', 'reason', 'missing_args');
  end if;
  if v_next not in ('trialing', 'active', 'paused', 'past_due', 'cancelled') then
    return jsonb_build_object('status', 'error', 'reason', 'invalid_subscription_status', 'next', v_next);
  end if;

  if p_subscription_id is not null then
    select * into v_row
    from public.contractor_subscriptions
    where id = p_subscription_id
      and tenant_id = p_tenant_id
    for update;
  end if;

  if not found then
    select * into v_row
    from public.contractor_subscriptions
    where stripe_subscription_id = v_stripe_sub
    for update;
  end if;

  if not found and p_plan_id is not null then
    select * into v_row
    from public.contractor_subscriptions
    where tenant_id = p_tenant_id
      and plan_id = p_plan_id
    for update;
  end if;

  if found then
    v_decision := public.stripe_status_transition_decision(
      v_row.status,
      v_next,
      v_row.stripe_event_created,
      p_event_created,
      'subscription'
    );

    if v_decision->>'decision' in ('stale', 'rejected', 'idempotent') then
      return jsonb_build_object(
        'status', v_decision->>'decision',
        'reason', v_decision->>'reason',
        'internal_id', v_row.id,
        'current_status', v_row.status,
        'requested_status', v_next,
        'stripe_event_created', v_row.stripe_event_created,
        'stripe_event_id', v_row.stripe_event_id
      );
    end if;

    update public.contractor_subscriptions
    set
      plan_id = coalesce(p_plan_id, plan_id),
      stripe_subscription_id = v_stripe_sub,
      stripe_customer_id = coalesce(nullif(btrim(coalesce(p_stripe_customer_id, '')), ''), stripe_customer_id),
      status = v_next,
      current_period_start = coalesce(p_current_period_start, current_period_start),
      current_period_end = coalesce(p_current_period_end, current_period_end),
      cancelled_at = case
        when v_next = 'cancelled' then coalesce(cancelled_at, v_now)
        else null
      end,
      metadata = coalesce(metadata, '{}'::jsonb) || coalesce(p_metadata, '{}'::jsonb),
      stripe_event_created = p_event_created,
      stripe_event_id = v_event_id,
      updated_at = v_now
    where id = v_row.id
    returning * into v_row;

    return jsonb_build_object(
      'status', 'applied',
      'reason', v_decision->>'reason',
      'internal_id', v_row.id,
      'current_status', v_row.status,
      'stripe_event_created', v_row.stripe_event_created,
      'stripe_event_id', v_row.stripe_event_id
    );
  end if;

  if p_plan_id is null then
    return jsonb_build_object('status', 'error', 'reason', 'missing_plan_for_insert');
  end if;

  insert into public.contractor_subscriptions (
    tenant_id,
    plan_id,
    stripe_subscription_id,
    stripe_customer_id,
    status,
    current_period_start,
    current_period_end,
    cancelled_at,
    metadata,
    stripe_event_created,
    stripe_event_id,
    updated_at
  ) values (
    p_tenant_id,
    p_plan_id,
    v_stripe_sub,
    nullif(btrim(coalesce(p_stripe_customer_id, '')), ''),
    v_next,
    p_current_period_start,
    p_current_period_end,
    case when v_next = 'cancelled' then v_now else null end,
    coalesce(p_metadata, '{}'::jsonb),
    p_event_created,
    v_event_id,
    v_now
  )
  on conflict (tenant_id, plan_id) do update
  set
    stripe_subscription_id = excluded.stripe_subscription_id,
    stripe_customer_id = coalesce(excluded.stripe_customer_id, public.contractor_subscriptions.stripe_customer_id),
    status = case
      when public.contractor_subscriptions.stripe_event_created is not null
           and excluded.stripe_event_created < public.contractor_subscriptions.stripe_event_created
        then public.contractor_subscriptions.status
      when public.contractor_subscriptions.stripe_event_created is not null
           and excluded.stripe_event_created = public.contractor_subscriptions.stripe_event_created
           and public.contractor_subscriptions.status is distinct from excluded.status
        then public.contractor_subscriptions.status
      else excluded.status
    end,
    current_period_start = coalesce(excluded.current_period_start, public.contractor_subscriptions.current_period_start),
    current_period_end = coalesce(excluded.current_period_end, public.contractor_subscriptions.current_period_end),
    cancelled_at = case
      when (
        public.contractor_subscriptions.stripe_event_created is not null
        and excluded.stripe_event_created < public.contractor_subscriptions.stripe_event_created
      ) or (
        public.contractor_subscriptions.stripe_event_created is not null
        and excluded.stripe_event_created = public.contractor_subscriptions.stripe_event_created
        and public.contractor_subscriptions.status is distinct from excluded.status
      )
        then public.contractor_subscriptions.cancelled_at
      when excluded.status = 'cancelled' then coalesce(public.contractor_subscriptions.cancelled_at, v_now)
      else null
    end,
    metadata = coalesce(public.contractor_subscriptions.metadata, '{}'::jsonb) || coalesce(excluded.metadata, '{}'::jsonb),
    stripe_event_created = case
      when public.contractor_subscriptions.stripe_event_created is null then excluded.stripe_event_created
      when excluded.stripe_event_created > public.contractor_subscriptions.stripe_event_created
        then excluded.stripe_event_created
      else public.contractor_subscriptions.stripe_event_created
    end,
    stripe_event_id = case
      when public.contractor_subscriptions.stripe_event_created is null then excluded.stripe_event_id
      when excluded.stripe_event_created > public.contractor_subscriptions.stripe_event_created
        then excluded.stripe_event_id
      else public.contractor_subscriptions.stripe_event_id
    end,
    updated_at = v_now
  returning * into v_row;

  return jsonb_build_object(
    'status', 'applied',
    'reason', 'inserted_or_merged',
    'internal_id', v_row.id,
    'current_status', v_row.status,
    'stripe_event_created', v_row.stripe_event_created,
    'stripe_event_id', v_row.stripe_event_id
  );
end;
$$;

alter function public.stripe_status_transition_decision(text, text, bigint, bigint, text) owner to postgres;
alter function public.apply_payment_status_from_stripe(uuid, uuid, text, text, bigint, text, text, text) owner to postgres;
alter function public.apply_bill_payment_status_from_stripe(uuid, uuid, text, text, bigint, text, text, text, text, text) owner to postgres;
alter function public.apply_subscription_status_from_stripe(uuid, text, uuid, uuid, text, text, text, bigint, timestamptz, timestamptz, jsonb) owner to postgres;

revoke all on function public.stripe_status_transition_decision(text, text, bigint, bigint, text) from public, anon, authenticated;
revoke all on function public.apply_payment_status_from_stripe(uuid, uuid, text, text, bigint, text, text, text) from public, anon, authenticated;
revoke all on function public.apply_bill_payment_status_from_stripe(uuid, uuid, text, text, bigint, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.apply_subscription_status_from_stripe(uuid, text, uuid, uuid, text, text, text, bigint, timestamptz, timestamptz, jsonb) from public, anon, authenticated;

grant execute on function public.stripe_status_transition_decision(text, text, bigint, bigint, text) to service_role;
grant execute on function public.apply_payment_status_from_stripe(uuid, uuid, text, text, bigint, text, text, text) to service_role;
grant execute on function public.apply_bill_payment_status_from_stripe(uuid, uuid, text, text, bigint, text, text, text, text, text) to service_role;
grant execute on function public.apply_subscription_status_from_stripe(uuid, text, uuid, uuid, text, text, text, bigint, timestamptz, timestamptz, jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
