-- Mathematics Clinic: server-owned coin wallet and append-only ledger foundation.
-- REVIEW ONLY. Do not apply to staging or production without separate owner approval.
-- No balances are imported from browser/localStorage: those values are not authoritative.

create table if not exists public.mc_coin_wallets (
  user_id uuid primary key references auth.users(id) on delete restrict,
  balance integer not null default 0 check (balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mc_coin_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  coin_delta integer not null check (coin_delta <> 0),
  balance_after integer not null check (balance_after >= 0),
  event_type text not null check (event_type in (
    'paystack_topup',
    'lesson_reward',
    'streak_reward',
    'correct_answer_reward',
    'points_conversion',
    'invite_reward',
    'competition_entry',
    'competition_reentry',
    'daily_practice',
    'assignment_question_fee',
    'assignment_voice_fee',
    'assignment_teacher_payout',
    'assignment_refund',
    'teacher_naming',
    'voice_explanation_request',
    'video_vote',
    'video_upload_voice_request',
    'chat_voice_message',
    'advert_placement',
    'research_submission',
    'solution_written_purchase',
    'solution_video_purchase',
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

create index if not exists mc_coin_ledger_user_created_idx
  on public.mc_coin_ledger(user_id, created_at desc);
create index if not exists mc_coin_ledger_source_idx
  on public.mc_coin_ledger(source_type, source_id)
  where source_type is not null;

-- Preserve the approved package values as server-controlled settings.
-- The Friday bonus is disabled by default. No payment endpoint is enabled by this table.
create table if not exists public.mc_coin_wallet_settings (
  id boolean primary key default true check (id),
  currency text not null default 'NGN' check (currency = 'NGN'),
  small_package_price_kobo integer not null default 10000 check (small_package_price_kobo > 0),
  small_package_coins integer not null default 100 check (small_package_coins > 0),
  large_package_price_kobo integer not null default 19000 check (large_package_price_kobo > 0),
  large_package_coins integer not null default 200 check (large_package_coins > 0),
  friday_promo_enabled boolean not null default false,
  friday_bonus_coins_per_100 integer not null default 20 check (friday_bonus_coins_per_100 >= 0),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.mc_coin_wallet_settings (id)
values (true)
on conflict (id) do nothing;

-- Wallet balances and ledger history are readable only by the owner.
-- There are deliberately no client-side write policies or grants.
alter table public.mc_coin_wallets enable row level security;
alter table public.mc_coin_ledger enable row level security;
alter table public.mc_coin_wallet_settings enable row level security;

drop policy if exists mc_coin_wallet_owner_read on public.mc_coin_wallets;
create policy mc_coin_wallet_owner_read on public.mc_coin_wallets
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists mc_coin_ledger_owner_read on public.mc_coin_ledger;
create policy mc_coin_ledger_owner_read on public.mc_coin_ledger
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists mc_coin_settings_authenticated_read on public.mc_coin_wallet_settings;
create policy mc_coin_settings_authenticated_read on public.mc_coin_wallet_settings
for select to authenticated using (true);

drop policy if exists mc_coin_settings_global_director_update on public.mc_coin_wallet_settings;
create policy mc_coin_settings_global_director_update on public.mc_coin_wallet_settings
for update to authenticated
using (public.mc_is_global_director())
with check (public.mc_is_global_director());

revoke all on public.mc_coin_wallets from anon, authenticated;
revoke all on public.mc_coin_ledger from anon, authenticated;
revoke all on public.mc_coin_wallet_settings from anon;
grant select on public.mc_coin_wallets to authenticated;
grant select on public.mc_coin_ledger to authenticated;
grant select, update on public.mc_coin_wallet_settings to authenticated;

-- Ledger rows are immutable. Corrections must be compensating reversal entries.
create or replace function public.mc_reject_coin_ledger_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Coin ledger is append-only; write a compensating reversal'
    using errcode = '55000';
end;
$$;

drop trigger if exists mc_coin_ledger_immutable on public.mc_coin_ledger;
create trigger mc_coin_ledger_immutable
before update or delete on public.mc_coin_ledger
for each row execute function public.mc_reject_coin_ledger_mutation();

drop trigger if exists mc_coin_wallets_set_updated_at on public.mc_coin_wallets;
create trigger mc_coin_wallets_set_updated_at
before update on public.mc_coin_wallets
for each row execute function public.set_updated_at();

drop trigger if exists mc_coin_wallet_settings_set_updated_at on public.mc_coin_wallet_settings;
create trigger mc_coin_wallet_settings_set_updated_at
before update on public.mc_coin_wallet_settings
for each row execute function public.set_updated_at();

-- Atomic, idempotent wallet posting primitive.
-- Only a trusted Edge Function using the service_role may call this function.
-- It does not verify Paystack; the caller must verify payment before a top-up credit.
create or replace function public.mc_wallet_post_transaction(
  p_user_id uuid,
  p_coin_delta integer,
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
  v_wallet public.mc_coin_wallets;
  v_existing public.mc_coin_ledger;
  v_entry public.mc_coin_ledger;
  v_new_balance integer;
begin
  if p_user_id is null then
    raise exception 'A wallet owner is required' using errcode = '22023';
  end if;
  if p_coin_delta is null or p_coin_delta = 0 then
    raise exception 'Coin delta must be non-zero' using errcode = '22023';
  end if;
  if p_event_type is null or p_event_type not in (
    'paystack_topup','lesson_reward','streak_reward','correct_answer_reward',
    'points_conversion','invite_reward','competition_entry','competition_reentry',
    'daily_practice','assignment_question_fee','assignment_voice_fee',
    'assignment_teacher_payout','assignment_refund','teacher_naming',
    'voice_explanation_request','video_vote','video_upload_voice_request',
    'chat_voice_message','advert_placement','research_submission',
    'solution_written_purchase','solution_video_purchase','admin_adjustment','reversal'
  ) then
    raise exception 'Unsupported coin event type' using errcode = '22023';
  end if;
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) not between 8 and 200 then
    raise exception 'A valid idempotency key is required' using errcode = '22023';
  end if;

  insert into public.mc_coin_wallets (user_id, balance)
  values (p_user_id, 0)
  on conflict (user_id) do nothing;

  select * into v_wallet
  from public.mc_coin_wallets
  where user_id = p_user_id
  for update;

  select * into v_existing
  from public.mc_coin_ledger
  where user_id = p_user_id
    and idempotency_key = p_idempotency_key;

  if found then
    -- Replays are duplicates only when the original request has the same
    -- financial meaning. Reusing a key for a different debit/credit must fail.
    if v_existing.coin_delta <> p_coin_delta
       or v_existing.event_type <> p_event_type
       or v_existing.actor_user_id is distinct from p_actor_user_id
       or v_existing.source_type is distinct from p_source_type
       or v_existing.source_id is distinct from p_source_id
       or v_existing.metadata is distinct from coalesce(p_metadata, '{}'::jsonb) then
      raise exception 'Idempotency key was already used for a different coin transaction'
        using errcode = '23505';
    end if;
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'transaction_id', v_existing.id,
      'balance', v_wallet.balance
    );
  end if;

  v_new_balance := v_wallet.balance + p_coin_delta;
  if v_new_balance < 0 then
    raise exception 'Insufficient coin balance' using errcode = '22023';
  end if;

  insert into public.mc_coin_ledger (
    user_id, actor_user_id, coin_delta, balance_after, event_type,
    idempotency_key, source_type, source_id, metadata
  )
  values (
    p_user_id, p_actor_user_id, p_coin_delta, v_new_balance, p_event_type,
    p_idempotency_key, p_source_type, p_source_id, coalesce(p_metadata, '{}'::jsonb)
  )
  returning * into v_entry;

  update public.mc_coin_wallets
  set balance = v_new_balance, updated_at = now()
  where user_id = p_user_id;

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'transaction_id', v_entry.id,
    'balance', v_new_balance
  );
end;
$$;

revoke all on function public.mc_wallet_post_transaction(
  uuid, integer, text, text, uuid, text, text, jsonb
) from public, anon, authenticated;
grant execute on function public.mc_wallet_post_transaction(
  uuid, integer, text, text, uuid, text, text, jsonb
) to service_role;

comment on function public.mc_wallet_post_transaction(
  uuid, integer, text, text, uuid, text, text, jsonb
) is 'Trusted server-only atomic coin debit/credit. Caller must authorize event and verify external payment before crediting.';

-- No automatic balance import is performed. Existing local demo balances are not
-- authoritative funds and must not be copied into this wallet without an approved,
-- auditable migration source and reconciliation process.
