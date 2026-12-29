-- Teacher ranks, earned mentorship capacity, and teacher-only awareness banners.
-- Rank labels replace the old Stage terminology; the original function remains for compatibility.

create or replace function public.mc_teacher_rank(p_user_id uuid default auth.uid())
returns smallint
language sql stable security definer set search_path=public
as $$
  select public.mc_teacher_stage(p_user_id);
$$;
revoke all on function public.mc_teacher_rank(uuid) from public, anon;
grant execute on function public.mc_teacher_rank(uuid) to authenticated, service_role;
comment on function public.mc_teacher_rank(uuid) is
'Teacher-only progression: Rank 1 registered; Rank 2 competition participant; Rank 3 credentials/application submitted; Rank 4 Director-approved. Students and parents do not have ranks.';

-- A teacher starts with two mentorship places. Each distinct competition in which
-- the teacher completes the competition stage earns one additional place.
-- A Director-approved custom capacity remains authoritative.
create or replace function public.mc_teacher_earned_mentee_capacity(p_user_id uuid default auth.uid())
returns integer
language plpgsql stable security definer set search_path=public
as $$
declare
  v_clinic text;
  v_custom boolean;
  v_capacity integer;
  v_completed integer;
begin
  if p_user_id is null or (auth.role() <> 'service_role' and p_user_id <> auth.uid()) then
    raise exception 'You can only check your own mentorship capacity.' using errcode='42501';
  end if;
  select i.clinic_id, coalesce(p.mentee_capacity_is_custom,false), p.mentee_capacity
    into v_clinic, v_custom, v_capacity
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id and a.account_role='teacher' and a.account_status='active'
  left join public.mc_teacher_profiles p on p.user_id=i.user_id
  where i.user_id=p_user_id and i.identity_kind='phone_pin';
  if v_clinic is null then raise exception 'Active teacher account required.' using errcode='42501'; end if;
  if v_custom then return greatest(2,coalesce(v_capacity,2)); end if;
  select count(distinct e.competition_id)::integer into v_completed
  from public.mc_competition_entries e
  join public.mc_competition_stages s on s.id=e.stage_id
  where e.user_id=p_user_id
    and s.status='completed'
    and coalesce(e.entry_status,'') not in ('disqualified');
  return 2 + coalesce(v_completed,0);
end;
$$;
revoke all on function public.mc_teacher_earned_mentee_capacity(uuid) from public, anon;
grant execute on function public.mc_teacher_earned_mentee_capacity(uuid) to authenticated, service_role;
comment on function public.mc_teacher_earned_mentee_capacity(uuid) is
'Two initial mentee places plus one for each distinct completed competition. Director-approved custom capacity overrides the earned calculation.';

-- Recheck earned capacity while holding the teacher profile lock so simultaneous
-- student acceptances cannot exceed the teacher's earned limit.
create or replace function public.mc_teacher_activate_link_with_capacity(
  p_link_id uuid,
  p_teacher_clinic_id text
) returns jsonb
language plpgsql
set search_path=public
as $$
declare
  v_user uuid;
  v_capacity integer;
  v_active_count integer;
  v_updated integer;
begin
  select i.user_id into v_user
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id and a.account_role='teacher' and a.account_status='active'
  where i.clinic_id=p_teacher_clinic_id and i.identity_kind='phone_pin'
  for update of a;
  if v_user is null then return jsonb_build_object('ok',false,'reason','teacher_profile_missing'); end if;
  v_capacity := public.mc_teacher_earned_mentee_capacity(v_user);
  select count(*)::integer into v_active_count
  from public.mc_teacher_student_links
  where teacher_clinic_id=p_teacher_clinic_id and status='active';
  if v_active_count >= v_capacity then
    return jsonb_build_object('ok',false,'reason','capacity_reached','capacity',v_capacity,'active_mentees',v_active_count);
  end if;
  update public.mc_teacher_student_links
  set status='active',confirmed_at=now(),updated_at=now()
  where id=p_link_id and teacher_clinic_id=p_teacher_clinic_id and status='pending_confirmation';
  get diagnostics v_updated=row_count;
  if v_updated <> 1 then return jsonb_build_object('ok',false,'reason','request_not_pending','capacity',v_capacity); end if;
  return jsonb_build_object('ok',true,'capacity',v_capacity,'active_mentees',v_active_count+1);
end;
$$;
revoke all on function public.mc_teacher_activate_link_with_capacity(uuid,text) from public, anon, authenticated;
grant execute on function public.mc_teacher_activate_link_with_capacity(uuid,text) to service_role;

-- Parent and teacher awareness messages are separated by role on the existing
-- shared home board. These are teacher-specific tips; no new board is created.
insert into public.mc_motivational_messages
  (message,message_type,audience_roles,academic_levels,display_seconds,schedule_mode,active,priority)
select v.message,'motivation',array['teacher']::text[],array[1,2,3]::smallint[],10,'anytime',true,20
from (values
 ('Do you know that you can use TTT (Time, Task and Target) to organise your timetable, tasks and targets? Keep your teaching and personal goals on track.'),
 ('Do you know that you can organise public and private online tutorials through the Tutorials section? Explore the tutorial tools when you become eligible.'),
 ('Do you know that Mathematics Clinic has a wide range of mathematics lessons to strengthen your knowledge and support your classroom teaching?'),
 ('Do you know that teachers also benefit from revising multiplication tables? Keep the basics fresh and make quick calculations easier.'),
 ('Do you know that competing with fellow teachers can make you better? Healthy competition builds skill, confidence and friendship.'),
 ('Do you know that you can practise solving challenging mathematics questions? Sharpen your problem-solving skills and grow professionally.'),
 ('Do you know that you can link students to your teacher account for mentorship? Build meaningful learning relationships with your mentees.'),
 ('Do you know that you can assign tasks to every student successfully linked to your teacher account? Give your mentees focused practice.'),
 ('Do you know that you can review your linked students and manage their learning support from your mentoring area? Stay involved in their progress.'),
 ('Do you know that regular revision helps teachers explain concepts with greater confidence? Keep learning alongside your students.')
) as v(message)
where not exists (
 select 1 from public.mc_motivational_messages x
 where x.message=v.message and x.audience_roles=array['teacher']::text[]
);
