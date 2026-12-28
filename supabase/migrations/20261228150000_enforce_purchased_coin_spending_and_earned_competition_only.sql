alter table public.mc_coin_ledger drop column coin_bucket;
alter table public.mc_coin_ledger add column coin_bucket text generated always as (
 case when event_type in (
  'paystack_topup','assignment_refund','tutorial_access_purchase','assignment_question_fee','assignment_voice_fee',
  'teacher_naming','voice_explanation_request','video_vote','video_upload_voice_request','chat_voice_message',
  'advert_placement','research_submission','solution_written_purchase','solution_video_purchase'
 ) then 'purchased' else 'earned' end
) stored;
update public.mc_coin_wallets w set
 purchased_balance=least(w.balance,greatest(0,coalesce((select sum(l.coin_delta) from public.mc_coin_ledger l where l.user_id=w.user_id and l.coin_bucket='purchased'),0))),
 earned_balance=w.balance-least(w.balance,greatest(0,coalesce((select sum(l.coin_delta) from public.mc_coin_ledger l where l.user_id=w.user_id and l.coin_bucket='purchased'),0)));
CREATE OR REPLACE FUNCTION public._mc_wallet_post_transaction_apply(p_user_id uuid, p_coin_delta integer, p_event_type text, p_idempotency_key text, p_actor_user_id uuid DEFAULT NULL::uuid, p_source_type text DEFAULT NULL::text, p_source_id text DEFAULT NULL::text, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_wallet public.mc_coin_wallets;
  v_existing public.mc_coin_ledger;
  v_entry public.mc_coin_ledger;
  v_new_balance integer;
  v_new_purchased integer;
  v_new_earned integer;
  v_coin_bucket text;
  v_remaining integer;
  v_take integer;
  v_bonus record;
begin
  if p_user_id is null then raise exception 'A wallet owner is required' using errcode='22023'; end if;
  if p_coin_delta is null or p_coin_delta=0 then raise exception 'Coin delta must be non-zero' using errcode='22023'; end if;
  if p_event_type is null or p_event_type not in (
    'paystack_topup','lesson_reward','streak_reward','correct_answer_reward',
    'points_conversion','invite_reward','competition_entry','competition_reentry',
    'daily_practice','assignment_question_fee','assignment_voice_fee',
    'assignment_teacher_payout','assignment_refund','teacher_naming',
    'voice_explanation_request','video_vote','video_upload_voice_request',
    'chat_voice_message','advert_placement','research_submission',
    'solution_written_purchase','solution_video_purchase','tutorial_access_purchase','admin_adjustment','bonus_expiry','reversal'
  ) then raise exception 'Unsupported coin event type' using errcode='22023'; end if;
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) not between 8 and 200 then
    raise exception 'A valid idempotency key is required' using errcode='22023';
  end if;

  perform public.mc_expire_user_coin_bonuses(p_user_id);
  insert into public.mc_coin_wallets(user_id,balance) values(p_user_id,0)
  on conflict(user_id) do nothing;
  select * into v_wallet from public.mc_coin_wallets where user_id=p_user_id for update;
  select * into v_existing from public.mc_coin_ledger where user_id=p_user_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.coin_delta<>p_coin_delta or v_existing.event_type<>p_event_type
      or v_existing.actor_user_id is distinct from p_actor_user_id
      or v_existing.source_type is distinct from p_source_type
      or v_existing.source_id is distinct from p_source_id
      or v_existing.metadata is distinct from coalesce(p_metadata,'{}'::jsonb) then
      raise exception 'Idempotency key was already used for a different coin transaction' using errcode='23505';
    end if;
    return jsonb_build_object('ok',true,'duplicate',true,'transaction_id',v_existing.id,'balance',v_wallet.balance);
  end if;

  v_new_purchased := v_wallet.purchased_balance;
  v_new_earned := v_wallet.earned_balance;
  if p_coin_delta > 0 then
    if p_event_type in ('paystack_topup','assignment_refund') then
      v_coin_bucket := 'purchased';
      v_new_purchased := v_new_purchased + p_coin_delta;
    else
      v_coin_bucket := 'earned';
      v_new_earned := v_new_earned + p_coin_delta;
    end if;
  else
    if p_event_type in ('competition_entry','competition_reentry','bonus_expiry','admin_adjustment','reversal') then
      v_coin_bucket := 'earned';
      if p_event_type in ('competition_entry','competition_reentry') then
        v_remaining := -p_coin_delta;
        for v_bonus in
          select id,remaining_coins from public.mc_coin_bonus_grants
          where user_id=p_user_id and remaining_coins>0 and expires_at>now()
          order by expires_at,created_at
          for update
        loop
          exit when v_remaining<=0;
          v_take := least(v_remaining,v_bonus.remaining_coins);
          update public.mc_coin_bonus_grants set remaining_coins=remaining_coins-v_take where id=v_bonus.id;
          v_remaining := v_remaining-v_take;
        end loop;
      end if;
      v_new_earned := v_new_earned + p_coin_delta;
      if v_new_earned < 0 then raise exception 'Insufficient earned coins. Earned coins are reserved for competitions.' using errcode='22023'; end if;
    else
      v_coin_bucket := 'purchased';
      v_new_purchased := v_new_purchased + p_coin_delta;
      if v_new_purchased < 0 then raise exception 'Insufficient purchased coins. Purchase coins to use this service.' using errcode='22023'; end if;
    end if;
  end if;
  v_new_balance := v_new_purchased + v_new_earned;
  if v_new_balance < 0 then raise exception 'Insufficient coin balance' using errcode='22023'; end if;
  insert into public.mc_coin_ledger(
    user_id,actor_user_id,coin_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata
  ) values (
    p_user_id,p_actor_user_id,p_coin_delta,v_new_balance,p_event_type,p_idempotency_key,
    p_source_type,p_source_id,coalesce(p_metadata,'{}'::jsonb)
  ) returning * into v_entry;
  update public.mc_coin_wallets set balance=v_new_balance,purchased_balance=v_new_purchased,
    earned_balance=v_new_earned,updated_at=now() where user_id=p_user_id;
  return jsonb_build_object('ok',true,'duplicate',false,'transaction_id',v_entry.id,'balance',v_new_balance);
end;
$function$;
CREATE OR REPLACE FUNCTION public.mc_expire_user_coin_bonuses(p_user_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_grant record;
  v_wallet public.mc_coin_wallets%rowtype;
  v_balance integer;
  v_expired integer := 0;
begin
  for v_grant in
    select * from public.mc_coin_bonus_grants
    where user_id=p_user_id and remaining_coins>0 and expires_at<=now()
    order by expires_at,created_at
    for update
  loop
    select * into v_wallet from public.mc_coin_wallets where user_id=p_user_id for update;
    if not found then
      update public.mc_coin_bonus_grants set remaining_coins=0 where id=v_grant.id;
      continue;
    end if;
    if v_wallet.earned_balance < v_grant.remaining_coins then
      raise exception 'Bonus coin balance does not match the wallet';
    end if;
    v_balance := v_wallet.balance - v_grant.remaining_coins;
    update public.mc_coin_wallets set balance=v_balance,earned_balance=earned_balance-v_grant.remaining_coins,updated_at=now() where user_id=p_user_id;
    insert into public.mc_coin_ledger(
      user_id,actor_user_id,coin_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata
    ) values (
      p_user_id,null,-v_grant.remaining_coins,v_balance,'bonus_expiry',
      'bonus-expiry:'||v_grant.id::text,'bonus_expiry',v_grant.id::text,
      jsonb_build_object('grant_id',v_grant.id,'expired_at',v_grant.expires_at)
    ) on conflict(user_id,idempotency_key) do nothing;
    update public.mc_coin_bonus_grants set remaining_coins=0 where id=v_grant.id;
    v_expired := v_expired + v_grant.remaining_coins;
  end loop;
  return v_expired;
end;
$function$;
CREATE OR REPLACE FUNCTION public.mc_points_redeem_for_coins(p_user_id uuid, p_idempotency_key text, p_source_type text DEFAULT 'points_conversion'::text, p_source_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  set balance = v_coins_after, earned_balance = earned_balance + v_yield, updated_at = now()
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
$function$;
CREATE OR REPLACE FUNCTION public.mc_purchase_solution_access(p_user_id uuid, p_question_id uuid, p_access_kind text, p_idempotency_key text, p_video_solution_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  if not coalesce((select charges_enabled from public.mc_coin_charge_controls where id=true),false) then v_cost:=0; end if;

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

  if v_wallet.purchased_balance < v_cost then
    raise exception 'Insufficient coin balance' using errcode = '22023';
  end if;

  update public.mc_coin_wallets
  set balance = balance - v_cost, purchased_balance = purchased_balance - v_cost, updated_at = now()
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
$function$;
CREATE OR REPLACE FUNCTION public.mc_request_advert(p_sponsor text, p_message text, p_duration_days integer, p_priority smallint, p_audience text, p_paid boolean, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_user uuid := auth.uid();
 v_ad public.mc_adverts%rowtype;
 v_wallet public.mc_coin_wallets%rowtype;
 v_cost integer := case when coalesce(p_paid,false) then 30 else 0 end;
 v_existing public.mc_coin_ledger%rowtype;
 v_charges_enabled boolean;
begin
 select charges_enabled into v_charges_enabled from public.mc_coin_charge_controls where id=true;
 if not coalesce(v_charges_enabled,false) then v_cost:=0; end if;
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if length(btrim(coalesce(p_sponsor,''))) not between 1 and 200
   or length(btrim(coalesce(p_message,''))) not between 1 and 4000
   or p_duration_days not between 1 and 365
   or p_priority not between 0 and 10
   or coalesce(p_audience,'all') not in ('all','teachers','students','parents','ts','sp','tp')
   or length(btrim(coalesce(p_idempotency_key,''))) not between 8 and 200 then
   raise exception 'Advert details are invalid' using errcode='22023';
 end if;

 if v_cost > 0 then
   select * into v_existing from public.mc_coin_ledger
   where user_id=v_user and idempotency_key=p_idempotency_key;
   if v_existing.id is not null then
     if v_existing.event_type <> 'advert_placement' or v_existing.coin_delta <> -30 then
       raise exception 'Payment reference already used' using errcode='23505';
     end if;
     return jsonb_build_object('ok',true,'duplicate',true,'advert_id',v_existing.source_id,'balance',v_existing.balance_after);
   end if;
   select * into v_wallet from public.mc_coin_wallets where user_id=v_user for update;
   if not found or v_wallet.purchased_balance < v_cost then
     raise exception 'Not enough coins for this advert' using errcode='22023';
   end if;
 end if;

 insert into public.mc_adverts(owner_user_id,sponsor,message,audience,duration_days,priority,status)
 values(v_user,btrim(p_sponsor),btrim(p_message),coalesce(p_audience,'all'),p_duration_days,p_priority,
   case when v_cost>0 then 'scheduled' else 'requested' end)
 returning * into v_ad;

 if v_cost>0 then
   insert into public.mc_coin_ledger(user_id,actor_user_id,coin_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata)
   values(v_user,v_user,-v_cost,v_wallet.balance-v_cost,'advert_placement',p_idempotency_key,'advert',v_ad.id::text,
     jsonb_build_object('sponsor',v_ad.sponsor));
   update public.mc_coin_wallets set balance=balance-v_cost,purchased_balance=purchased_balance-v_cost,updated_at=now() where user_id=v_user;
 end if;

 return jsonb_build_object('ok',true,'duplicate',false,'advert_id',v_ad.id,'status',v_ad.status,'balance',
   case when v_cost>0 then v_wallet.balance-v_cost else null end);
end;
$function$;
CREATE OR REPLACE FUNCTION public.mc_request_video_clip_upload(p_clip_id uuid, p_note text, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user uuid:=auth.uid(); v_clip public.mc_video_clips%rowtype; v_wallet public.mc_coin_wallets%rowtype; v_existing public.mc_coin_ledger%rowtype; v_cost integer:=10; v_charges_enabled boolean;
begin
 select charges_enabled into v_charges_enabled from public.mc_coin_charge_controls where id=true;
 if not coalesce(v_charges_enabled,false) then v_cost:=0; end if;
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if length(btrim(coalesce(p_idempotency_key,''))) not between 8 and 200 then raise exception 'Invalid payment reference' using errcode='22023'; end if;
 select * into v_clip from public.mc_video_clips where id=p_clip_id and owner_user_id=v_user and status='approved' for update;
 if not found then raise exception 'Only the owner of an approved clip can request upload' using errcode='42501'; end if;
 select * into v_existing from public.mc_coin_ledger where user_id=v_user and idempotency_key=p_idempotency_key;
 if v_existing.id is not null then
  if v_existing.event_type<>'video_upload_voice_request' or v_existing.source_id<>p_clip_id::text then raise exception 'Payment reference already used' using errcode='23505'; end if;
  select * into v_wallet from public.mc_coin_wallets where user_id=v_user;
  return jsonb_build_object('ok',true,'duplicate',true,'balance',coalesce(v_wallet.balance,0));
 end if;
 select * into v_wallet from public.mc_coin_wallets where user_id=v_user for update;
 if v_cost>0 and (not found or v_wallet.purchased_balance<v_cost) then raise exception 'The upload request voice costs 10 coins' using errcode='22023'; end if;
 update public.mc_video_clips set upload_request_note=left(btrim(coalesce(p_note,'')),1000),upload_requested_at=now()
 where id=p_clip_id;
 if v_cost>0 then
  insert into public.mc_coin_ledger(user_id,actor_user_id,coin_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata)
  values(v_user,v_user,-v_cost,v_wallet.balance-v_cost,'video_upload_voice_request',p_idempotency_key,'video_clip',p_clip_id::text,'{}'::jsonb);
  update public.mc_coin_wallets set balance=balance-v_cost,purchased_balance=purchased_balance-v_cost,updated_at=now() where user_id=v_user;
 end if;
 return jsonb_build_object('ok',true,'duplicate',false,'balance',coalesce(v_wallet.balance,0)-v_cost,'charged',v_cost>0);
end;
$function$;
CREATE OR REPLACE FUNCTION public.mc_vote_video_clip(p_clip_id uuid, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_wallet public.mc_coin_wallets%rowtype;
  v_clip public.mc_video_clips%rowtype;
  v_existing public.mc_coin_ledger%rowtype;
  v_cost integer := 10;
  v_charges_enabled boolean;
BEGIN
  SELECT charges_enabled INTO v_charges_enabled
  FROM public.mc_coin_charge_controls WHERE id = true;
  IF NOT coalesce(v_charges_enabled, false) THEN v_cost := 0; END IF;

  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING errcode = '42501';
  END IF;
  IF length(btrim(coalesce(p_idempotency_key, ''))) NOT BETWEEN 8 AND 200 THEN
    RAISE EXCEPTION 'Invalid payment reference' USING errcode = '22023';
  END IF;
  IF NOT (
    EXISTS (
      SELECT 1 FROM public.user_roles r
      WHERE r.user_id = v_user AND lower(r.role) = 'teacher'
    )
    OR public.mc_current_user_has_role(ARRAY['lead','lead_admin','director','admin','manager'])
  ) THEN
    RAISE EXCEPTION 'Teachers and globally authorised staff vote on videos' USING errcode = '42501';
  END IF;

  SELECT * INTO v_clip
  FROM public.mc_video_clips
  WHERE id = p_clip_id AND status IN ('approved','uploaded')
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This clip is not open for voting' USING errcode = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.mc_video_clip_votes
    WHERE clip_id = p_clip_id AND user_id = v_user
  ) THEN
    SELECT * INTO v_wallet FROM public.mc_coin_wallets WHERE user_id = v_user;
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'balance', coalesce(v_wallet.balance, 0));
  END IF;

  SELECT * INTO v_existing
  FROM public.mc_coin_ledger
  WHERE user_id = v_user AND idempotency_key = p_idempotency_key;
  IF v_existing.id IS NOT NULL THEN
    RAISE EXCEPTION 'Payment reference already used' USING errcode = '23505';
  END IF;

  IF v_cost > 0 THEN
    SELECT * INTO v_wallet
    FROM public.mc_coin_wallets WHERE user_id = v_user FOR UPDATE;
    IF NOT FOUND OR v_wallet.purchased_balance < v_cost THEN
      RAISE EXCEPTION 'Not enough coins to vote' USING errcode = '22023';
    END IF;
  ELSE
    SELECT * INTO v_wallet FROM public.mc_coin_wallets WHERE user_id = v_user;
  END IF;

  INSERT INTO public.mc_video_clip_votes(clip_id, user_id)
  VALUES (p_clip_id, v_user);

  IF v_cost > 0 THEN
    INSERT INTO public.mc_coin_ledger(
      user_id, actor_user_id, coin_delta, balance_after, event_type,
      idempotency_key, source_type, source_id, metadata
    ) VALUES (
      v_user, v_user, -v_cost, v_wallet.balance - v_cost, 'video_vote',
      p_idempotency_key, 'video_clip', p_clip_id::text, '{}'::jsonb
    );
    UPDATE public.mc_coin_wallets
    SET balance = balance - v_cost, purchased_balance = purchased_balance - v_cost, updated_at = now()
    WHERE user_id = v_user;
  END IF;

  RETURN jsonb_build_object(
    'ok', true, 'duplicate', false,
    'balance', coalesce(v_wallet.balance, 0) - v_cost,
    'charged', v_cost > 0
  );
END;
$function$;