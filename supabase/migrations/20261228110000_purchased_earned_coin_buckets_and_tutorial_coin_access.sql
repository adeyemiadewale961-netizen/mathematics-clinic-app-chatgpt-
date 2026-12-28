alter table public.mc_coin_wallets
 add column if not exists purchased_balance integer not null default 0 check(purchased_balance>=0),
 add column if not exists earned_balance integer not null default 0 check(earned_balance>=0);
alter table public.mc_coin_ledger add column if not exists coin_bucket text generated always as
 (case when event_type in ('paystack_topup','assignment_refund','tutorial_access_purchase') then 'purchased' else 'earned' end) stored;
update public.mc_coin_wallets w set
 purchased_balance=least(w.balance,greatest(0,coalesce((select sum(l.coin_delta) from public.mc_coin_ledger l where l.user_id=w.user_id and l.coin_bucket='purchased'),0))),
 earned_balance=w.balance-least(w.balance,greatest(0,coalesce((select sum(l.coin_delta) from public.mc_coin_ledger l where l.user_id=w.user_id and l.coin_bucket='purchased'),0)));
alter table public.mc_coin_wallets drop constraint if exists mc_coin_wallets_bucket_total_check;
alter table public.mc_coin_wallets add constraint mc_coin_wallets_bucket_total_check check(balance=purchased_balance+earned_balance);
alter table public.mc_coin_ledger drop constraint if exists mc_coin_ledger_event_type_check;
alter table public.mc_coin_ledger add constraint mc_coin_ledger_event_type_check check(event_type=any(array[
'paystack_topup','lesson_reward','streak_reward','correct_answer_reward','points_conversion','invite_reward','competition_entry','competition_reentry','daily_practice','assignment_question_fee','assignment_voice_fee','assignment_teacher_payout','assignment_refund','teacher_naming','voice_explanation_request','video_vote','video_upload_voice_request','chat_voice_message','advert_placement','research_submission','solution_written_purchase','solution_video_purchase','tutorial_access_purchase','admin_adjustment','bonus_expiry','reversal']));
alter table public.mc_teacher_tutorial_sessions add column if not exists coin_price integer not null default 0 check(coin_price>=0);
alter table public.mc_teacher_tutorial_student_payments add column if not exists coin_amount integer not null default 0 check(coin_amount>=0);
alter table public.mc_paystack_payments add column if not exists payer_user_id uuid references auth.users(id) on delete restrict;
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
    if p_event_type in ('paystack_topup','assignment_refund')
       or (p_event_type='reversal' and coalesce(p_metadata->>'coin_bucket','earned')='purchased') then
      v_coin_bucket := 'purchased';
      v_new_purchased := v_new_purchased + p_coin_delta;
    else
      v_coin_bucket := 'earned';
      v_new_earned := v_new_earned + p_coin_delta;
    end if;
  else
    if p_event_type in ('competition_entry','competition_reentry','bonus_expiry') then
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
create or replace function public.mc_purchase_tutorial_access_with_coins(
  p_student_user_id uuid, p_session_id uuid, p_actor_user_id uuid, p_payer_role text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_session public.mc_teacher_tutorial_sessions; v_invite public.mc_teacher_tutorial_session_invites;
  v_price integer; v_post jsonb; v_reference text;
begin
  if p_student_user_id is null or p_session_id is null or p_actor_user_id is null
     or p_payer_role not in ('student','parent') then raise exception 'Invalid tutorial coin purchase request' using errcode='22023'; end if;
  select * into v_session from public.mc_teacher_tutorial_sessions where id=p_session_id and payment_status='paid' and session_status in ('scheduled','live') for update;
  if not found then raise exception 'This tutorial is not currently available' using errcode='P0002'; end if;
  select * into v_invite from public.mc_teacher_tutorial_session_invites where session_id=p_session_id and student_user_id=p_student_user_id for update;
  if not found then raise exception 'The student has not been invited to this tutorial' using errcode='P0002'; end if;
  if v_invite.disclaimer_accepted_at is null then raise exception 'Accept the third-party tutorial notice before paying' using errcode='55000'; end if;
  v_price := coalesce(v_session.coin_price,0);
  v_reference := 'MCCOIN-'||replace(p_session_id::text,'-','')||'-'||replace(p_student_user_id::text,'-','');
  if v_price > 0 then
    v_post := public._mc_wallet_post_transaction_apply(p_student_user_id,-v_price,'tutorial_access_purchase',
      'tutorial-access:'||p_session_id::text||':'||p_student_user_id::text,p_actor_user_id,'teacher_tutorial',
      p_session_id::text,jsonb_build_object('coin_bucket','purchased','coin_price',v_price,'session_id',p_session_id));
    if coalesce((v_post->>'ok')::boolean,false) is not true then raise exception 'The tutorial coin payment could not be completed' using errcode='55000'; end if;
  end if;
  insert into public.mc_teacher_tutorial_student_payments(session_id,student_user_id,payer_user_id,payer_role,amount_minor,currency_code,payment_provider,payment_reference,payment_status,verified_at,coin_amount,updated_at)
  values(p_session_id,p_student_user_id,p_actor_user_id,p_payer_role,0,v_session.currency_code,case when v_price=0 then 'free' else 'coins' end,
    v_reference,'paid',now(),v_price,now())
  on conflict(session_id,student_user_id) do update set payer_user_id=excluded.payer_user_id,payer_role=excluded.payer_role,
    payment_provider=excluded.payment_provider,payment_reference=excluded.payment_reference,payment_status='paid',
    verified_at=now(),coin_amount=excluded.coin_amount,updated_at=now();
  update public.mc_teacher_tutorial_session_invites set invite_status='accepted' where session_id=p_session_id and student_user_id=p_student_user_id;
  return jsonb_build_object('ok',true,'coin_price',v_price,
    'purchased_balance',(select purchased_balance from public.mc_coin_wallets where user_id=p_student_user_id),
    'earned_balance',(select earned_balance from public.mc_coin_wallets where user_id=p_student_user_id),
    'total_balance',(select balance from public.mc_coin_wallets where user_id=p_student_user_id));
end;
$$;
revoke all on function public.mc_purchase_tutorial_access_with_coins(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.mc_purchase_tutorial_access_with_coins(uuid,uuid,uuid,text) to service_role;