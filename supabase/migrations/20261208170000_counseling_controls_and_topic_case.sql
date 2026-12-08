-- Counseling communication foundations and safe call feature gate.
alter table public.mc_app_settings
  add column if not exists counselor_calls_enabled boolean not null default false,
  add column if not exists counselor_voice_notes_enabled boolean not null default false,
  add column if not exists counselor_calls_provider_ready boolean not null default false,
  add column if not exists counselor_voice_notes_provider_ready boolean not null default false;

alter table public.mc_counseling_requests
  add column if not exists message text not null default '',
  add column if not exists staff_response text not null default '',
  add column if not exists responded_by uuid references auth.users(id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.mc_normalize_lesson_topic_title()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.title := upper(btrim(new.title));
  return new;
end;
$$;

drop trigger if exists mc_lesson_topic_title_uppercase on public.mc_lesson_topics;
create trigger mc_lesson_topic_title_uppercase
before insert or update of title on public.mc_lesson_topics
for each row execute function public.mc_normalize_lesson_topic_title();

update public.mc_lesson_topics set title = upper(btrim(title))
where title <> upper(btrim(title));

comment on column public.mc_app_settings.counselor_calls_enabled is
  'Director-controlled switch for student-initiated Customer Care/counselor calls. Defaults off until telephony is provisioned.';
comment on column public.mc_app_settings.counselor_voice_notes_enabled is
  'Director-controlled switch for counselor voice notes. Defaults off until a supported provider is provisioned.';


-- Counseling videos are classified separately from the academic curriculum.
create table if not exists public.mc_counseling_video_topics (
  video_id uuid not null references public.mc_lesson_videos(id) on delete cascade,
  topic_key text not null check (topic_key in ('academics','morals','school_life','home_life','street_life')),
  created_at timestamptz not null default now(),
  primary key (video_id, topic_key)
);
alter table public.mc_counseling_video_topics enable row level security;
drop policy if exists "published counseling video topics are readable" on public.mc_counseling_video_topics;
create policy "published counseling video topics are readable"
on public.mc_counseling_video_topics for select to authenticated
using (exists (select 1 from public.mc_lesson_videos v where v.id=video_id and v.is_published));
drop policy if exists "Director manages counseling video topics" on public.mc_counseling_video_topics;
create policy "Director manages counseling video topics"
on public.mc_counseling_video_topics for all to authenticated
using (public.mc_is_global_director())
with check (public.mc_is_global_director());

-- Ensure authenticated users can reach the RLS-protected counseling classification table.
grant select, insert, update, delete on public.mc_counseling_video_topics to authenticated;


-- Explicit Director-controlled delegation for official YouTube lesson selection.
create table if not exists public.mc_lesson_video_managers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  assigned_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
alter table public.mc_lesson_video_managers enable row level security;
drop policy if exists "Directors and assignees can read video manager grants" on public.mc_lesson_video_managers;
create policy "Directors and assignees can read video manager grants"
on public.mc_lesson_video_managers for select to authenticated
using (user_id = (select auth.uid()) or public.mc_is_global_director());
grant select on public.mc_lesson_video_managers to authenticated;

create or replace function public.mc_can_manage_lesson_videos()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.mc_is_global_director()
    or exists (
      select 1 from public.mc_lesson_video_managers m
      where m.user_id = (select auth.uid())
    );
$$;
revoke all on function public.mc_can_manage_lesson_videos() from public;
grant execute on function public.mc_can_manage_lesson_videos() to authenticated;

create or replace function public.mc_list_lesson_video_admins()
returns table(user_id uuid, display_name text, role text, is_assigned boolean)
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.mc_is_global_director() then
    raise exception 'Only the Director can manage YouTube video access' using errcode = '42501';
  end if;
  return query
    select distinct on (r.user_id)
      r.user_id,
      coalesce(nullif(p.display_name, ''), 'Clinic administrator')::text,
      r.role,
      exists (select 1 from public.mc_lesson_video_managers m where m.user_id = r.user_id)
    from public.user_roles r
    left join public.user_profiles p on p.user_id = r.user_id
    where r.role in ('admin', 'lead', 'lead_admin')
    order by r.user_id, r.role;
end;
$$;
revoke all on function public.mc_list_lesson_video_admins() from public;
grant execute on function public.mc_list_lesson_video_admins() to authenticated;

create or replace function public.mc_set_lesson_video_manager(p_user_id uuid, p_enabled boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.mc_is_global_director() then
    raise exception 'Only the Director can assign YouTube video access' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.user_roles r
    where r.user_id = p_user_id and r.role in ('admin', 'lead', 'lead_admin')
  ) then
    raise exception 'The selected account is not an eligible administrator' using errcode = '22023';
  end if;
  if p_enabled then
    insert into public.mc_lesson_video_managers(user_id, assigned_by)
    values (p_user_id, (select auth.uid()))
    on conflict (user_id) do update set assigned_by = excluded.assigned_by;
  else
    delete from public.mc_lesson_video_managers where user_id = p_user_id;
  end if;
end;
$$;
revoke all on function public.mc_set_lesson_video_manager(uuid, boolean) from public;
grant execute on function public.mc_set_lesson_video_manager(uuid, boolean) to authenticated;

-- Replace Director-only write policies with explicit Director-or-delegate checks.
drop policy if exists "Director inserts lesson topics" on public.mc_lesson_topics;
drop policy if exists "Director updates lesson topics" on public.mc_lesson_topics;
drop policy if exists "Director deletes lesson topics" on public.mc_lesson_topics;
create policy "Authorized lesson managers insert lesson topics" on public.mc_lesson_topics
for insert to authenticated with check (public.mc_can_manage_lesson_videos());
create policy "Authorized lesson managers update lesson topics" on public.mc_lesson_topics
for update to authenticated using (public.mc_can_manage_lesson_videos()) with check (public.mc_can_manage_lesson_videos());
create policy "Authorized lesson managers delete lesson topics" on public.mc_lesson_topics
for delete to authenticated using (public.mc_can_manage_lesson_videos());

drop policy if exists "Director manages topic levels" on public.mc_lesson_topic_levels;
create policy "Authorized lesson managers manage topic levels" on public.mc_lesson_topic_levels
for all to authenticated using (public.mc_can_manage_lesson_videos()) with check (public.mc_can_manage_lesson_videos());

drop policy if exists "Director manages video topic links" on public.mc_lesson_video_topics;
create policy "Authorized lesson managers manage video topic links" on public.mc_lesson_video_topics
for all to authenticated using (public.mc_can_manage_lesson_videos()) with check (public.mc_can_manage_lesson_videos());

drop policy if exists "Director manages video audiences" on public.mc_lesson_video_audiences;
create policy "Authorized lesson managers manage video audiences" on public.mc_lesson_video_audiences
for all to authenticated using (public.mc_can_manage_lesson_videos()) with check (public.mc_can_manage_lesson_videos());

drop policy if exists "Director inserts lesson videos" on public.mc_lesson_videos;
drop policy if exists "Director updates lesson videos" on public.mc_lesson_videos;
drop policy if exists "Director deletes lesson videos" on public.mc_lesson_videos;
create policy "Authorized lesson managers insert lesson videos" on public.mc_lesson_videos
for insert to authenticated with check (public.mc_can_manage_lesson_videos());
create policy "Authorized lesson managers update lesson videos" on public.mc_lesson_videos
for update to authenticated using (public.mc_can_manage_lesson_videos()) with check (public.mc_can_manage_lesson_videos());
create policy "Authorized lesson managers delete lesson videos" on public.mc_lesson_videos
for delete to authenticated using (public.mc_can_manage_lesson_videos());

drop policy if exists "Director manages counseling video topics" on public.mc_counseling_video_topics;
create policy "Authorized lesson managers manage counseling video topics"
on public.mc_counseling_video_topics for all to authenticated
using (public.mc_can_manage_lesson_videos())
with check (public.mc_can_manage_lesson_videos());


-- Delegated lesson managers must be able to read drafts and unpublished curriculum too.
drop policy if exists "Authorized lesson managers read all lesson topics" on public.mc_lesson_topics;
create policy "Authorized lesson managers read all lesson topics" on public.mc_lesson_topics
for select to authenticated using (public.mc_can_manage_lesson_videos());
drop policy if exists "Authorized lesson managers read all topic levels" on public.mc_lesson_topic_levels;
create policy "Authorized lesson managers read all topic levels" on public.mc_lesson_topic_levels
for select to authenticated using (public.mc_can_manage_lesson_videos());
drop policy if exists "Authorized lesson managers read all lesson videos" on public.mc_lesson_videos;
create policy "Authorized lesson managers read all lesson videos" on public.mc_lesson_videos
for select to authenticated using (public.mc_can_manage_lesson_videos());


-- Counseling topic labels are non-sensitive; video visibility remains enforced on the video row.
drop policy if exists "published counseling video topics are readable" on public.mc_counseling_video_topics;
create policy "counseling video topic labels are readable"
on public.mc_counseling_video_topics for select to authenticated
using (true);

-- Counseling videos do not need an academic curriculum topic to be visible to students.
drop policy if exists "Published counseling videos are readable by students" on public.mc_lesson_videos;
create policy "Published counseling videos are readable by students"
on public.mc_lesson_videos for select to authenticated
using (
  is_published
  and exists (
    select 1 from public.mc_counseling_video_topics c
    where c.video_id = mc_lesson_videos.id
  )
  and exists (
    select 1
    from public.mc_clinic_identity_links l
    join public.mc_clinic_accounts a on a.clinic_id = l.clinic_id
    join public.mc_lesson_video_audiences aud on aud.video_id = mc_lesson_videos.id
    where l.user_id = (select auth.uid())
      and a.account_role = 'student'
      and aud.association_id = any (array['student'::text, 'student-teacher'::text])
  )
);
