create or replace function public.mc_initialize_clinic_wallets_for_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_inserted uuid;
begin
 insert into public.mc_coin_wallets(user_id,balance) values(new.user_id,5)
 on conflict(user_id) do nothing returning user_id into v_inserted;
 if v_inserted is not null then
  insert into public.mc_coin_ledger(user_id,actor_user_id,coin_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata)
  values(new.user_id,null,5,5,'admin_adjustment','signup-opening:'||new.user_id::text,'account',new.clinic_id,
    jsonb_build_object('reason','initial account balance'))
  on conflict(user_id,idempotency_key) do nothing;
 end if;
 insert into public.mc_points_accounts(user_id,balance) values(new.user_id,0) on conflict(user_id) do nothing;
 return new;
end;
$$;
drop trigger if exists mc_initialize_clinic_wallets_after_identity on public.mc_clinic_auth_identities;
create trigger mc_initialize_clinic_wallets_after_identity after insert on public.mc_clinic_auth_identities
for each row execute function public.mc_initialize_clinic_wallets_for_identity();
revoke all on function public.mc_initialize_clinic_wallets_for_identity() from public,anon,authenticated;
