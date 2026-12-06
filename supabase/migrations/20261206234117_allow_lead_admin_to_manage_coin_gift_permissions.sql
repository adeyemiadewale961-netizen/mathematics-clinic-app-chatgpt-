create or replace function public.mc_set_coin_gift_permission(p_clinic_id text,p_enabled boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_target uuid; v_actor uuid:=auth.uid();
begin
 if v_actor is null or not public.mc_current_user_has_role(array['director','lead','lead_admin']) then
  raise exception 'Only a Lead Admin or Director can change coin-gifting permissions';
 end if;
 select l.user_id into v_target from public.mc_clinic_identity_links l
 join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
 where a.clinic_id=trim(p_clinic_id) and a.account_status='active';
 if v_target is null then raise exception 'No active account matches that Clinic ID'; end if;
 if p_enabled then
  insert into public.mc_coin_gift_permissions(user_id,granted_by) values(v_target,v_actor)
  on conflict(user_id) do update set granted_by=excluded.granted_by,created_at=now();
 else
  delete from public.mc_coin_gift_permissions where user_id=v_target;
 end if;
 return true;
end;
$$;
revoke all on function public.mc_set_coin_gift_permission(text,boolean) from public,anon;
grant execute on function public.mc_set_coin_gift_permission(text,boolean) to authenticated;
