-- Director-only finance controls. Paystack credentials remain in Edge Function secrets.
create or replace function public.mc_director_update_finance_settings(p_actor_user_id uuid,p_changes jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_coin_keys text[]:=array['small_package_price_kobo','small_package_coins','large_package_price_kobo','large_package_coins','friday_promo_enabled','friday_bonus_coins_per_100','points_required_per_conversion','coins_per_conversion'];
 v_practice_keys text[]:=array['practice_enabled','practice_coin_cost','practice_question_count','practice_daily_limit'];
 v_key text; v_coin jsonb; v_practice jsonb;
begin
 if p_actor_user_id is null or p_changes is null or jsonb_typeof(p_changes)<>'object' or p_changes='{}'::jsonb then raise exception 'Director and finance changes required' using errcode='22023'; end if;
 if not exists(select 1 from public.user_roles where user_id=p_actor_user_id and role='director' and branch_id is null) then raise exception 'Global Director permission required' using errcode='42501'; end if;
 for v_key in select jsonb_object_keys(p_changes) loop
  if not(v_key=any(v_coin_keys||v_practice_keys)) then raise exception 'Unsupported finance setting: %',v_key using errcode='22023'; end if;
  if v_key in ('friday_promo_enabled','practice_enabled') then
   if jsonb_typeof(p_changes->v_key)<>'boolean' then raise exception 'Boolean value required for %',v_key using errcode='22023'; end if;
  elsif jsonb_typeof(p_changes->v_key)<>'number' then raise exception 'Numeric value required for %',v_key using errcode='22023'; end if;
 end loop;
 if (p_changes ? 'small_package_price_kobo' and (p_changes->>'small_package_price_kobo')::integer not between 100 and 100000000)
 or (p_changes ? 'small_package_coins' and (p_changes->>'small_package_coins')::integer not between 1 and 1000000)
 or (p_changes ? 'large_package_price_kobo' and (p_changes->>'large_package_price_kobo')::integer not between 100 and 100000000)
 or (p_changes ? 'large_package_coins' and (p_changes->>'large_package_coins')::integer not between 1 and 1000000)
 or (p_changes ? 'friday_bonus_coins_per_100' and (p_changes->>'friday_bonus_coins_per_100')::integer not between 0 and 100000)
 or (p_changes ? 'points_required_per_conversion' and (p_changes->>'points_required_per_conversion')::integer not between 1 and 100000000)
 or (p_changes ? 'coins_per_conversion' and (p_changes->>'coins_per_conversion')::integer not between 1 and 1000000)
 or (p_changes ? 'practice_coin_cost' and (p_changes->>'practice_coin_cost')::integer not between 0 and 10000)
 or (p_changes ? 'practice_question_count' and (p_changes->>'practice_question_count')::integer not between 1 and 100)
 or (p_changes ? 'practice_daily_limit' and (p_changes->>'practice_daily_limit')::integer not between 1 and 10000) then raise exception 'One or more finance values are outside the allowed range' using errcode='22023'; end if;
 update public.mc_coin_wallet_settings set
  small_package_price_kobo=coalesce((p_changes->>'small_package_price_kobo')::integer,small_package_price_kobo),
  small_package_coins=coalesce((p_changes->>'small_package_coins')::integer,small_package_coins),
  large_package_price_kobo=coalesce((p_changes->>'large_package_price_kobo')::integer,large_package_price_kobo),
  large_package_coins=coalesce((p_changes->>'large_package_coins')::integer,large_package_coins),
  friday_promo_enabled=coalesce((p_changes->>'friday_promo_enabled')::boolean,friday_promo_enabled),
  friday_bonus_coins_per_100=coalesce((p_changes->>'friday_bonus_coins_per_100')::integer,friday_bonus_coins_per_100),
  points_required_per_conversion=coalesce((p_changes->>'points_required_per_conversion')::integer,points_required_per_conversion),
  coins_per_conversion=coalesce((p_changes->>'coins_per_conversion')::integer,coins_per_conversion),
  updated_by=p_actor_user_id,updated_at=now() where id=true;
 update public.mc_practice_settings set
  enabled=coalesce((p_changes->>'practice_enabled')::boolean,enabled),
  coin_cost=coalesce((p_changes->>'practice_coin_cost')::integer,coin_cost),
  question_count=coalesce((p_changes->>'practice_question_count')::integer,question_count),
  daily_limit=coalesce((p_changes->>'practice_daily_limit')::integer,daily_limit),
  updated_by=p_actor_user_id,updated_at=now() where id=true;
 select to_jsonb(x) into v_coin from public.mc_coin_wallet_settings x where id=true;
 select to_jsonb(x) into v_practice from public.mc_practice_settings x where id=true;
 insert into public.mc_director_audit_log(actor_user_id,action,target_type,target_id,details) values(p_actor_user_id,'finance_settings_updated','app_setting','finance',p_changes);
 return jsonb_build_object('coin_settings',v_coin,'practice_settings',v_practice);
end; $$;
revoke all on function public.mc_director_update_finance_settings(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.mc_director_update_finance_settings(uuid,jsonb) to service_role;
