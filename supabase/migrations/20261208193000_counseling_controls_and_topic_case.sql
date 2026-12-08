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
