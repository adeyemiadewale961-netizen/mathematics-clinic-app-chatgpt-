-- DMC: audited branch lifecycle, role revocation and global app settings.
alter table public.mc_branch_audit_log drop constraint if exists mc_branch_audit_log_action_check;
alter table public.mc_branch_audit_log add constraint mc_branch_audit_log_action_check check (action in ('branch_created','branch_archived','branch_reactivated','branch_renamed'));
create table if not exists public.mc_director_audit_log (
 id bigint generated always as identity primary key,
 actor_user_id uuid not null references auth.users(id) on delete restrict,
 action text not null check(length(btrim(action)) between 3 and 80),
 target_type text not null check(target_type in ('branch','role','app_setting','staff')),
 target_id text, details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create index if not exists mc_director_audit_log_created_idx on public.mc_director_audit_log(created_at desc);
alter table public.mc_director_audit_log enable row level security;
revoke all on public.mc_director_audit_log from public,anon,authenticated;
grant select on public.mc_director_audit_log to service_role;

create or replace function public.mc_director_update_branch_with_audit(p_actor_user_id uuid,p_branch_id uuid,p_branch_name text,p_status text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_branch public.mc_branches; v_action text;
begin
 if p_actor_user_id is null or p_branch_id is null or p_status not in ('active','archived') or (p_branch_name is not null and length(btrim(p_branch_name)) not between 2 and 120) then raise exception 'Invalid branch update' using errcode='22023'; end if;
 if not exists(select 1 from public.user_roles where user_id=p_actor_user_id and role='director' and branch_id is null) then raise exception 'Global Director permission required' using errcode='42501'; end if;
 select * into v_branch from public.mc_branches where id=p_branch_id for update;
 if not found then raise exception 'Branch not found' using errcode='P0002'; end if;
 v_action:=case when v_branch.status<>p_status and p_status='archived' then 'branch_archived' when v_branch.status<>p_status and p_status='active' then 'branch_reactivated' when p_branch_name is not null and v_branch.branch_name<>btrim(p_branch_name) then 'branch_renamed' else 'branch_updated' end;
 update public.mc_branches set branch_name=coalesce(nullif(btrim(p_branch_name),''),branch_name),status=p_status,updated_at=now() where id=p_branch_id returning * into v_branch;
 insert into public.mc_branch_audit_log(branch_id,actor_user_id,action,details) values(v_branch.id,p_actor_user_id,case when v_action='branch_updated' then 'branch_renamed' else v_action end,jsonb_build_object('branch_code',v_branch.branch_code,'branch_name',v_branch.branch_name,'status',v_branch.status));
 insert into public.mc_director_audit_log(actor_user_id,action,target_type,target_id,details) values(p_actor_user_id,v_action,'branch',v_branch.id::text,jsonb_build_object('branch_code',v_branch.branch_code,'branch_name',v_branch.branch_name,'status',v_branch.status));
 return jsonb_build_object('id',v_branch.id,'branch_code',v_branch.branch_code,'branch_name',v_branch.branch_name,'status',v_branch.status);
end; $$;
revoke all on function public.mc_director_update_branch_with_audit(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.mc_director_update_branch_with_audit(uuid,uuid,text,text) to service_role;

create or replace function public.mc_revoke_user_role_with_audit(p_actor_user_id uuid,p_role_assignment_id bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_assignment public.user_roles;
begin
 if p_actor_user_id is null or p_role_assignment_id is null then raise exception 'Director and role assignment required' using errcode='22023'; end if;
 if not exists(select 1 from public.user_roles where user_id=p_actor_user_id and role='director' and branch_id is null) then raise exception 'Global Director permission required' using errcode='42501'; end if;
 select * into v_assignment from public.user_roles where id=p_role_assignment_id for update;
 if not found then raise exception 'Role assignment not found' using errcode='P0002'; end if;
 if v_assignment.role='director' then raise exception 'Director grants cannot be revoked through staff management' using errcode='42501'; end if;
 delete from public.user_roles where id=p_role_assignment_id;
 insert into public.role_audit_log(actor_user_id,target_user_id,action,details) values(p_actor_user_id,v_assignment.user_id,'role_revoked',jsonb_build_object('role',v_assignment.role,'branch_id',v_assignment.branch_id,'role_assignment_id',v_assignment.id));
 insert into public.mc_director_audit_log(actor_user_id,action,target_type,target_id,details) values(p_actor_user_id,'role_revoked','role',v_assignment.id::text,jsonb_build_object('target_user_id',v_assignment.user_id,'role',v_assignment.role,'branch_id',v_assignment.branch_id));
 return jsonb_build_object('revoked',true,'user_id',v_assignment.user_id,'role',v_assignment.role,'branch_id',v_assignment.branch_id);
end; $$;
revoke all on function public.mc_revoke_user_role_with_audit(uuid,bigint) from public,anon,authenticated;
grant execute on function public.mc_revoke_user_role_with_audit(uuid,bigint) to service_role;

create or replace function public.mc_director_update_app_settings(p_actor_user_id uuid,p_changes jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_allowed text[]:=array['international_registration_enabled','competition_rewards_enabled','motivation_strip_enabled','home_advert_strip_enabled','group_meetings_enabled','voice_changer_enabled','support_payments_enabled','student_adverts_enabled','parent_teacher_adverts_enabled','student_advert_submission_enabled']; v_key text;
begin
 if p_actor_user_id is null or p_changes is null or jsonb_typeof(p_changes)<>'object' or p_changes='{}'::jsonb then raise exception 'Director and settings changes required' using errcode='22023'; end if;
 if not exists(select 1 from public.user_roles where user_id=p_actor_user_id and role='director' and branch_id is null) then raise exception 'Global Director permission required' using errcode='42501'; end if;
 for v_key in select jsonb_object_keys(p_changes) loop if not(v_key=any(v_allowed)) or jsonb_typeof(p_changes->v_key)<>'boolean' then raise exception 'Unsupported setting or invalid value: %',v_key using errcode='22023'; end if; end loop;
 update public.mc_app_settings set
 international_registration_enabled=coalesce((p_changes->>'international_registration_enabled')::boolean,international_registration_enabled),
 competition_rewards_enabled=coalesce((p_changes->>'competition_rewards_enabled')::boolean,competition_rewards_enabled),
 motivation_strip_enabled=coalesce((p_changes->>'motivation_strip_enabled')::boolean,motivation_strip_enabled),
 home_advert_strip_enabled=coalesce((p_changes->>'home_advert_strip_enabled')::boolean,home_advert_strip_enabled),
 group_meetings_enabled=coalesce((p_changes->>'group_meetings_enabled')::boolean,group_meetings_enabled),
 voice_changer_enabled=coalesce((p_changes->>'voice_changer_enabled')::boolean,voice_changer_enabled),
 support_payments_enabled=coalesce((p_changes->>'support_payments_enabled')::boolean,support_payments_enabled),
 student_adverts_enabled=coalesce((p_changes->>'student_adverts_enabled')::boolean,student_adverts_enabled),
 parent_teacher_adverts_enabled=coalesce((p_changes->>'parent_teacher_adverts_enabled')::boolean,parent_teacher_adverts_enabled),
 student_advert_submission_enabled=coalesce((p_changes->>'student_advert_submission_enabled')::boolean,student_advert_submission_enabled),
 updated_by=p_actor_user_id,updated_at=now() where id=true;
 insert into public.mc_director_audit_log(actor_user_id,action,target_type,target_id,details) values(p_actor_user_id,'app_settings_updated','app_setting','global',p_changes);
 return (select to_jsonb(s) from public.mc_app_settings s where id=true);
end; $$;
revoke all on function public.mc_director_update_app_settings(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.mc_director_update_app_settings(uuid,jsonb) to service_role;

