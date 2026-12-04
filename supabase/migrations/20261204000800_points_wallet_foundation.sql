-- Mathematics Clinic: server-owned points account and atomic points-to-coins conversion.
-- REVIEW ONLY. Do not apply to staging or production without separate owner approval.
-- Existing browser points are demo/local state and are intentionally not imported.

alter table public.mc_coin_wallet_settings
  add column if not exists points_required_per_conversion integer not null default 1000
    check (points_required_per_conversion > 0),
  add column if not exists coins_per_conversion integer not null default 50
    check (coins_per_conversion > 0);

create table if not exists public.mc_points_accounts (
  user_id uuid primary key references auth.users(id) on delete restrict,
  balance integer not null default 0 check (balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mc_points_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  points_delta integer not null check (points_delta <> 0),
  balance_after integer not null check (balance_after >= 0),
  event_type text not null check (event_type in (
    'correct_answer_reward',
    'competition_completion_reward',
    'lesson_reward',
    'points_conversion',
    'admin_adjustment',
    'reversal'
  )),
  idempotency_key text not null check (length(btrim(idempotency_key)) between 8 and 200),
  source_type text,
  source_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create index if not exists mc_points_ledger_user_created_idx
  on public.mc_points_ledger(user_id, created_at desc);

alter table public.mc_points_accounts enable row level security;
alter table public.mc_points_ledger enable row level security;

drop policy if exists mc_points_account_owner_read on public.mc_points_accounts;
create policy mc_points_account_owner_read on public.mc_points_accounts
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists mc_points_ledger_owner_read on public.mc_points_ledger;
create policy mc_points_ledger_owner_read on public.mc_points_ledger
for select to authenticated
using (user_id = (select auth.uid()));

revoke all on public.mc_points_accounts from anon, authenticated;
revoke all on public.mc_points_ledger from anon, authenticated;
grant select on public.mc_points_accounts to authenticated;
grant select on public.mc_points_ledger to authenticated;

create or replace function public.mc_reject_points_ledger_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Points ledger is append-only; write a compensating reversal'
    using errcode = '55000';
end;
$$;

drop trigger if exists mc_points_ledger_immutable on public.mc_points_ledger;
create trigger mc_points_ledger_immutable
before update or delete on public.mc_points_ledger
for each row execute function public.mc_reject_points_ledger_mutation();

drop trigger if exists mc_points_accounts_set_updated_at on public.mc_points_accounts;
create trigger mc_points_accounts_set_updated_at
before update on public.mc_points_accounts
for each row execute function public.set_updated_at();

-- Trusted server-side points credit/debit primitive. It is not callable by clients.
create or replace function public.mc_points_post_transaction(
  p_user_id uuid,
  p_points_delta integer,
  p_event_type text,
  p_idempotency_key text,
  p_actor_user_id uuid default null,
  p_source_type text default null,
  p_source_id text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.mc_points_accounts;
  v_existing public.mc_points_ledger;
  v_entry public.mc_points_ledger;
  v_new_balance integer;
begin
  if p_user_id is null or p_points_delta is null or p_points_delta = 0 then
    raise exception 'A user and non-zero points delta are required' using errcode = '22023';
  end if;
  if p_event_type is null or p_event_type not in (
    'correct_answer_reward','competition_completion_reward','lesson_reward',
    'points_conversion','admin_adjustment','reversal'
  ) then
    raise exception 'Unsupported points event type' using errcode = '22023';
  end if;
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) not between 8 and 200 then
    raise exception 'A valid idempotency key is required' using errcode = '22023';
  end if;

  insert into public.mc_points_accounts (user_id, balance)
  values (p_user_id, 0)
  on conflict (user_id) do nothing;

  select * into v_account
  from public.mc_points_accounts
  where user_id = p_user_id
  for update;

  select * into v_existing
  from public.mc_points_ledger
  where user_id = p_user_id and idempotency_key = p_idempotency_key;

  if found then
    -- Do not let a reused key silently acknowledge a different points event.
    if v_existing.points_delta <> p_points_delta
       or v_existing.event_type <> p_event_type
       or v_existing.actor_user_id is distinct from p_actor_user_id
       or v_existing.source_type is distinct from p_source_type
       or v_existing.source_id is distinct from p_source_id
       or v_existing.metadata is distinct from coalesce(p_metadata, '{}'::jsonb) then
      raise exception 'Idempotency key was already used for a different points transaction'
        using errcode = '23505';
    end if;
    return jsonb_build_object(
      'ok', true, 'duplicate', true,
      'transaction_id', v_existing.id, 'balance', v_account.balance
    );
  end if;

  v_new_balance := v_account.balance + p_points_delta;
  if v_new_balance < 0 then
    raise exception 'Insufficient points balance' using errcode = '22023';
  end if;

  insert into public.mc_points_ledger (
    user_id, actor_user_id, points_delta, balance_after, event_type,
    idempotency_key, source_type, source_id, metadata
  ) values (
    p_user_id, p_actor_user_id, p_points_delta, v_new_balance, p_event_type,
    p_idempotency_key, p_source_type, p_source_id, coalesce(p_metadata, '{}'::jsonb)
  ) returning * into v_entry;

  update public.mc_points_accounts
  set balance = v_new_balance, updated_at = now()
  where user_id = p_user_id;

  return jsonb_build_object(
    'ok', true, 'duplicate', false,
    'transaction_id', v_entry.id, 'balance', v_new_balance
  );
end;
$$;

revoke all on function public.mc_points_post_transaction(
  uuid, integer, text, text, uuid, text, text, jsonb
) from public, anon, authenticated;
grant execute on function public.mc_points_post_transaction(
  uuid, integer, text, text, uuid, text, text, jsonb
) to service_role;

-- Redeem points and credit coins in one database transaction.
-- The conversion ratio is read from server-owned settings, never from the browser.
create or replace function public.mc_points_redeem_for_coins(
  p_user_id uuid,
  p_idempotency_key text,
  p_source_type text default 'points_conversion',
  p_source_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_points public.mc_points_accounts;
  v_coins public.mc_coin_wallets;
  v_existing_points public.mc_points_ledger;
  v_existing_coins public.mc_coin_ledger;
  v_required integer;
  v_yield integer;
  v_points_after integer;
  v_coins_after integer;
  v_points_entry public.mc_points_ledger;
  v_coin_entry public.mc_coin_ledger;
begin
  if p_user_id is null then
    raise exception 'A wallet owner is required' using errcode = '22023';
  end if;
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) not between 8 and 200 then
    raise exception 'A valid idempotency key is required' using errcode = '22023';
  end if;

  select points_required_per_conversion, coins_per_conversion
    into v_required, v_yield
  from public.mc_coin_wallet_settings
  where id = true;

  if v_required is null or v_yield is null then
    raise exception 'Points conversion settings are missing' using errcode = '55000';
  end if;

  insert into public.mc_points_accounts (user_id, balance)
  values (p_user_id, 0) on conflict (user_id) do nothing;
  insert into public.mc_coin_wallets (user_id, balance)
  values (p_user_id, 0) on conflict (user_id) do nothing;

  -- Lock in a consistent order before checking idempotency and balances.
  select * into v_points from public.mc_points_accounts
  where user_id = p_user_id for update;
  select * into v_coins from public.mc_coin_wallets
  where user_id = p_user_id for update;

  select * into v_existing_points from public.mc_points_ledger
  where user_id = p_user_id and idempotency_key = p_idempotency_key;
  select * into v_existing_coins from public.mc_coin_ledger
  where user_id = p_user_id and idempotency_key = p_idempotency_key;

  if v_existing_points.id is not null or v_existing_coins.id is not null then
    -- A conversion must have both matching ledger legs. Never silently treat a
    -- key collision with an unrelated transaction as a completed conversion.
    if v_existing_points.id is null
       or v_existing_coins.id is null
       or v_existing_points.event_type <> 'points_conversion'
       or v_existing_coins.event_type <> 'points_conversion'
       or v_existing_points.points_delta >= 0
       or v_existing_coins.coin_delta <= 0
       or v_existing_points.source_type is distinct from p_source_type
       or v_existing_coins.source_type is distinct from p_source_type
       or v_existing_points.source_id is distinct from p_source_id
       or v_existing_coins.source_id is distinct from p_source_id
       or (v_existing_points.metadata ->> 'coins_credited')::integer <> v_existing_coins.coin_delta
       or (v_existing_coins.metadata ->> 'points_spent')::integer <> -v_existing_points.points_delta then
      raise exception 'Idempotency reference is already used by another or incomplete transaction'
        using errcode = '23505';
    end if;
    return jsonb_build_object(
      'ok', true, 'duplicate', true,
      'points_balance', v_points.balance,
      'coin_balance', v_coins.balance
    );
  end if;

  if v_points.balance < v_required then
    raise exception 'Insufficient points balance' using errcode = '22023';
  end if;

  v_points_after := v_points.balance - v_required;
  v_coins_after := v_coins.balance + v_yield;

  insert into public.mc_points_ledger (
    user_id, points_delta, balance_after, event_type, idempotency_key,
    source_type, source_id, metadata
  ) values (
    p_user_id, -v_required, v_points_after, 'points_conversion',
    p_idempotency_key, p_source_type, p_source_id,
    jsonb_build_object('coins_credited', v_yield)
  ) returning * into v_points_entry;

  insert into public.mc_coin_ledger (
    user_id, coin_delta, balance_after, event_type, idempotency_key,
    source_type, source_id, metadata
  ) values (
    p_user_id, v_yield, v_coins_after, 'points_conversion',
    p_idempotency_key, p_source_type, p_source_id,
    jsonb_build_object('points_spent', v_required)
  ) returning * into v_coin_entry;

  update public.mc_points_accounts
  set balance = v_points_after, updated_at = now()
  where user_id = p_user_id;
  update public.mc_coin_wallets
  set balance = v_coins_after, updated_at = now()
  where user_id = p_user_id;

  return jsonb_build_object(
    'ok', true, 'duplicate', false,
    'points_transaction_id', v_points_entry.id,
    'coin_transaction_id', v_coin_entry.id,
    'points_balance', v_points_after,
    'coin_balance', v_coins_after,
    'points_spent', v_required,
    'coins_credited', v_yield
  );
end;
$$;

revoke all on function public.mc_points_redeem_for_coins(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.mc_points_redeem_for_coins(uuid, text, text, text)
  to service_role;

comment on function public.mc_points_redeem_for_coins(uuid, text, text, text)
is 'Trusted server-only atomic points-to-coins conversion using server-controlled conversion settings.';
