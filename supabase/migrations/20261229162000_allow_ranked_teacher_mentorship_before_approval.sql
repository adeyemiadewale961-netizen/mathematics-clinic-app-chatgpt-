-- Teachers may mentor within their earned two-plus-competition capacity before CV approval.
-- Director-approved status is not a prerequisite for activating a paid/earned mentorship link.
create or replace function public.mc_ttt_can_manage_student(p_child_user_id uuid)
returns boolean language plpgsql stable security definer set search_path=''
as $fn$
declare v_actor_clinic text; v_actor_role text; v_child_clinic text; v_enabled boolean;
begin
 if auth.uid() is null then return false; end if;
 select a.clinic_id,a.account_role into v_actor_clinic,v_actor_role
 from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id
 where i.user_id=auth.uid() and i.identity_kind='phone_pin' and a.account_status='active' limit 1;
 select a.clinic_id into v_child_clinic
 from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id
 where i.user_id=p_child_user_id and i.identity_kind='phone_pin' and a.account_role='student' and a.account_status='active' limit 1;
 if v_actor_clinic is null or v_child_clinic is null then return false; end if;
 if v_actor_role='parent' then
   select coalesce(s.parent_links_enabled,true) into v_enabled from public.mc_relationship_settings s where s.id=true;
   return coalesce(v_enabled,true) and exists(select 1 from public.mc_parent_child_links l where l.parent_clinic_id=v_actor_clinic and l.child_clinic_id=v_child_clinic);
 elsif v_actor_role='teacher' then
   select coalesce(s.teacher_links_enabled,true) into v_enabled from public.mc_relationship_settings s where s.id=true;
   return coalesce(v_enabled,true)
     and exists(select 1 from public.mc_teacher_student_links l where l.teacher_clinic_id=v_actor_clinic and l.student_clinic_id=v_child_clinic and l.status='active')
     and exists(select 1 from public.mc_teacher_student_links l where l.teacher_clinic_id=v_actor_clinic and l.status='active')
     and (select count(*) from public.mc_teacher_student_links l where l.teacher_clinic_id=v_actor_clinic and l.status='active')
       <= coalesce((select public.mc_teacher_earned_mentee_capacity(auth.uid())),2);
 end if;
 return false;
end;
$fn$;
revoke all on function public.mc_ttt_can_manage_student(uuid) from public,anon,authenticated;
grant execute on function public.mc_ttt_can_manage_student(uuid) to authenticated;

create or replace function public.mc_ttt_list_children()
returns table(child_user_id uuid,clinic_id text,full_name text,academic_level smallint,academic_track text)
language plpgsql stable security definer set search_path=''
as $fn$
declare v_clinic text; v_role text; v_enabled boolean;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.clinic_id,a.account_role into v_clinic,v_role from public.mc_clinic_auth_identities i
 join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id
 where i.user_id=auth.uid() and i.identity_kind='phone_pin' and a.account_status='active' limit 1;
 if v_clinic is null then raise exception 'Active Clinic account required' using errcode='42501'; end if;
 if v_role='parent' then
   select coalesce(parent_links_enabled,true) into v_enabled from public.mc_relationship_settings where id=true;
   if not coalesce(v_enabled,true) then raise exception 'Parent–student connections are currently disabled by the Director' using errcode='42501'; end if;
   return query select ci.user_id,c.clinic_id,c.full_name,c.academic_level,c.academic_track
   from public.mc_parent_child_links l join public.mc_clinic_accounts c on c.clinic_id=l.child_clinic_id and c.account_status='active'
   join public.mc_clinic_auth_identities ci on ci.clinic_id=c.clinic_id and ci.identity_kind='phone_pin'
   where l.parent_clinic_id=v_clinic order by c.full_name;
 elsif v_role='teacher' then
   select coalesce(teacher_links_enabled,true) into v_enabled from public.mc_relationship_settings where id=true;
   if not coalesce(v_enabled,true) then raise exception 'Teacher–student mentoring is currently disabled by the Director' using errcode='42501'; end if;
   return query select ci.user_id,c.clinic_id,c.full_name,c.academic_level,c.academic_track
   from public.mc_teacher_student_links l join public.mc_clinic_accounts c on c.clinic_id=l.student_clinic_id and c.account_status='active'
   join public.mc_clinic_auth_identities ci on ci.clinic_id=c.clinic_id and ci.identity_kind='phone_pin'
   where l.teacher_clinic_id=v_clinic and l.status='active'
   and (select count(*) from public.mc_teacher_student_links active_links where active_links.teacher_clinic_id=v_clinic and active_links.status='active')
     <= coalesce((select public.mc_teacher_earned_mentee_capacity(auth.uid())),2)
   order by c.full_name;
 else
   raise exception 'Only parents and teachers can manage linked students' using errcode='42501';
 end if;
end;
$fn$;
revoke all on function public.mc_ttt_list_children() from public,anon;
grant execute on function public.mc_ttt_list_children() to authenticated;
