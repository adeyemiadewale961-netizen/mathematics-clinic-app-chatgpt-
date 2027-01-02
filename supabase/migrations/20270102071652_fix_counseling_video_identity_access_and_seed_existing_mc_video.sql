-- Use current Mathematics Clinic phone/PIN identity records for counselling-video access.
-- Seed the existing published Mathematics Clinic YouTube lesson as the temporary call-waiting test video.

create or replace function private.mc_can_read_counseling_video(p_video_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.mc_clinic_auth_identities i
      join public.mc_clinic_accounts a on a.clinic_id = i.clinic_id
      join public.mc_lesson_video_audiences aud on aud.video_id = p_video_id
      join public.mc_counseling_video_topics c on c.video_id = p_video_id
      where i.user_id = (select auth.uid())
        and a.account_status = 'active'
        and a.account_role in ('student', 'teacher', 'parent')
        and aud.association_id = a.account_role
        and c.audience_role in (a.account_role, 'all')
    );
$function$;

insert into public.mc_counseling_video_topics (video_id, topic_key, audience_role)
select v.id, 'academics', audience.role
from public.mc_lesson_videos v
cross join (values ('student'::text), ('teacher'::text), ('parent'::text)) as audience(role)
where v.id = 'bec9efb1-dabf-44f2-80ff-83df74d3fa96'::uuid
  and v.is_published = true
on conflict (video_id, topic_key, audience_role) do nothing;
