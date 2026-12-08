-- The competition workflow is invoked through a JWT-verifying Edge Function using service-role RPC.
-- Pass the already-authenticated actor explicitly and keep this RPC service-role-only.
revoke all on function public.mc_reenter_state_competition(uuid) from public,anon,authenticated;
drop function if exists public.mc_reenter_state_competition(uuid);
create or replace function public.mc_reenter_state_competition(p_competition_id uuid,p_user_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=p_user_id; v_comp public.mc_competitions; v_first public.mc_competition_stages; v_second public.mc_competition_stages;
 v_first_entry public.mc_competition_entries; v_second_entry public.mc_competition_entries; v_wallet jsonb; v_fee integer:=10; v_has_second boolean:=false;
begin
 if v_user is null then raise exception 'An authenticated member is required'; end if;
 select * into v_comp from public.mc_competitions where id=p_competition_id and competition_tier='state';
 if not found then raise exception 'State competition not found'; end if;
 select * into v_first from public.mc_competition_stages where competition_id=p_competition_id and stage_number=1;
 select * into v_second from public.mc_competition_stages where competition_id=p_competition_id and stage_number=2;
 if v_first.id is null or v_second.id is null or v_first.status<>'completed' or v_second.status in ('completed','cancelled') then
   raise exception 'Re-entry is available only after Stage 1 and before Stage 2 closes';
 end if;
 select * into v_first_entry from public.mc_competition_entries where stage_id=v_first.id and user_id=v_user;
 if not found or v_first_entry.entry_status<>'eliminated' then
   raise exception 'Only a Stage 1 eliminated contestant may use re-entry';
 end if;
 select * into v_second_entry from public.mc_competition_entries where stage_id=v_second.id and user_id=v_user for update;
 v_has_second:=found;
 if v_has_second and v_second_entry.entry_status not in ('eliminated','disqualified') then
   raise exception 'You already have a Stage 2 entry';
 end if;
 v_wallet:=public.mc_wallet_post_transaction(v_user,-v_fee,'competition_reentry',
   'competition-reentry:'||p_competition_id::text||':'||v_user::text,v_user,'competition',p_competition_id::text,
   jsonb_build_object('stage_id',v_second.id,'configured_fee',v_fee));
 if v_has_second then
   update public.mc_competition_entries set entry_status='eligible',
     entry_coins=entry_coins+case when v_wallet ? 'charged' and v_wallet->>'charged'='false' then 0 else v_fee end,
     score=0,rank=null,qualified_at=null
   where id=v_second_entry.id returning * into v_second_entry;
 else
   insert into public.mc_competition_entries(competition_id,stage_id,user_id,entry_status,entry_coins,score)
   values(p_competition_id,v_second.id,v_user,'eligible',
     case when v_wallet ? 'charged' and v_wallet->>'charged'='false' then 0 else v_fee end,0)
   returning * into v_second_entry;
 end if;
 insert into public.mc_competition_events(competition_id,stage_id,actor_user_id,event_type,reason,payload)
 values(p_competition_id,v_second.id,v_user,'contestant_reentered','Stage 1 re-entry',
   jsonb_build_object('user_id',v_user,'configured_fee',v_fee,'charged',not(v_wallet ? 'charged' and v_wallet->>'charged'='false')));
 return jsonb_build_object('entry_id',v_second_entry.id,'stage_id',v_second.id,'configured_fee',v_fee,
   'charged',not(v_wallet ? 'charged' and v_wallet->>'charged'='false'),'wallet',v_wallet);
end $$;
revoke all on function public.mc_reenter_state_competition(uuid,uuid) from public,anon,authenticated;
grant execute on function public.mc_reenter_state_competition(uuid,uuid) to service_role;
