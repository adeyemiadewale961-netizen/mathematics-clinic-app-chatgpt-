alter table public.mc_lesson_topics
  add column if not exists academic_levels smallint[] not null default '{}'::smallint[],
  add column if not exists audience_roles text[] not null default '{}'::text[];

update public.mc_lesson_topics t
set academic_levels = coalesce((
  select array_agg(distinct l.academic_level::smallint order by l.academic_level::smallint)
  from public.mc_lesson_topic_levels l where l.topic_id=t.id
), '{}'::smallint[]);

update public.mc_lesson_units u
set academic_levels = coalesce(nullif(u.academic_levels, '{}'::smallint[]), (
  select array_agg(distinct l.academic_level::smallint order by l.academic_level::smallint)
  from public.mc_lesson_topic_levels l where l.topic_id=u.topic_id
), '{}'::smallint[]),
audience_roles = coalesce(u.audience_roles, '{}'::text[]);

alter table public.mc_lesson_topics
  drop constraint if exists mc_lesson_topics_academic_levels_check,
  drop constraint if exists mc_lesson_topics_audience_roles_check;
alter table public.mc_lesson_topics
  add constraint mc_lesson_topics_academic_levels_check check (academic_levels <@ array[1,2,3]::smallint[]),
  add constraint mc_lesson_topics_audience_roles_check check (audience_roles <@ array['teacher','parent']::text[]);

alter table public.mc_lesson_units
  drop constraint if exists mc_lesson_units_academic_levels_check,
  drop constraint if exists mc_lesson_units_audience_roles_check;
alter table public.mc_lesson_units
  add constraint mc_lesson_units_academic_levels_check check (academic_levels <@ array[1,2,3]::smallint[]),
  add constraint mc_lesson_units_audience_roles_check check (audience_roles <@ array['student','teacher','parent']::text[]);

with recursive descendants as (
  select id as ancestor_id, id as descendant_id from public.mc_lesson_topics
  union all
  select d.ancestor_id, child.id
  from descendants d
  join public.mc_lesson_topics child on child.parent_topic_id=d.descendant_id
), inherited_roles as (
  select d.ancestor_id,
         array_agg(distinct role_name order by role_name)::text[] as roles
  from descendants d
  join public.mc_lesson_units u on u.topic_id=d.descendant_id
  cross join lateral unnest(coalesce(u.audience_roles,'{}'::text[])) as role_name
  where role_name in ('teacher','parent')
  group by d.ancestor_id
)
update public.mc_lesson_topics t
set audience_roles=coalesce(r.roles,'{}'::text[])
from inherited_roles r
where r.ancestor_id=t.id;

create or replace function public.mc_sync_lesson_topic_level_links()
returns trigger language plpgsql set search_path = '' as $$
begin
  delete from public.mc_lesson_topic_levels where topic_id = new.id;
  insert into public.mc_lesson_topic_levels(topic_id, academic_level)
  select new.id, level_value from unnest(coalesce(new.academic_levels, '{}'::smallint[])) as level_value
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists mc_sync_lesson_topic_level_links on public.mc_lesson_topics;
create trigger mc_sync_lesson_topic_level_links
after insert or update of academic_levels on public.mc_lesson_topics
for each row execute function public.mc_sync_lesson_topic_level_links();

create or replace function public.mc_start_lesson_watch_session(p_youtube_video_id text)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare
  v_user uuid := auth.uid(); v_video uuid; v_unit uuid; v_role text; v_level integer; v_session uuid;
begin
  if v_user is null then raise exception 'Sign in to watch lessons'; end if;
  select a.account_role into v_role from public.mc_clinic_identity_links l
  join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
  where l.user_id=v_user and a.account_status='active';
  if v_role is null then raise exception 'An active Clinic account is required'; end if;
  select academic_level into v_level from public.user_profiles where user_id=v_user;
  select id into v_video from public.mc_lesson_videos where youtube_video_id=p_youtube_video_id and is_published;
  if v_video is not null then
    if not exists(select 1 from public.mc_lesson_video_audiences aud where aud.video_id=v_video and
      ((v_role='student' and aud.association_id in ('student','student-teacher'))
       or (v_role='teacher' and aud.association_id in ('teacher','student-teacher','pta'))
       or (v_role='parent' and aud.association_id in ('parent','pta'))
       or (v_role in ('lead','director','lead_admin') and aud.association_id in ('student','student-teacher','teacher','parent','pta'))))
    then raise exception 'This lesson is not shared with your association'; end if;
    if v_role='student' and not exists(select 1 from public.mc_lesson_video_topics vt
      join public.mc_lesson_topic_levels tl on tl.topic_id=vt.topic_id
      where vt.video_id=v_video and tl.academic_level=v_level)
    then raise exception 'This lesson is outside your selected academic level'; end if;
  else
    select u.id into v_unit from public.mc_lesson_units u
    where u.youtube_video_id=p_youtube_video_id and u.is_published
      and ((v_role='student' and v_level = any(coalesce(u.academic_levels, '{}'::smallint[])))
        or (v_role='teacher' and 'teacher'=any(coalesce(u.audience_roles, '{}'::text[])))
        or (v_role='parent' and 'parent'=any(coalesce(u.audience_roles, '{}'::text[])))
        or (v_role in ('lead','director','lead_admin')))
      and not exists (
        with recursive ancestors as (
          select t.id,t.parent_topic_id,t.academic_levels,t.audience_roles
          from public.mc_lesson_topics t where t.id=u.topic_id
          union all
          select p.id,p.parent_topic_id,p.academic_levels,p.audience_roles
          from public.mc_lesson_topics p join ancestors a on a.parent_topic_id=p.id
        )
        select 1 from ancestors a
        where (v_role='student' and not (v_level=any(coalesce(a.academic_levels,'{}'::smallint[]))))
           or (v_role='teacher' and not ('teacher'=any(coalesce(a.audience_roles,'{}'::text[]))))
           or (v_role='parent' and not ('parent'=any(coalesce(a.audience_roles,'{}'::text[]))))
      )
    order by u.sort_order limit 1;
    if v_unit is null then raise exception 'This lesson is not published or is not shared with your account type'; end if;
  end if;
  insert into public.mc_lesson_watch_sessions(user_id,lesson_video_id,lesson_unit_id,youtube_video_id)
  values(v_user,v_video,v_unit,p_youtube_video_id) returning id into v_session;
  return v_session;
end;
$function$;

comment on column public.mc_lesson_topics.academic_levels is 'Exact student levels allowed to see this topic or subtopic.';
comment on column public.mc_lesson_topics.audience_roles is 'Non-student account roles allowed to see this topic or subtopic: teacher and parent.';
comment on column public.mc_lesson_units.academic_levels is 'Exact student levels allowed to see this individual lesson unit.';
comment on column public.mc_lesson_units.audience_roles is 'Non-student account roles allowed to see this individual lesson unit: teacher and parent.';
