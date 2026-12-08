-- Director-only controls for releasing written solutions and their coin price.
create or replace function public.mc_director_update_question_bank_settings(p_actor_user_id uuid,p_changes jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_key text;
begin
 if p_actor_user_id is null or p_changes is null or jsonb_typeof(p_changes)<>'object' or p_changes='{}'::jsonb then raise exception 'Director and question-bank changes required' using errcode='22023'; end if;
 if not exists(select 1 from public.user_roles where user_id=p_actor_user_id and role='director' and branch_id is null) then raise exception 'Global Director permission required' using errcode='42501'; end if;
 for v_key in select jsonb_object_keys(p_changes) loop
  if v_key='written_solutions_released' then
   if jsonb_typeof(p_changes->v_key)<>'boolean' then raise exception 'Boolean value required' using errcode='22023'; end if;
  elsif v_key='written_solution_coin_cost' then
   if jsonb_typeof(p_changes->v_key)<>'number' or (p_changes->>v_key)::integer not between 0 and 10000 then raise exception 'Solution cost must be between 0 and 10000 coins' using errcode='22023'; end if;
  else raise exception 'Unsupported question-bank setting: %',v_key using errcode='22023';
  end if;
 end loop;
 update public.mc_question_bank_settings set
  written_solutions_released=coalesce((p_changes->>'written_solutions_released')::boolean,written_solutions_released),
  written_solution_coin_cost=coalesce((p_changes->>'written_solution_coin_cost')::integer,written_solution_coin_cost),
  updated_by=p_actor_user_id,updated_at=now() where id=true;
 insert into public.mc_director_audit_log(actor_user_id,action,target_type,target_id,details)
 values(p_actor_user_id,'question_bank_settings_updated','app_setting','question_bank',p_changes);
 return (select to_jsonb(s) from public.mc_question_bank_settings s where id=true);
end; $$;
revoke all on function public.mc_director_update_question_bank_settings(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.mc_director_update_question_bank_settings(uuid,jsonb) to service_role;
