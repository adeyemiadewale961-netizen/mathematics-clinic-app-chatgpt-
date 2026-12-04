-- Mathematics Clinic: atomically purchase written or video solution access.
-- REVIEW ONLY. Do not apply without separate owner approval.
-- Written solution pricing is intentionally unset until the Director configures it.

alter table public.mc_question_bank_settings
  add column if not exists written_solution_coin_cost integer
  check (written_solution_coin_cost is null or written_solution_coin_cost >= 0);

-- The original UNIQUE constraint treats NULL video IDs as distinct in PostgreSQL.
-- Replace it with partial indexes so a student can never be charged twice for
-- the same written solution or the same individual video.
alter table public.mc_solution_access_grants
  drop constraint if exists mc_solution_access_grants_user_id_question_id_access_kind_video_solution_id_key;

create unique index if not exists mc_solution_written_once_idx
  on public.mc_solution_access_grants(user_id, question_id)
  where access_kind = 'written' and video_solution_id is null;

create unique index if not exists mc_solution_video_once_idx
  on public.mc_solution_access_grants(user_id, question_id, video_solution_id)
  where access_kind = 'video' and video_solution_id is not null;

create or replace function public.mc_purchase_solution_access(
  p_user_id uuid,
  p_question_id uuid,
  p_access_kind text,
  p_idempotency_key text,
  p_video_solution_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_question public.mc_question_bank;
  v_solution public.mc_question_solutions;
  v_video public.mc_video_solutions;
  v_wallet public.mc_coin_wallets;
  v_grant public.mc_solution_access_grants;
  v_existing public.mc_coin_ledger;
  v_cost integer;
  v_balance integer;
  v_written_released boolean;
begin
  if p_user_id is null or p_question_id is null then
    raise exception 'A signed-in user and question are required' using errcode = '22023';
  end if;
  if p_access_kind is null or p_access_kind not in ('written', 'video') then
    raise exception 'Unsupported solution access type' using errcode = '22023';
  end if;
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) not between 8 and 200 then
    raise exception 'A valid purchase reference is required' using errcode = '22023';
  end if;
  if (p_access_kind = 'written' and p_video_solution_id is not null)
     or (p_access_kind = 'video' and p_video_solution_id is null) then
    raise exception 'The selected solution reference is invalid' using errcode = '22023';
  end if;

  select * into v_question from public.mc_question_bank
  where id = p_question_id and status = 'approved';
  if not found then
    raise exception 'This question is not available' using errcode = '22023';
  end if;

  if p_access_kind = 'written' then
    select written_solutions_released, written_solution_coin_cost
      into v_written_released, v_cost
    from public.mc_question_bank_settings where id = true;
    if coalesce(v_written_released, false) is not true then
      raise exception 'Written solutions are not currently released' using errcode = '55000';
    end if;
    if v_cost is null then
      raise exception 'Written solution pricing has not been configured' using errcode = '55000';
    end if;
    select * into v_solution from public.mc_question_solutions
    where question_id = p_question_id and status = 'approved';
    if not found then
      raise exception 'An approved written solution is not available' using errcode = '55000';
    end if;
  else
    select * into v_video from public.mc_video_solutions
    where id = p_video_solution_id and question_id = p_question_id and is_available = true;
    if not found then
      raise exception 'This video solution is not available' using errcode = '55000';
    end if;
    v_cost := v_video.coin_cost;
  end if;

  -- A previous purchase of this exact solution grants access without a second charge.
  if p_access_kind = 'written' then
    select * into v_grant from public.mc_solution_access_grants
    where user_id = p_user_id and question_id = p_question_id
      and access_kind = 'written' and video_solution_id is null;
  else
    select * into v_grant from public.mc_solution_access_grants
    where user_id = p_user_id and question_id = p_question_id
      and access_kind = 'video' and video_solution_id = p_video_solution_id;
  end if;
  if found then
    select balance into v_balance from public.mc_coin_wallets where user_id = p_user_id;
    return jsonb_build_object('ok', true, 'already_owned', true,
      'grant_id', v_grant.id, 'coin_balance', coalesce(v_balance, 0), 'coin_cost', 0);
  end if;

  if v_cost = 0 then
    insert into public.mc_coin_wallets(user_id, balance)
    values (p_user_id, 0) on conflict (user_id) do nothing;
    select balance into v_balance from public.mc_coin_wallets where user_id = p_user_id;
    insert into public.mc_solution_access_grants(
      user_id, question_id, access_kind, video_solution_id, coin_cost
    ) values (
      p_user_id, p_question_id, p_access_kind, p_video_solution_id, 0
    ) returning * into v_grant;
    return jsonb_build_object('ok', true, 'already_owned', false,
      'grant_id', v_grant.id, 'coin_balance', v_balance, 'coin_cost', 0);
  end if;

  insert into public.mc_coin_wallets(user_id, balance)
  values (p_user_id, 0) on conflict (user_id) do nothing;
  select * into v_wallet from public.mc_coin_wallets
  where user_id = p_user_id for update;

  select * into v_existing from public.mc_coin_ledger
  where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.event_type <> (case when p_access_kind = 'written'
        then 'solution_written_purchase' else 'solution_video_purchase' end)
       or v_existing.coin_delta <> -v_cost
       or v_existing.source_type <> 'solution_access'
       or v_existing.source_id <> p_question_id::text
       or v_existing.metadata ->> 'access_kind' <> p_access_kind
       or v_existing.metadata ->> 'video_solution_id' is distinct from coalesce(p_video_solution_id::text, '') then
      raise exception 'Purchase reference was already used for a different transaction' using errcode = '23505';
    end if;
    if p_access_kind = 'written' then
      select * into v_grant from public.mc_solution_access_grants
      where user_id = p_user_id and question_id = p_question_id and access_kind = 'written';
    else
      select * into v_grant from public.mc_solution_access_grants
      where user_id = p_user_id and question_id = p_question_id
        and access_kind = 'video' and video_solution_id = p_video_solution_id;
    end if;
    if not found then
      raise exception 'The earlier debit has no matching access grant; contact support' using errcode = '55000';
    end if;
    return jsonb_build_object('ok', true, 'already_owned', true,
      'grant_id', v_grant.id, 'coin_balance', v_wallet.balance, 'coin_cost', 0);
  end if;

  if v_wallet.balance < v_cost then
    raise exception 'Insufficient coin balance' using errcode = '22023';
  end if;

  update public.mc_coin_wallets
  set balance = balance - v_cost, updated_at = now()
  where user_id = p_user_id returning balance into v_balance;

  insert into public.mc_coin_ledger(
    user_id, coin_delta, balance_after, event_type, idempotency_key,
    source_type, source_id, metadata
  ) values (
    p_user_id, -v_cost, v_balance,
    case when p_access_kind = 'written' then 'solution_written_purchase' else 'solution_video_purchase' end,
    p_idempotency_key, 'solution_access', p_question_id::text,
    jsonb_build_object('access_kind', p_access_kind,
      'video_solution_id', coalesce(p_video_solution_id::text, ''),
      'coin_cost', v_cost)
  );

  insert into public.mc_solution_access_grants(
    user_id, question_id, access_kind, video_solution_id, coin_cost
  ) values (
    p_user_id, p_question_id, p_access_kind, p_video_solution_id, v_cost
  ) returning * into v_grant;

  return jsonb_build_object('ok', true, 'already_owned', false,
    'grant_id', v_grant.id, 'coin_balance', v_balance, 'coin_cost', v_cost);
end;
$$;

revoke all on function public.mc_purchase_solution_access(uuid, uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.mc_purchase_solution_access(uuid, uuid, text, text, uuid)
  to service_role;

comment on function public.mc_purchase_solution_access(uuid, uuid, text, text, uuid)
is 'Trusted atomic debit-and-grant for an approved written or available video solution. Invoked only after Edge Function verifies the signed-in user.';
