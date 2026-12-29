-- Durable queue for lesson-video drafts and scheduled YouTube uploads.
create table if not exists public.mc_lesson_video_upload_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_unit_id uuid not null references public.mc_lesson_units(id) on delete cascade,
  source_path text not null,
  thumbnail_path text,
  title text not null check (char_length(title) between 3 and 100),
  caption text not null default '',
  tags text[] not null default array['Mathematics Clinic']::text[],
  audience_roles text[] not null default array['student','parent','teacher']::text[],
  academic_levels smallint[] not null default array[1,2,3]::smallint[],
  content_kind text not null default 'lesson' check (content_kind in ('lesson','classwork')),
  scheduled_at timestamptz not null,
  status text not null default 'queued' check (status in ('queued','uploading','completed','failed','cancelled')),
  progress_percent numeric not null default 0 check (progress_percent between 0 and 100),
  total_bytes bigint not null check (total_bytes > 0),
  uploaded_bytes bigint not null default 0 check (uploaded_bytes >= 0),
  youtube_upload_url text,
  youtube_video_id text,
  retry_count integer not null default 0,
  last_error text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mc_lesson_video_upload_jobs_due_idx
  on public.mc_lesson_video_upload_jobs(status, scheduled_at)
  where status in ('queued','uploading');
create index if not exists mc_lesson_video_upload_jobs_owner_idx
  on public.mc_lesson_video_upload_jobs(user_id, created_at desc);

alter table public.mc_lesson_video_upload_jobs enable row level security;
grant select, insert, update, delete on public.mc_lesson_video_upload_jobs to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='mc_lesson_video_upload_jobs' and policyname='mc_lesson_video_jobs_insert_staff') then
    create policy mc_lesson_video_jobs_insert_staff on public.mc_lesson_video_upload_jobs
      for insert to authenticated
      with check (user_id = (select auth.uid()) and exists (
        select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role in ('director','lead','admin')
      ));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='mc_lesson_video_upload_jobs' and policyname='mc_lesson_video_jobs_read_owner_or_staff') then
    create policy mc_lesson_video_jobs_read_owner_or_staff on public.mc_lesson_video_upload_jobs
      for select to authenticated
      using (user_id = (select auth.uid()) or exists (
        select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role in ('director','lead','admin')
      ));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='mc_lesson_video_upload_jobs' and policyname='mc_lesson_video_jobs_update_staff') then
    create policy mc_lesson_video_jobs_update_staff on public.mc_lesson_video_upload_jobs
      for update to authenticated
      using (user_id = (select auth.uid()) and exists (
        select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role in ('director','lead','admin')
      ))
      with check (user_id = (select auth.uid()) and exists (
        select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role in ('director','lead','admin')
      ));
  end if;
end $$;
