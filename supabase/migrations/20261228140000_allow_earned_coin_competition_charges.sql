CREATE OR REPLACE FUNCTION public.mc_wallet_post_transaction(p_user_id uuid, p_coin_delta integer, p_event_type text, p_idempotency_key text, p_actor_user_id uuid DEFAULT NULL::uuid, p_source_type text DEFAULT NULL::text, p_source_id text DEFAULT NULL::text, p_metadata jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_enabled boolean; v_balance integer;
begin
  if p_coin_delta < 0 and p_event_type not in ('competition_entry','competition_reentry') then
    select charges_enabled into v_enabled from public.mc_coin_charge_controls where id=true;
    if coalesce(v_enabled,false)=false then
      select balance into v_balance from public.mc_coin_wallets where user_id=p_user_id;
      return jsonb_build_object('ok',true,'duplicate',false,'charged',false,'balance',coalesce(v_balance,0),
        'reason','coin_charging_temporarily_disabled');
    end if;
  end if;
  return public._mc_wallet_post_transaction_apply(
    p_user_id,p_coin_delta,p_event_type,p_idempotency_key,p_actor_user_id,p_source_type,p_source_id,p_metadata
  );
end $function$;
