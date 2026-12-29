begin;

-- Phase B recovery: persist accepted webhook payloads, durable errors/retry
-- metadata, recoverable listing, and hardened claim reclaim semantics.
-- Independent of Stripe redelivery: unfinished rows remain discoverable after
-- process death (HTTP 200 + after() crash).

alter table public.stripe_webhook_events
  add column if not exists payload jsonb,
  add column if not exists last_error text,
  add column if not exists accepted_at timestamptz;

-- processed_at historically defaulted to now() on insert, which made pending
-- rows look finished. Allow null until complete/legacy success.
alter table public.stripe_webhook_events
  alter column processed_at drop not null;

alter table public.stripe_webhook_events
  alter column processed_at drop default;

update public.stripe_webhook_events
set accepted_at = coalesce(accepted_at, processed_at, timezone('utc', now()))
where accepted_at is null;

update public.stripe_webhook_events
set processed_at = null
where db_applied = false
  and claim_state in ('processing', 'failed')
  and processed_at is not null;

create index if not exists stripe_webhook_events_recoverable_idx
  on public.stripe_webhook_events (claim_expires_at nulls first, accepted_at nulls last)
  where db_applied = false
    and claim_state in ('processing', 'failed');

-- Replace 4-arg claim with payload-aware version (drop overload first).
drop function if exists public.claim_stripe_webhook_event(text, text, text, integer);

create or replace function public.claim_stripe_webhook_event(
  p_event_id text,
  p_event_type text,
  p_holder_key text,
  p_lease_seconds integer default 120,
  p_payload jsonb default null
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
  v_inserted boolean := false;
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
    payload,
    last_error,
    accepted_at,
    processed_at,
    metadata
  ) values (
    v_id,
    coalesce(nullif(v_type, ''), 'unknown'),
    'processing',
    v_holder,
    timezone('utc', now()) + v_lease,
    1,
    false,
    p_payload,
    null,
    timezone('utc', now()),
    null,
    jsonb_build_object('claimed_at', timezone('utc', now()))
  )
  on conflict (id) do nothing
  returning * into v_row;

  if found then
    v_inserted := true;
    return jsonb_build_object(
      'status', 'claimed',
      'attempt_count', v_row.attempt_count,
      'claim_expires_at', v_row.claim_expires_at,
      'db_applied', v_row.db_applied,
      'inserted', true
    );
  end if;

  select * into v_row
  from public.stripe_webhook_events
  where id = v_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'reason', 'missing_row');
  end if;

  -- Never reopen a completed business operation.
  if v_row.db_applied = true
     or v_row.claim_state is null
     or v_row.claim_state = 'completed' then
    return jsonb_build_object(
      'status', 'already_completed',
      'db_applied', v_row.db_applied,
      'claim_state', v_row.claim_state
    );
  end if;

  -- Active lease held by another worker.
  if v_row.claim_state = 'processing'
     and v_row.claim_expires_at is not null
     and v_row.claim_expires_at > timezone('utc', now())
     and v_row.holder_key is distinct from v_holder then
    return jsonb_build_object(
      'status', 'busy',
      'claim_expires_at', v_row.claim_expires_at,
      'holder_key', v_row.holder_key
    );
  end if;

  -- Same holder still owns a valid lease: extend without bumping attempts.
  if v_row.claim_state = 'processing'
     and v_row.claim_expires_at is not null
     and v_row.claim_expires_at > timezone('utc', now())
     and v_row.holder_key is not distinct from v_holder then
    update public.stripe_webhook_events
    set
      claim_expires_at = timezone('utc', now()) + v_lease,
      event_type = case
        when coalesce(nullif(v_type, ''), '') = '' then event_type
        else v_type
      end,
      payload = case when p_payload is null then payload else p_payload end,
      accepted_at = coalesce(accepted_at, timezone('utc', now())),
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
        'lease_extended_at', timezone('utc', now()),
        'holder_key', v_holder
      )
    where id = v_id
    returning * into v_row;

    return jsonb_build_object(
      'status', 'claimed',
      'attempt_count', v_row.attempt_count,
      'claim_expires_at', v_row.claim_expires_at,
      'db_applied', v_row.db_applied,
      'extended', true
    );
  end if;

  -- Reclaim failed or expired lease. Never clear db_applied.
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
    payload = case when p_payload is null then payload else p_payload end,
    accepted_at = coalesce(accepted_at, timezone('utc', now())),
    processed_at = null,
    last_error = last_error,
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'last_claimed_at', timezone('utc', now()),
      'holder_key', v_holder,
      'reclaimed', true
    )
  where id = v_id
  returning * into v_row;

  return jsonb_build_object(
    'status', 'claimed',
    'attempt_count', v_row.attempt_count,
    'claim_expires_at', v_row.claim_expires_at,
    'db_applied', v_row.db_applied,
    'reclaimed', true,
    'inserted', v_inserted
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

  -- Sticky completion: never move completed/db_applied back to pending.
  if v_row.claim_state is null or v_row.claim_state = 'completed' or v_row.db_applied = true then
    update public.stripe_webhook_events
    set
      claim_state = 'completed',
      db_applied = case when p_db_applied then true else db_applied end,
      processed_at = coalesce(processed_at, timezone('utc', now())),
      claim_expires_at = null,
      last_error = null
    where id = v_id;
    return jsonb_build_object('status', 'already_completed', 'db_applied', true);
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
    last_error = null,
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
  v_err text := left(coalesce(p_error, ''), 500);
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

  -- Release lease immediately so recovery can reclaim. Never clear db_applied.
  update public.stripe_webhook_events
  set
    claim_state = 'failed',
    claim_expires_at = timezone('utc', now()),
    last_error = nullif(v_err, ''),
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'failed_at', timezone('utc', now()),
      'error', v_err
    )
  where id = v_id;

  return jsonb_build_object('status', 'failed');
end;
$$;

create or replace function public.list_recoverable_stripe_webhook_events(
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
  select coalesce(jsonb_agg(row_to_json(q)::jsonb order by q.sort_at), '[]'::jsonb)
  into v_items
  from (
    select
      e.id,
      e.event_type,
      e.claim_state,
      e.holder_key,
      e.claim_expires_at,
      e.attempt_count,
      e.db_applied,
      e.last_error,
      e.accepted_at,
      e.payload,
      coalesce(e.claim_expires_at, e.accepted_at, timezone('utc', now())) as sort_at
    from public.stripe_webhook_events e
    where e.db_applied = false
      and e.claim_state in ('processing', 'failed')
      and e.payload is not null
      and coalesce(e.attempt_count, 0) < v_max
      and (
        e.claim_state = 'failed'
        or e.claim_expires_at is null
        or e.claim_expires_at <= timezone('utc', now())
      )
    order by coalesce(e.claim_expires_at, e.accepted_at, timezone('utc', now())) asc
    limit v_limit
  ) q;

  return jsonb_build_object(
    'status', 'ok',
    'count', jsonb_array_length(v_items),
    'items', v_items
  );
end;
$$;

alter function public.claim_stripe_webhook_event(text, text, text, integer, jsonb) owner to postgres;
alter function public.complete_stripe_webhook_event(text, text, boolean) owner to postgres;
alter function public.fail_stripe_webhook_event(text, text, text) owner to postgres;
alter function public.list_recoverable_stripe_webhook_events(integer, integer) owner to postgres;

revoke all on function public.claim_stripe_webhook_event(text, text, text, integer, jsonb) from public, anon, authenticated;
revoke all on function public.complete_stripe_webhook_event(text, text, boolean) from public, anon, authenticated;
revoke all on function public.fail_stripe_webhook_event(text, text, text) from public, anon, authenticated;
revoke all on function public.list_recoverable_stripe_webhook_events(integer, integer) from public, anon, authenticated;

grant execute on function public.claim_stripe_webhook_event(text, text, text, integer, jsonb) to service_role;
grant execute on function public.complete_stripe_webhook_event(text, text, boolean) to service_role;
grant execute on function public.fail_stripe_webhook_event(text, text, text) to service_role;
grant execute on function public.list_recoverable_stripe_webhook_events(integer, integer) to service_role;

notify pgrst, 'reload schema';

commit;
