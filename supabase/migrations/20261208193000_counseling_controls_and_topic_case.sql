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
