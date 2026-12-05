create or replace function public.mc_request_advert(p_sponsor text,p_message text,p_duration_days integer,p_priority smallint,p_audience text,p_paid boolean,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid:=auth.uid(); v_ad public.mc_adverts%rowtype; v_wallet public.mc_coin_wallets%rowtype; v_cost integer:=case when coalesce(p_paid,false) then 30 else 0 end; v_existing public.mc_coin_ledger%rowtype;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if length(btrim(coalesce(p_sponsor,''))) not between 1 and 200 or length(btrim(coalesce(p_message,''))) not between 1 and 4000
  or p_duration_days not between 1 and 365 or p_priority not between 0 and 10
  or coalesce(p_audience,'all') not in ('all','teachers','students','parents','ts','sp','tp')
  or length(btrim(coalesce(p_idempotency_key,''))) not between 8 and 200 then
  raise exception 'Advert details are invalid' using errcode='22023';
 end if;
 if v_cost>0 then
  select * into v_existing from public.mc_coin_ledger where user_id=v_user and idempotency_key=p_idempotency_key;
  if v_existing.id is not null then
   if v_existing.event_type<>'advert_placement' or v_existing.coin_delta<>-30 then raise exception 'Payment reference already used' using errcode='23505'; end if;
   return jsonb_build_object('ok',true,'duplicate',true,'advert_id',v_existing.source_id,'balance',v_existing.balance_after);
  end if;
  select * into v_wallet from public.mc_coin_wallets where user_id=v_user for update;
  if not found or v_wallet.balance<v_cost then raise exception 'Not enough coins for this advert' using errcode='22023'; end if;
 end if;
 insert into public.mc_adverts(owner_user_id,sponsor,message,audience,duration_days,priority,status)
 values(v_user,btrim(p_sponsor),btrim(p_message),coalesce(p_audience,'all'),p_duration_days,p_priority,case when v_cost>0 then 'scheduled' else 'requested' end)
 returning * into v_ad;
 if v_cost>0 then
  insert into public.mc_coin_ledger(user_id,actor_user_id,coin_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata)
  values(v_user,v_user,-v_cost,v_wallet.balance-v_cost,'advert_placement',p_idempotency_key,'advert',v_ad.id::text,jsonb_build_object('sponsor',v_ad.sponsor));
  update public.mc_coin_wallets set balance=balance-v_cost,updated_at=now() where user_id=v_user;
 end if;
 return jsonb_build_object('ok',true,'duplicate',false,'advert_id',v_ad.id,'status',v_ad.status,'balance',case when v_cost>0 then v_wallet.balance-v_cost else null end);
end; $$;
revoke all on function public.mc_request_advert(text,text,integer,smallint,text,boolean,text) from public,anon;
grant execute on function public.mc_request_advert(text,text,integer,smallint,text,boolean,text) to authenticated;
