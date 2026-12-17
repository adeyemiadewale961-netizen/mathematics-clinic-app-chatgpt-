-- Teacher mentoring relationships, Director controls, and shared parent/teacher TTT permissions.
alter table public.mc_teacher_profiles
  add column if not exists highest_degree text not null default '',
  add column if not exists teacher_type text not null default '',
  add column if not exists course_of_study text not null default '',
  add column if not exists teaches_mathematics boolean not null default false,
  add column if not exists solve_difficult_questions_opt_in boolean not null default false;

create table if not exists public.mc_relationship_settings (
  id boolean primary key default true check (id = true),
  parent_links_enabled boolean not null default true,
  teacher_links_enabled boolean not null default true,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.mc_relationship_settings(id,parent_links_enabled,teacher_links_enabled)
values(true,true,true) on conflict(id) do nothing;
alter table public.mc_relationship_settings enable row level security;
revoke all on public.mc_relationship_settings from anon, authenticated;

create table if not exists public.mc_teacher_student_links (
  id uuid primary key default gen_random_uuid(),
  teacher_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  student_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  requested_by_user_id uuid not null references auth.users(id) on delete restrict,
  status text not null default 'pending_confirmation' check(status in ('pending_confirmation','active','declined','revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz,
  revoked_at timestamptz,
  check(teacher_clinic_id <> student_clinic_id),
  unique(teacher_clinic_id,student_clinic_id)
);
create index if not exists mc_teacher_student_links_teacher_status_idx on public.mc_teacher_student_links(teacher_clinic_id,status,created_at desc);
create index if not exists mc_teacher_student_links_student_status_idx on public.mc_teacher_student_links(student_clinic_id,status,created_at desc);
alter table public.mc_teacher_student_links enable row level security;
revoke all on public.mc_teacher_student_links from anon, authenticated;

create table if not exists public.mc_teacher_student_tasks (
  id uuid primary key default gen_random_uuid(),
  teacher_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  student_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  title text not null check(char_length(title) between 2 and 120),
  instructions text not null default '' check(char_length(instructions) <= 2000),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  completed_by_user_id uuid references auth.users(id)
);
create index if not exists mc_teacher_student_tasks_teacher_idx on public.mc_teacher_student_tasks(teacher_clinic_id,created_at desc);
create index if not exists mc_teacher_student_tasks_student_idx on public.mc_teacher_student_tasks(student_clinic_id,created_at desc);
create index if not exists mc_relationship_settings_updated_by_idx on public.mc_relationship_settings(updated_by);
create index if not exists mc_teacher_student_links_requested_by_user_id_idx on public.mc_teacher_student_links(requested_by_user_id);
create index if not exists mc_teacher_student_tasks_completed_by_user_id_idx on public.mc_teacher_student_tasks(completed_by_user_id);
alter table public.mc_teacher_student_tasks enable row level security;
revoke all on public.mc_teacher_student_tasks from anon, authenticated;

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
     and exists(select 1 from public.mc_teacher_profiles p where p.user_id=auth.uid() and p.status='approved')
     and exists(select 1 from public.mc_teacher_student_links l where l.teacher_clinic_id=v_actor_clinic and l.student_clinic_id=v_child_clinic and l.status='active');
 end if;
 return false;
end;
$fn$;
revoke all on function public.mc_ttt_can_manage_student(uuid) from public, anon, authenticated;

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
   if not exists(select 1 from public.mc_teacher_profiles p where p.user_id=auth.uid() and p.status='approved') then
     raise exception 'Your teacher application must be approved by the Director before managing mentees' using errcode='42501';
   end if;
   return query select ci.user_id,c.clinic_id,c.full_name,c.academic_level,c.academic_track
   from public.mc_teacher_student_links l join public.mc_clinic_accounts c on c.clinic_id=l.student_clinic_id and c.account_status='active'
   join public.mc_clinic_auth_identities ci on ci.clinic_id=c.clinic_id and ci.identity_kind='phone_pin'
   where l.teacher_clinic_id=v_clinic and l.status='active' order by c.full_name;
 else
   raise exception 'Only parents and approved teachers can manage linked students' using errcode='42501';
 end if;
end;
$fn$;

create or replace function public.mc_ttt_ensure_child_defaults(p_child_user_id uuid)
returns integer language plpgsql security definer set search_path=''
as $fn$
declare v_count integer;
begin
 if not public.mc_ttt_can_manage_student(p_child_user_id) then
   raise exception 'This student is not linked to your parent or approved teacher account' using errcode='42501';
 end if;
 insert into public.mc_ttt_slots(user_id,day_of_week,hour_of_day,activity,color,timezone,created_at,updated_at)
 select p_child_user_id,d,h,'School','#64748b','Africa/Lagos',now(),now()
 from generate_series(1,5) d cross join generate_series(7,14) h
 on conflict(user_id,day_of_week,hour_of_day) do nothing;
 get diagnostics v_count=row_count; return v_count;
end;
$fn$;

create or replace function public.mc_ttt_get_child_slots(p_child_user_id uuid)
returns setof public.mc_ttt_slots language plpgsql stable security definer set search_path=''
as $fn$
begin
 if not public.mc_ttt_can_manage_student(p_child_user_id) then
  raise exception 'This student is not linked to your parent or approved teacher account' using errcode='42501';
 end if;
 return query select s.* from public.mc_ttt_slots s where s.user_id=p_child_user_id order by s.day_of_week,s.hour_of_day;
end;
$fn$;

create or replace function public.mc_ttt_upsert_child_slot(p_child_user_id uuid,p_day smallint,p_hour smallint,p_activity text,p_subject text,p_color text,p_notes text,p_enabled boolean default true,p_timezone text default 'Africa/Lagos')
returns public.mc_ttt_slots language plpgsql security definer set search_path=''
as $fn$
declare v_row public.mc_ttt_slots;
begin
 if not public.mc_ttt_can_manage_student(p_child_user_id) then
  raise exception 'This student is not linked to your parent or approved teacher account' using errcode='42501';
 end if;
 if p_day<0 or p_day>6 or p_hour<0 or p_hour>23 or char_length(btrim(coalesce(p_activity,'')))<1 then
  raise exception 'Choose a valid day, hour and task' using errcode='22023';
 end if;
 insert into public.mc_ttt_slots(user_id,day_of_week,hour_of_day,activity,subject,color,notes,enabled,timezone,updated_at)
 values(p_child_user_id,p_day,p_hour,btrim(p_activity),nullif(btrim(coalesce(p_subject,'')),''),coalesce(p_color,'#2563eb'),coalesce(p_notes,''),coalesce(p_enabled,true),coalesce(nullif(p_timezone,''),'Africa/Lagos'),now())
 on conflict(user_id,day_of_week,hour_of_day) do update set activity=excluded.activity,subject=excluded.subject,color=excluded.color,notes=excluded.notes,enabled=excluded.enabled,timezone=excluded.timezone,completed_at=null,updated_at=now()
 returning * into v_row;
 insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
 values(p_child_user_id,'ttt','TTT timetable updated','Your parent or teacher updated your Time, Task and Target timetable. Open TTT to refresh your reminders.',jsonb_build_object('type','ttt_schedule_updated','day',p_day,'hour',p_hour),now(),'ttt-updated:'||p_child_user_id::text||':'||p_day::text||':'||p_hour::text||':'||extract(epoch from now())::bigint::text);
 return v_row;
end;
$fn$;

create or replace function public.mc_ttt_delete_child_slot(p_child_user_id uuid,p_day smallint,p_hour smallint)
returns boolean language plpgsql security definer set search_path=''
as $fn$
begin
 if not public.mc_ttt_can_manage_student(p_child_user_id) then
  raise exception 'This student is not linked to your parent or approved teacher account' using errcode='42501';
 end if;
 delete from public.mc_ttt_slots where user_id=p_child_user_id and day_of_week=p_day and hour_of_day=p_hour;
 return found;
end;
$fn$;

create or replace function public.mc_ttt_mark_child_done(p_child_user_id uuid,p_day smallint,p_hour smallint,p_done boolean)
returns boolean language plpgsql security definer set search_path=''
as $fn$
begin
 if not public.mc_ttt_can_manage_student(p_child_user_id) then
  raise exception 'This student is not linked to your parent or approved teacher account' using errcode='42501';
 end if;
 update public.mc_ttt_slots set completed_at=case when p_done then now() else null end,updated_at=now()
 where user_id=p_child_user_id and day_of_week=p_day and hour_of_day=p_hour;
 return found;
end;
$fn$;

create or replace function public.mc_ttt_get_child_rest_summary(p_child_user_id uuid)
returns table(day_of_week smallint,day_rest_hours smallint,night_rest_hours smallint,total_rest_hours smallint,updated_at timestamptz)
language plpgsql stable security definer set search_path=''
as $fn$
begin
 if not public.mc_ttt_can_manage_student(p_child_user_id) then
  raise exception 'This student is not linked to your parent or approved teacher account' using errcode='42501';
 end if;
 return query select r.day_of_week,r.day_rest_hours,r.night_rest_hours,r.total_rest_hours,r.updated_at
 from public.mc_ttt_rest_summary r where r.user_id=p_child_user_id order by r.day_of_week;
end;
$fn$;

revoke all on function public.mc_ttt_list_children() from public, anon;
revoke all on function public.mc_ttt_ensure_child_defaults(uuid) from public, anon;
revoke all on function public.mc_ttt_get_child_slots(uuid) from public, anon;
revoke all on function public.mc_ttt_upsert_child_slot(uuid,smallint,smallint,text,text,text,text,boolean,text) from public, anon;
revoke all on function public.mc_ttt_delete_child_slot(uuid,smallint,smallint) from public, anon;
revoke all on function public.mc_ttt_mark_child_done(uuid,smallint,smallint,boolean) from public, anon;
revoke all on function public.mc_ttt_get_child_rest_summary(uuid) from public, anon;
grant execute on function public.mc_ttt_list_children() to authenticated;
grant execute on function public.mc_ttt_ensure_child_defaults(uuid) to authenticated;
grant execute on function public.mc_ttt_get_child_slots(uuid) to authenticated;
grant execute on function public.mc_ttt_upsert_child_slot(uuid,smallint,smallint,text,text,text,text,boolean,text) to authenticated;
grant execute on function public.mc_ttt_delete_child_slot(uuid,smallint,smallint) to authenticated;
grant execute on function public.mc_ttt_mark_child_done(uuid,smallint,smallint,boolean) to authenticated;
grant execute on function public.mc_ttt_get_child_rest_summary(uuid) to authenticated;
