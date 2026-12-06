
alter table public.mc_coin_ledger drop constraint if exists mc_coin_ledger_event_type_check;
alter table public.mc_coin_ledger add constraint mc_coin_ledger_event_type_check check(event_type=any(array[
 'paystack_topup','lesson_reward','streak_reward','correct_answer_reward','points_conversion','invite_reward',
 'competition_entry','competition_reentry','daily_practice','assignment_question_fee','assignment_voice_fee',
 'assignment_teacher_payout','assignment_refund','teacher_naming','voice_explanation_request','video_vote',
 'video_upload_voice_request','chat_voice_message','advert_placement','research_submission','solution_written_purchase',
 'solution_video_purchase','admin_adjustment','bonus_expiry','reversal'
]));
create table if not exists public.mc_coin_bonus_grants(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,
 granted_by uuid not null references auth.users(id) on delete restrict,amount integer not null check(amount>0),
 remaining_coins integer not null check(remaining_coins>=0 and remaining_coins<=amount),
 expires_at timestamptz not null,note text not null default '',idempotency_key text not null,created_at timestamptz not null default now(),
 unique(user_id,idempotency_key)
);
create index if not exists mc_coin_bonus_grants_expiry_idx on public.mc_coin_bonus_grants(user_id,expires_at) where remaining_coins>0;
create table if not exists public.mc_coin_gift_permissions(
 user_id uuid primary key references auth.users(id) on delete cascade,granted_by uuid not null references auth.users(id) on delete restrict,created_at timestamptz not null default now()
);
alter table public.mc_coin_bonus_grants enable row level security;
alter table public.mc_coin_gift_permissions enable row level security;
revoke all on public.mc_coin_bonus_grants,public.mc_coin_gift_permissions from anon,authenticated;

create or replace function public.mc_expire_user_coin_bonuses(p_user_id uuid) returns integer
language plpgsql security definer set search_path='' as $$
declare v_grant record; v_wallet public.mc_coin_wallets%rowtype; v_balance integer; v_expired integer:=0;
begin
 for v_grant in select * from public.mc_coin_bonus_grants where user_id=p_user_id and remaining_coins>0 and expires_at<=now() order by expires_at,created_at for update loop
  select * into v_wallet from public.mc_coin_wallets where user_id=p_user_id for update;
  if not found then update public.mc_coin_bonus_grants set remaining_coins=0 where id=v_grant.id; continue; end if;
  if v_wallet.balance<v_grant.remaining_coins then raise exception 'Bonus coin balance does not match the wallet'; end if;
  v_balance:=v_wallet.balance-v_grant.remaining_coins;
  update public.mc_coin_wallets set balance=v_balance,updated_at=now() where user_id=p_user_id;
  insert into public.mc_coin_ledger(user_id,actor_user_id,coin_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata)
  values(p_user_id,null,-v_grant.remaining_coins,v_balance,'bonus_expiry','bonus-expiry:'||v_grant.id::text,'bonus_expiry',v_grant.id::text,
   jsonb_build_object('grant_id',v_grant.id,'expired_at',v_grant.expires_at)) on conflict(user_id,idempotency_key) do nothing;
  update public.mc_coin_bonus_grants set remaining_coins=0 where id=v_grant.id;
  v_expired:=v_expired+v_grant.remaining_coins;
 end loop;
 return v_expired;
end;
$$;

create or replace function public.mc_wallet_post_transaction(
 p_user_id uuid,p_coin_delta integer,p_event_type text,p_idempotency_key text,
 p_actor_user_id uuid default null,p_source_type text default null,p_source_id text default null,p_metadata jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_wallet public.mc_coin_wallets; v_existing public.mc_coin_ledger; v_entry public.mc_coin_ledger;
 v_new_balance integer; v_remaining integer; v_take integer; v_bonus record;
begin
 if p_user_id is null then raise exception 'A wallet owner is required' using errcode='22023'; end if;
 if p_coin_delta is null or p_coin_delta=0 then raise exception 'Coin delta must be non-zero' using errcode='22023'; end if;
 if p_event_type is null or p_event_type not in (
 'paystack_topup','lesson_reward','streak_reward','correct_answer_reward','points_conversion','invite_reward',
 'competition_entry','competition_reentry','daily_practice','assignment_question_fee','assignment_voice_fee',
 'assignment_teacher_payout','assignment_refund','teacher_naming','voice_explanation_request','video_vote',
 'video_upload_voice_request','chat_voice_message','advert_placement','research_submission','solution_written_purchase',
 'solution_video_purchase','admin_adjustment','bonus_expiry','reversal') then
  raise exception 'Unsupported coin event type' using errcode='22023';
 end if;
 if p_idempotency_key is null or length(btrim(p_idempotency_key)) not between 8 and 200 then raise exception 'A valid idempotency key is required' using errcode='22023'; end if;
 perform public.mc_expire_user_coin_bonuses(p_user_id);
 insert into public.mc_coin_wallets(user_id,balance) values(p_user_id,0) on conflict(user_id) do nothing;
 select * into v_wallet from public.mc_coin_wallets where user_id=p_user_id for update;
 select * into v_existing from public.mc_coin_ledger where user_id=p_user_id and idempotency_key=p_idempotency_key;
 if found then
  if v_existing.coin_delta<>p_coin_delta or v_existing.event_type<>p_event_type or v_existing.actor_user_id is distinct from p_actor_user_id
   or v_existing.source_type is distinct from p_source_type or v_existing.source_id is distinct from p_source_id
   or v_existing.metadata is distinct from coalesce(p_metadata,'{}'::jsonb) then
   raise exception 'Idempotency key was already used for a different coin transaction' using errcode='23505';
  end if;
  return jsonb_build_object('ok',true,'duplicate',true,'transaction_id',v_existing.id,'balance',v_wallet.balance);
 end if;
 if p_coin_delta<0 then
  v_remaining:=-p_coin_delta;
  for v_bonus in select id,remaining_coins from public.mc_coin_bonus_grants
   where user_id=p_user_id and remaining_coins>0 and expires_at>now() order by expires_at,created_at for update loop
   exit when v_remaining<=0;
   v_take:=least(v_remaining,v_bonus.remaining_coins);
   update public.mc_coin_bonus_grants set remaining_coins=remaining_coins-v_take where id=v_bonus.id;
   v_remaining:=v_remaining-v_take;
  end loop;
 end if;
 v_new_balance:=v_wallet.balance+p_coin_delta;
 if v_new_balance<0 then raise exception 'Insufficient coin balance' using errcode='22023'; end if;
 insert into public.mc_coin_ledger(user_id,actor_user_id,coin_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata)
 values(p_user_id,p_actor_user_id,p_coin_delta,v_new_balance,p_event_type,p_idempotency_key,p_source_type,p_source_id,coalesce(p_metadata,'{}'::jsonb))
 returning * into v_entry;
 update public.mc_coin_wallets set balance=v_new_balance,updated_at=now() where user_id=p_user_id;
 return jsonb_build_object('ok',true,'duplicate',false,'transaction_id',v_entry.id,'balance',v_new_balance);
end;
$$;

create or replace function public.mc_get_my_coin_balance_breakdown() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_total integer; v_bonus integer;
begin
 if v_user is null then raise exception 'Sign in to view your coins'; end if;
 perform public.mc_expire_user_coin_bonuses(v_user);
 select coalesce(balance,0) into v_total from public.mc_coin_wallets where user_id=v_user;
 select coalesce(sum(remaining_coins),0) into v_bonus from public.mc_coin_bonus_grants where user_id=v_user and remaining_coins>0 and expires_at>now();
 v_total:=coalesce(v_total,0);
 return jsonb_build_object('total',v_total,'bonus',v_bonus,'purchased',greatest(0,v_total-v_bonus));
end;
$$;

create or replace function public.mc_expire_all_coin_bonuses() returns integer
language plpgsql security definer set search_path='' as $$
declare v_user uuid; v_total integer:=0;
begin
 for v_user in select distinct user_id from public.mc_coin_bonus_grants where remaining_coins>0 and expires_at<=now() loop
  v_total:=v_total+public.mc_expire_user_coin_bonuses(v_user);
 end loop;
 return v_total;
end;
$$;

create or replace function public.mc_admin_gift_coins(
 p_clinic_id text default null,p_all_active boolean default false,p_amount integer default 0,
 p_expires_at timestamptz default null,p_note text default '',p_idempotency_key text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_target record; v_wallet jsonb; v_count integer:=0; v_total integer:=0; v_key text:=trim(coalesce(p_idempotency_key,''));
begin
 if v_actor is null then raise exception 'Sign in before gifting coins'; end if;
 if not (public.mc_current_user_has_role(array['director','lead','lead_admin']) or exists(select 1 from public.mc_coin_gift_permissions where user_id=v_actor)) then
  raise exception 'You do not have permission to gift coins';
 end if;
 if p_amount<1 or p_amount>100000 then raise exception 'Enter a valid gift amount'; end if;
 if p_expires_at is null or p_expires_at<=now() then raise exception 'Choose a future expiry date'; end if;
 if length(v_key)<8 or length(v_key)>180 then raise exception 'A valid gift reference is required'; end if;
 if not p_all_active and nullif(trim(coalesce(p_clinic_id,'')),'') is null then raise exception 'Choose a Clinic ID or gift all active accounts'; end if;
 for v_target in select l.user_id,a.clinic_id from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
  where a.account_status='active' and (p_all_active or a.clinic_id=trim(p_clinic_id)) loop
  v_wallet:=public.mc_wallet_post_transaction(v_target.user_id,p_amount,'admin_adjustment','gift-credit:'||v_key||':'||v_target.user_id::text,
   v_actor,'expiring_gift',v_key,jsonb_build_object('expires_at',p_expires_at,'note',left(coalesce(p_note,''),300)));
  insert into public.mc_coin_bonus_grants(user_id,granted_by,amount,remaining_coins,expires_at,note,idempotency_key)
  values(v_target.user_id,v_actor,p_amount,p_amount,p_expires_at,left(coalesce(p_note,''),300),'gift:'||v_key)
  on conflict(user_id,idempotency_key) do nothing;
  v_count:=v_count+1; v_total:=v_total+p_amount;
 end loop;
 if v_count=0 then raise exception 'No active account matched that Clinic ID'; end if;
 return jsonb_build_object('recipients',v_count,'coins_per_person',p_amount,'total_coins',v_total,'expires_at',p_expires_at);
end;
$$;

create or replace function public.mc_set_coin_gift_permission(p_clinic_id text,p_enabled boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare v_target uuid; v_actor uuid:=auth.uid();
begin
 if v_actor is null or not public.mc_current_user_has_role(array['director','lead','lead_admin']) then raise exception 'Only a Lead Admin or Director can change coin-gifting permissions'; end if;
 select l.user_id into v_target from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
 where a.clinic_id=trim(p_clinic_id) and a.account_status='active';
 if v_target is null then raise exception 'No active account matches that Clinic ID'; end if;
 if p_enabled then
  insert into public.mc_coin_gift_permissions(user_id,granted_by) values(v_target,v_actor)
  on conflict(user_id) do update set granted_by=excluded.granted_by,created_at=now();
 else delete from public.mc_coin_gift_permissions where user_id=v_target; end if;
 return true;
end;
$$;

revoke all on function public.mc_expire_user_coin_bonuses(uuid) from public,anon,authenticated;
revoke all on function public.mc_expire_all_coin_bonuses() from public,anon,authenticated;
revoke all on function public.mc_get_my_coin_balance_breakdown() from public,anon;
revoke all on function public.mc_admin_gift_coins(text,boolean,integer,timestamptz,text,text) from public,anon;
revoke all on function public.mc_set_coin_gift_permission(text,boolean) from public,anon;
grant execute on function public.mc_get_my_coin_balance_breakdown() to authenticated;
grant execute on function public.mc_admin_gift_coins(text,boolean,integer,timestamptz,text,text) to authenticated;
grant execute on function public.mc_set_coin_gift_permission(text,boolean) to authenticated;
do $$ declare v_job bigint; begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
  select jobid into v_job from cron.job where jobname='mc-expire-bonus-coins-hourly' limit 1;
  if v_job is not null then perform cron.unschedule(v_job); end if;
  perform cron.schedule('mc-expire-bonus-coins-hourly','0 * * * *','select public.mc_expire_all_coin_bonuses();');
 end if;
end; $$;
