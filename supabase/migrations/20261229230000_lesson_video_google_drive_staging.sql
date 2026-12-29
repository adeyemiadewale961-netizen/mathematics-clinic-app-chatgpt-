-- Stage lesson videos in Google Drive; Supabase stores metadata and resumable state only.
alter table public.mc_lesson_video_upload_jobs
  alter column source_path drop not null,
  add column if not exists drive_file_id text,
  add column if not exists drive_uploaded_bytes bigint not null default 0,
  add column if not exists drive_file_name text,
  add column if not exists original_file_name text,
  add column if not exists drive_deleted_at timestamptz,
  add column if not exists storage_backend text not null default 'supabase'
    check (storage_backend in ('supabase','google_drive'));

alter table public.mc_lesson_video_upload_jobs
  drop constraint if exists mc_lesson_video_upload_jobs_source_check;
alter table public.mc_lesson_video_upload_jobs
  add constraint mc_lesson_video_upload_jobs_source_check
  check (
    (storage_backend='google_drive' and source_path is null
      and (status='staging' or drive_file_id is not null))
    or (storage_backend='supabase' and source_path is not null)
  );

create index if not exists mc_lesson_video_upload_jobs_drive_file_idx
  on public.mc_lesson_video_upload_jobs(drive_file_id)
  where drive_file_id is not null;

-- Keep resumable Drive session URLs server-only; they are bearer capabilities.
create table if not exists public.mc_lesson_video_drive_sessions (
  job_id uuid primary key references public.mc_lesson_video_upload_jobs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  upload_url text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.mc_lesson_video_drive_sessions enable row level security;
revoke all on public.mc_lesson_video_drive_sessions from anon, authenticated;
grant all on public.mc_lesson_video_drive_sessions to service_role;

-- Prevent two active recordings from racing to replace the same lesson video.
create unique index if not exists mc_lesson_video_one_active_job_per_unit
  on public.mc_lesson_video_upload_jobs(lesson_unit_id)
  where status in ('staging','queued','uploading');
