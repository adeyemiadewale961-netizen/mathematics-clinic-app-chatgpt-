alter table public.mc_director_audit_log drop constraint if exists mc_director_audit_log_target_type_check;
alter table public.mc_director_audit_log add constraint mc_director_audit_log_target_type_check check(target_type in ('branch','role','app_setting','staff','competition'));
create or replace function public.mc_director_set_competition_status(p_actor_user_id uuid,p_competition_id uuid,p_action text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_comp public.mc_competitions; v_stage public.mc_competition_stages; v_event_id uuid; v_status text; v_count integer;
begin
 if p_actor_user_id is null or p_competition_id is null or p_action not in ('pause','resume') or length(btrim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'Director, competition, action and a reason of 10 to 500 characters are required' using errcode='22023'; end if;
 if not exists(select 1 from public.user_roles where user_id=p_actor_user_id and role='director' and branch_id is null) then raise exception 'Global Director permission required' using errcode='42501'; end if;
 select * into v_comp from public.mc_competitions where id=p_competition_id for update;
 if not found then raise exception 'Competition not found' using errcode='P0002'; end if;
 if p_action='pause' and v_comp.status not in ('active','scheduled') then raise exception 'Only an active or scheduled competition can be paused' using errcode='55000'; end if;
 if p_action='resume' and v_comp.status<>'paused' then raise exception 'Only a paused competition can be resumed' using errcode='55000'; end if;
 v_status:=case when p_action='pause' then 'paused' else 'active' end;
 update public.mc_competitions set status=v_status,updated_at=now() where id=p_competition_id;
 if p_action='pause' then update public.mc_competition_stages set status='paused' where competition_id=p_competition_id and status in ('active','scheduled');
 else update public.mc_competition_stages set status='active' where competition_id=p_competition_id and status='paused'; end if;
 select * into v_stage from public.mc_competition_stages where competition_id=p_competition_id and status=case when p_action='pause' then 'paused' else 'active' end order by stage_number limit 1;
 insert into public.mc_competition_events(competition_id,stage_id,actor_user_id,event_type,reason,payload)
 values(p_competition_id,v_stage.id,p_actor_user_id,case when p_action='pause' then 'competition_paused' else 'competition_resumed' end,btrim(p_reason),jsonb_build_object('previous_status',v_comp.status,'new_status',v_status,'reason',btrim(p_reason))) returning id into v_event_id;
 insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,sent_at,idempotency_key)
 select distinct e.user_id,'competition',case when p_action='pause' then 'Competition paused' else 'Competition resumed' end,
 v_comp.title||case when p_action='pause' then ' has been paused. Reason: ' else ' has resumed. Reason: ' end||btrim(p_reason),
 jsonb_build_object('competition_id',p_competition_id,'event_id',v_event_id,'status',v_status,'reason',btrim(p_reason)),now(),now(),'director-comp:'||v_event_id::text||':'||e.user_id::text
 from public.mc_competition_entries e where e.competition_id=p_competition_id
 on conflict (idempotency_key) where idempotency_key is not null do nothing;
 get diagnostics v_count = row_count;
 insert into public.mc_director_audit_log(actor_user_id,action,target_type,target_id,details)
 values(p_actor_user_id,case when p_action='pause' then 'competition_paused' else 'competition_resumed' end,'competition',p_competition_id::text,jsonb_build_object('reason',btrim(p_reason),'status',v_status,'notifications_created',v_count));
 return jsonb_build_object('competition_id',p_competition_id,'status',v_status,'event_id',v_event_id,'notifications_created',v_count);
end; $$;
revoke all on function public.mc_director_set_competition_status(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.mc_director_set_competition_status(uuid,uuid,text,text) to service_role;
