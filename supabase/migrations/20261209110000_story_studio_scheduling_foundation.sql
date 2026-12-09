-- Story Studio foundation: private character references, editable scripts,
-- episode assets, and per-episode YouTube publishing schedules.
-- Actual media bytes remain in private storage; these tables keep references only.

insert into public.mc_admin_permission_catalog
  (permission_key,department_key,display_name,description,sensitive)
values
  ('advert_media.manage_story_studio','advert_media','Manage Story Studio','Create and manage story series, characters, scripts, and episode drafts.',true),
  ('advert_media.publish_story_episodes','advert_media','Publish story episodes','Approve and schedule story episodes for YouTube publishing.',true)
on conflict (permission_key) do update
set department_key=excluded.department_key,
    display_name=excluded.display_name,
    description=excluded.description,
    sensitive=excluded.sensitive;

create table if not exists public.mc_story_series (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 180),
  description text not null default '',
  destination_key text not null default 'other',
  status text not null default 'draft'
    check (status in ('draft','active','completed','archived')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mc_story_characters (
  id uuid primary key default gen_random_uuid(),
  series_id uuid references public.mc_story_series(id) on delete cascade,
  character_name text not null check (length(btrim(character_name)) between 1 and 120),
  character_description text not null default '',
  reference_photo_path text,
  face_reference_video_path text,
  voice_sample_path text,
  consent_confirmed boolean not null default false,
  consent_confirmed_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint mc_story_character_consent_for_biometrics check (
    (reference_photo_path is null and face_reference_video_path is null and voice_sample_path is null)
    or (consent_confirmed and consent_confirmed_at is not null)
  )
);

create table if not exists public.mc_story_episodes (
  id uuid primary key default gen_random_uuid(),
  series_id uuid not null references public.mc_story_series(id) on delete cascade,
  episode_number integer not null check (episode_number between 1 and 10000),
  title text not null check (length(btrim(title)) between 1 and 180),
  script_markdown text not null default '',
  script_data jsonb not null default '{}'::jsonb check (jsonb_typeof(script_data)='object'),
  production_notes text not null default '',
  video_storage_path text,
  youtube_video_id text,
  youtube_playlist_id text,
  status text not null default 'draft'
    check (status in ('draft','ready_for_review','approved','scheduled','publishing','published','failed','cancelled')),
  scheduled_publish_at timestamptz,
  publish_timezone text not null default 'Africa/Lagos',
  published_at timestamptz,
  publish_error text,
  created_by uuid not null references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(series_id,episode_number),
  constraint mc_story_episode_schedule_consistency check (
    (status <> 'scheduled' or scheduled_publish_at is not null)
  )
);

create table if not exists public.mc_story_publish_attempts (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references public.mc_story_episodes(id) on delete cascade,
  attempted_at timestamptz not null default now(),
  outcome text not null check (outcome in ('started','succeeded','failed')),
  provider_video_id text,
  error_message text,
  initiated_by uuid references auth.users(id)
);

create index if not exists mc_story_episodes_due_publish_idx
  on public.mc_story_episodes(scheduled_publish_at)
  where status='scheduled';

create index if not exists mc_story_episodes_series_order_idx
  on public.mc_story_episodes(series_id,episode_number);

create index if not exists mc_story_characters_series_idx
  on public.mc_story_characters(series_id,created_at);

alter table public.mc_story_series enable row level security;
alter table public.mc_story_characters enable row level security;
alter table public.mc_story_episodes enable row level security;
alter table public.mc_story_publish_attempts enable row level security;

revoke all on public.mc_story_series,public.mc_story_characters,
  public.mc_story_episodes,public.mc_story_publish_attempts from anon,authenticated;

grant select,insert,update,delete on public.mc_story_series,
  public.mc_story_characters,public.mc_story_episodes to authenticated;
grant select on public.mc_story_publish_attempts to authenticated;

create policy mc_story_series_authorized_staff
on public.mc_story_series for all to authenticated
using (
  exists(select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role='director' and r.branch_id is null)
  or public.mc_has_department_permission((select auth.uid()),'advert_media.manage_story_studio')
)
with check (
  exists(select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role='director' and r.branch_id is null)
  or public.mc_has_department_permission((select auth.uid()),'advert_media.manage_story_studio')
);

create policy mc_story_characters_authorized_staff
on public.mc_story_characters for all to authenticated
using (
  exists(select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role='director' and r.branch_id is null)
  or public.mc_has_department_permission((select auth.uid()),'advert_media.manage_story_studio')
)
with check (
  exists(select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role='director' and r.branch_id is null)
  or public.mc_has_department_permission((select auth.uid()),'advert_media.manage_story_studio')
);

create policy mc_story_episodes_authorized_staff
on public.mc_story_episodes for all to authenticated
using (
  exists(select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role='director' and r.branch_id is null)
  or public.mc_has_department_permission((select auth.uid()),'advert_media.manage_story_studio')
  or public.mc_has_department_permission((select auth.uid()),'advert_media.publish_story_episodes')
)
with check (
  exists(select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role='director' and r.branch_id is null)
  or public.mc_has_department_permission((select auth.uid()),'advert_media.manage_story_studio')
  or public.mc_has_department_permission((select auth.uid()),'advert_media.publish_story_episodes')
);

create policy mc_story_publish_attempts_authorized_staff
on public.mc_story_publish_attempts for select to authenticated
using (
  exists(select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role='director' and r.branch_id is null)
  or public.mc_has_department_permission((select auth.uid()),'advert_media.manage_story_studio')
  or public.mc_has_department_permission((select auth.uid()),'advert_media.publish_story_episodes')
);

comment on table public.mc_story_characters is
  'Private character reference metadata. Face and voice media paths must point to private storage; explicit consent is required before saving biometric references.';
comment on table public.mc_story_episodes is
  'Story scripts and episode production state. Scheduled rows are a queue foundation; a trusted publisher worker must perform YouTube uploads.';
