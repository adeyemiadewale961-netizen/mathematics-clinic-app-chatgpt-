create or replace function public.mc_get_my_coin_balance_breakdown()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_total integer := 0;
  v_purchased integer := 0;
  v_earned integer := 0;
  v_bonus integer := 0;
begin
  if v_user is null then raise exception 'Sign in to view your coins'; end if;
  perform public.mc_expire_user_coin_bonuses(v_user);
  select coalesce(balance,0),coalesce(purchased_balance,0),coalesce(earned_balance,0)
    into v_total,v_purchased,v_earned from public.mc_coin_wallets where user_id=v_user;
  select coalesce(sum(remaining_coins),0) into v_bonus from public.mc_coin_bonus_grants
    where user_id=v_user and remaining_coins>0 and expires_at>now();
  v_total:=coalesce(v_total,0);
  v_purchased:=coalesce(v_purchased,0);
  v_earned:=coalesce(v_earned,0);
  v_bonus:=least(v_earned,coalesce(v_bonus,0));
  return jsonb_build_object('total',v_total,'purchased',v_purchased,'earned',greatest(0,v_earned-v_bonus),'bonus',v_bonus);
end;
$function$;
revoke all on function public.mc_get_my_coin_balance_breakdown() from public,anon;
grant execute on function public.mc_get_my_coin_balance_breakdown() to authenticated;