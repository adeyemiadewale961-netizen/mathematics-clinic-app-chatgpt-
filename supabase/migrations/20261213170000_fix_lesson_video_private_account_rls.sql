create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.mc_can_read_lesson_video(p_video_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    auth.uid() is not null
    and (
      public.mc_is_global_director()
      or exists (
        select 1
        from public.mc_clinic_identity_links l
        join public.mc_clinic_accounts a on a.clinic_id = l.clinic_id
        join public.mc_lesson_video_audiences aud on aud.video_id = p_video_id
        where l.user_id = (select auth.uid())
          and (
            (a.account_role = 'student' and aud.association_id in ('student','student-teacher'))
            or (a.account_role = 'teacher' and aud.association_id in ('teacher','student-teacher','pta'))
            or (a.account_role = 'parent' and aud.association_id in ('parent','pta'))
            or (a.account_role in ('lead','director','lead_admin') and aud.association_id in ('student','student-teacher','teacher','parent','pta'))
          )
          and (
            a.account_role = 'parent'
            or exists (
              select 1
              from public.mc_lesson_video_topics vt
              join public.mc_lesson_topic_levels tl on tl.topic_id = vt.topic_id
              left join public.user_profiles p on p.user_id = l.user_id
              where vt.video_id = p_video_id
                and tl.academic_level <= coalesce(a.academic_level, p.academic_level, 0)
            )
          )
      )
    );
$function$;

create or replace function private.mc_can_read_counseling_video(p_video_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.mc_clinic_identity_links l
      join public.mc_clinic_accounts a on a.clinic_id = l.clinic_id
      join public.mc_lesson_video_audiences aud on aud.video_id = p_video_id
      join public.mc_counseling_video_topics c on c.video_id = p_video_id
      where l.user_id = (select auth.uid())
        and a.account_role = 'student'
        and aud.association_id in ('student','student-teacher')
    );
$function$;

revoke all on function private.mc_can_read_lesson_video(uuid) from public, anon;
revoke all on function private.mc_can_read_counseling_video(uuid) from public, anon;
grant execute on function private.mc_can_read_lesson_video(uuid) to authenticated;
grant execute on function private.mc_can_read_counseling_video(uuid) to authenticated;

drop policy if exists "Published lesson videos are readable" on public.mc_lesson_videos;
create policy "Published lesson videos are readable"
on public.mc_lesson_videos
for select to authenticated
using (
  public.mc_can_manage_lesson_videos()
  or (is_published and private.mc_can_read_lesson_video(id))
);

drop policy if exists "Published counseling videos are readable by students" on public.mc_lesson_videos;
create policy "Published counseling videos are readable by students"
on public.mc_lesson_videos
for select to authenticated
using (
  is_published and private.mc_can_read_counseling_video(id)
);