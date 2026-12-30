-- Shared safety audit trail for every Mathematics Clinic video source.
create table if not exists public.mc_video_safety_reports (
  id uuid primary key default gen_random_uuid(),
  source_kind text not null check (source_kind in ('live_tutorial','live_lesson','live_counseling','recorded_tutorial','lesson_upload','counseling_upload','phone_studio','advert_video','other_app_video')),
  source_id text not null,
  owner_user_id uuid references auth.users(id) on delete set null,
  reported_by_user_id uuid not null references auth.users(id) on delete restrict,
  title text not null default '',
  topic text not null default '',
  elapsed_ms bigint not null default 0 check (elapsed_ms >= 0),
  occurred_at timestamptz not null default now(),
  category text not null check (category in ('nudity_or_sexual_content','sexual_language','abusive_or_harassing_language','other_safety_concern')),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  summary text not null check (length(summary) between 1 and 1200),
  transcript_excerpt text not null default '' check (length(transcript_excerpt) <= 500),
  model_name text not null,
  review_status text not null default 'pending' check (review_status in ('pending','reviewed','false_positive','action_required','closed')),
  review_note text not null default '',
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mc_video_safety_reports_source_idx on public.mc_video_safety_reports(source_kind,source_id,elapsed_ms);
create index if not exists mc_video_safety_reports_status_idx on public.mc_video_safety_reports(review_status,created_at desc);
alter table public.mc_video_safety_reports enable row level security;
revoke all on public.mc_video_safety_reports from public,anon,authenticated;
grant select,insert,update on public.mc_video_safety_reports to service_role;
comment on table public.mc_video_safety_reports is 'Private, timestamped moderation findings for app-controlled video sources. Raw frames/audio are not retained.';
