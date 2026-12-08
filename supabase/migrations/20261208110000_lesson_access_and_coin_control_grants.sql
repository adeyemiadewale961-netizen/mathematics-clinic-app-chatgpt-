grant select on public.mc_coin_charge_controls to authenticated;

-- Published lessons are filtered by the member's role, explicit association sharing,
-- and cumulative academic-level access. Parents may view shared lessons for their linked learners.
drop policy if exists "Published lesson videos are readable" on public.mc_lesson_videos;
create policy "Published lesson videos are readable" on public.mc_lesson_videos
for select to authenticated
using (
  public.mc_is_global_director()
  or (
    is_published
    and exists (
      select 1
      from public.mc_clinic_identity_links l
      join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
      join public.mc_lesson_video_audiences aud on aud.video_id=mc_lesson_videos.id
      where l.user_id=(select auth.uid())
        and (
          (a.account_role='student' and aud.association_id in ('student','student-teacher'))
          or (a.account_role='teacher' and aud.association_id in ('teacher','student-teacher','pta'))
          or (a.account_role='parent' and aud.association_id in ('parent','pta'))
          or (a.account_role in ('lead','director','lead_admin') and aud.association_id in ('student','student-teacher','teacher','parent','pta'))
        )
    )
    and (
      exists (
        select 1 from public.mc_clinic_identity_links l
        join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
        where l.user_id=(select auth.uid()) and a.account_role='parent'
      )
      or exists (
        select 1
        from public.mc_lesson_video_topics vt
        join public.mc_lesson_topic_levels tl on tl.topic_id=vt.topic_id
        join public.user_profiles p on p.user_id=(select auth.uid())
        where vt.video_id=mc_lesson_videos.id and tl.academic_level<=coalesce(p.academic_level,0)
      )
    )
  )
);
