-- Weekly Time / Task Timetable (TTT), parent-managed child schedules and scheduled push reminders.
create table if not exists public.mc_ttt_slots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  hour_of_day smallint not null check (hour_of_day between 0 and 23),
  activity text not null check (length(btrim(activity)) between 1 and 80),
  subject text,
  color text not null default '#2563eb' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  notes text not null default '',
  completed_at timestamptz,
  enabled boolean not null default true,
  timezone text not null default 'Africa/Lagos',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, day_of_week, hour_of_day)
);
create index if not exists mc_ttt_slots_user_day_idx on public.mc_ttt_slots(user_id,day_of_week,hour_of_day);
alter table public.mc_ttt_slots enable row level security;
revoke all on public.mc_ttt_slots from anon,public;
grant select,insert,update,delete on public.mc_ttt_slots to authenticated;
create policy mc_ttt_slots_select_own on public.mc_ttt_slots for select to authenticated using(user_id=(select auth.uid()));
create policy mc_ttt_slots_insert_own on public.mc_ttt_slots for insert to authenticated with check(user_id=(select auth.uid()));
create policy mc_ttt_slots_update_own on public.mc_ttt_slots for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy mc_ttt_slots_delete_own on public.mc_ttt_slots for delete to authenticated using(user_id=(select auth.uid()));

create table if not exists public.mc_ttt_preferences(
 user_id uuid primary key references auth.users(id) on delete cascade,
 custom_activities text[] not null default '{}',
 custom_subjects jsonb not null default '{"Science":[],"Commercial":[],"Arts":[]}'::jsonb,
 updated_at timestamptz not null default now()
);
alter table public.mc_ttt_preferences enable row level security;
revoke all on public.mc_ttt_preferences from anon,public;
grant select,insert,update on public.mc_ttt_preferences to authenticated;
create policy mc_ttt_preferences_select_own on public.mc_ttt_preferences for select to authenticated using(user_id=(select auth.uid()));
create policy mc_ttt_preferences_insert_own on public.mc_ttt_preferences for insert to authenticated with check(user_id=(select auth.uid()));
create policy mc_ttt_preferences_update_own on public.mc_ttt_preferences for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

create or replace function public.mc_ttt_list_children()
returns table(child_user_id uuid,clinic_id text,full_name text,academic_level smallint)
language plpgsql stable security definer set search_path=''
as $$
declare v_parent_clinic_id text;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.clinic_id into v_parent_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id
 where i.user_id=auth.uid() and a.account_role='parent' and a.account_status='active' limit 1;
 if v_parent_clinic_id is null then raise exception 'Parent account required' using errcode='42501'; end if;
 return query select ci.user_id,c.clinic_id,c.full_name,c.academic_level from public.mc_parent_child_links l
 join public.mc_clinic_accounts c on c.clinic_id=l.child_clinic_id and c.account_status='active'
 join public.mc_clinic_auth_identities ci on ci.clinic_id=c.clinic_id where l.parent_clinic_id=v_parent_clinic_id order by c.full_name;
end; $$;

create or replace function public.mc_ttt_get_child_slots(p_child_user_id uuid)
returns setof public.mc_ttt_slots language plpgsql stable security definer set search_path=''
as $$
declare v_parent_clinic_id text; v_child_clinic_id text;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.clinic_id into v_parent_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id where i.user_id=auth.uid() and a.account_role='parent' and a.account_status='active' limit 1;
 select c.clinic_id into v_child_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts c on c.clinic_id=i.clinic_id where i.user_id=p_child_user_id and c.account_role='student' and c.account_status='active' limit 1;
 if v_parent_clinic_id is null or v_child_clinic_id is null or not exists(select 1 from public.mc_parent_child_links l where l.parent_clinic_id=v_parent_clinic_id and l.child_clinic_id=v_child_clinic_id) then raise exception 'This child is not linked to your parent account' using errcode='42501'; end if;
 return query select s.* from public.mc_ttt_slots s where s.user_id=p_child_user_id order by s.day_of_week,s.hour_of_day;
end; $$;

create or replace function public.mc_ttt_upsert_child_slot(p_child_user_id uuid,p_day smallint,p_hour smallint,p_activity text,p_subject text,p_color text,p_notes text,p_enabled boolean default true,p_timezone text default 'Africa/Lagos')
returns public.mc_ttt_slots language plpgsql security definer set search_path=''
as $$
declare v_parent_clinic_id text; v_child_clinic_id text; v_row public.mc_ttt_slots;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.clinic_id into v_parent_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id where i.user_id=auth.uid() and a.account_role='parent' and a.account_status='active' limit 1;
 select c.clinic_id into v_child_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts c on c.clinic_id=i.clinic_id where i.user_id=p_child_user_id and c.account_role='student' and c.account_status='active' limit 1;
 if v_parent_clinic_id is null or v_child_clinic_id is null or not exists(select 1 from public.mc_parent_child_links l where l.parent_clinic_id=v_parent_clinic_id and l.child_clinic_id=v_child_clinic_id) then raise exception 'This child is not linked to your parent account' using errcode='42501'; end if;
 insert into public.mc_ttt_slots(user_id,day_of_week,hour_of_day,activity,subject,color,notes,enabled,timezone,updated_at)
 values(p_child_user_id,p_day,p_hour,btrim(p_activity),nullif(btrim(coalesce(p_subject,'')),''),p_color,coalesce(p_notes,''),p_enabled,coalesce(nullif(p_timezone,''),'Africa/Lagos'),now())
 on conflict(user_id,day_of_week,hour_of_day) do update set activity=excluded.activity,subject=excluded.subject,color=excluded.color,notes=excluded.notes,enabled=excluded.enabled,timezone=excluded.timezone,completed_at=null,updated_at=now()
 returning * into v_row;
 return v_row;
end; $$;

create or replace function public.mc_ttt_delete_child_slot(p_child_user_id uuid,p_day smallint,p_hour smallint)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_parent_clinic_id text; v_child_clinic_id text;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.clinic_id into v_parent_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id where i.user_id=auth.uid() and a.account_role='parent' and a.account_status='active' limit 1;
 select c.clinic_id into v_child_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts c on c.clinic_id=i.clinic_id where i.user_id=p_child_user_id and c.account_role='student' and c.account_status='active' limit 1;
 if v_parent_clinic_id is null or v_child_clinic_id is null or not exists(select 1 from public.mc_parent_child_links l where l.parent_clinic_id=v_parent_clinic_id and l.child_clinic_id=v_child_clinic_id) then raise exception 'This child is not linked to your parent account' using errcode='42501'; end if;
 delete from public.mc_ttt_slots where user_id=p_child_user_id and day_of_week=p_day and hour_of_day=p_hour; return found;
end; $$;

create or replace function public.mc_ttt_mark_child_done(p_child_user_id uuid,p_day smallint,p_hour smallint,p_done boolean)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_parent_clinic_id text; v_child_clinic_id text;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.clinic_id into v_parent_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id where i.user_id=auth.uid() and a.account_role='parent' and a.account_status='active' limit 1;
 select c.clinic_id into v_child_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts c on c.clinic_id=i.clinic_id where i.user_id=p_child_user_id and c.account_role='student' and c.account_status='active' limit 1;
 if v_parent_clinic_id is null or v_child_clinic_id is null or not exists(select 1 from public.mc_parent_child_links l where l.parent_clinic_id=v_parent_clinic_id and l.child_clinic_id=v_child_clinic_id) then raise exception 'This child is not linked to your parent account' using errcode='42501'; end if;
 update public.mc_ttt_slots set completed_at=case when p_done then now() else null end,updated_at=now() where user_id=p_child_user_id and day_of_week=p_day and hour_of_day=p_hour; return found;
end; $$;

revoke all on function public.mc_ttt_list_children() from public,anon;
revoke all on function public.mc_ttt_get_child_slots(uuid) from public,anon;
revoke all on function public.mc_ttt_upsert_child_slot(uuid,smallint,smallint,text,text,text,text,boolean,text) from public,anon;
revoke all on function public.mc_ttt_delete_child_slot(uuid,smallint,smallint) from public,anon;
revoke all on function public.mc_ttt_mark_child_done(uuid,smallint,smallint,boolean) from public,anon;
grant execute on function public.mc_ttt_list_children() to authenticated;
grant execute on function public.mc_ttt_get_child_slots(uuid) to authenticated;
grant execute on function public.mc_ttt_upsert_child_slot(uuid,smallint,smallint,text,text,text,text,boolean,text) to authenticated;
grant execute on function public.mc_ttt_delete_child_slot(uuid,smallint,smallint) to authenticated;
grant execute on function public.mc_ttt_mark_child_done(uuid,smallint,smallint,boolean) to authenticated;

create or replace function public.mc_ttt_enqueue_due_notifications()
returns integer language plpgsql security definer set search_path=''
as $$
declare v_count integer;
begin
 insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
 select s.user_id,'ttt','Time for your TTT task',
 'It is time to '||s.activity||case when s.subject is not null then ' '||s.subject else '' end||'.',
 jsonb_build_object('kind','ttt_alarm','activity',s.activity,'subject',s.subject,'day',s.day_of_week,'hour',s.hour_of_day,'read_aloud',true),
 now(),'ttt:'||s.user_id::text||':'||s.day_of_week::text||':'||s.hour_of_day::text||':'||(now() at time zone coalesce(s.timezone,'Africa/Lagos'))::date::text
 from public.mc_ttt_slots s where s.enabled
 and extract(dow from (now() at time zone coalesce(s.timezone,'Africa/Lagos')))::smallint=s.day_of_week
 and extract(hour from (now() at time zone coalesce(s.timezone,'Africa/Lagos')))::smallint=s.hour_of_day
 and extract(minute from (now() at time zone coalesce(s.timezone,'Africa/Lagos')))::smallint=0
 on conflict(idempotency_key) where idempotency_key is not null do nothing;
 get diagnostics v_count=row_count; return v_count;
end; $$;
revoke all on function public.mc_ttt_enqueue_due_notifications() from public,anon,authenticated;
grant execute on function public.mc_ttt_enqueue_due_notifications() to service_role;
do $$ begin
 if exists(select 1 from cron.job where jobname='mc-ttt-notification-enqueue') then perform cron.unschedule('mc-ttt-notification-enqueue'); end if;
 perform cron.schedule('mc-ttt-notification-enqueue','* * * * *','select public.mc_ttt_enqueue_due_notifications();');
end; $$;
