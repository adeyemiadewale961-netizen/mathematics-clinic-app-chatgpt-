-- Counseling live backups intentionally have no academic lesson unit.
alter table public.mc_lesson_live_backups
  alter column lesson_unit_id drop not null;

-- Align queue access with the shared Drive media endpoint. Only global staff
-- may create, inspect or update the shared lesson/Counseling upload queue.
drop policy if exists mc_lesson_video_jobs_insert_staff on public.mc_lesson_video_upload_jobs;
drop policy if exists mc_lesson_video_jobs_read_owner_or_staff on public.mc_lesson_video_upload_jobs;
drop policy if exists mc_lesson_video_jobs_update_staff on public.mc_lesson_video_upload_jobs;

create policy mc_lesson_video_jobs_insert_staff
on public.mc_lesson_video_upload_jobs
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.user_roles r
    where r.user_id = (select auth.uid())
      and r.role in ('director','admin','lead','lead_admin','manager')
      and r.branch_id is null
  )
);

create policy mc_lesson_video_jobs_read_owner_or_staff
on public.mc_lesson_video_upload_jobs
for select to authenticated
using (
  user_id = (select auth.uid())
  or exists (
    select 1 from public.user_roles r
    where r.user_id = (select auth.uid())
      and r.role in ('director','admin','lead','lead_admin','manager')
      and r.branch_id is null
  )
);

create policy mc_lesson_video_jobs_update_staff
on public.mc_lesson_video_upload_jobs
for update to authenticated
using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.user_roles r
    where r.user_id = (select auth.uid())
      and r.role in ('director','admin','lead','lead_admin','manager')
      and r.branch_id is null
  )
)
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.user_roles r
    where r.user_id = (select auth.uid())
      and r.role in ('director','admin','lead','lead_admin','manager')
      and r.branch_id is null
  )
);
