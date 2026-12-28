create table if not exists public.mc_teacher_tutorial_recording_uploads (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.mc_teacher_tutorial_sessions(id) on delete cascade,
  teacher_user_id uuid not null references auth.users(id) on delete restrict,
  upload_url text not null,
  file_name text not null,
  mime_type text not null check (mime_type in ('video/webm','video/mp4')),
  uploaded_bytes bigint not null default 0 check (uploaded_bytes >= 0),
  file_size_bytes bigint check (file_size_bytes is null or file_size_bytes >= 0),
  drive_file_id text,
  status text not null default 'uploading' check (status in ('uploading','stored','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists mc_teacher_tutorial_recording_uploads_teacher_idx
  on public.mc_teacher_tutorial_recording_uploads(teacher_user_id,created_at desc);
alter table public.mc_teacher_tutorial_recording_uploads enable row level security;
revoke all on public.mc_teacher_tutorial_recording_uploads from public,anon,authenticated;
