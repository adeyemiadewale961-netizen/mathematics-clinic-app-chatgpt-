-- Central Mathematics Clinic pricing and secure 60-minute teacher tutorial sessions.
-- Prices are independently configured per currency; no FX conversion is applied.
create table if not exists public.mc_currency_catalog (
  currency_code text primary key check (currency_code ~ '^[A-Z]{3}$'),
  currency_name text not null,
  minor_unit smallint not null check (minor_unit between 0 and 3),
  enabled boolean not null default false,
  provider_supported boolean not null default false,
  provider_notes text,
  updated_at timestamptz not null default now()
);

insert into public.mc_currency_catalog(currency_code,currency_name,minor_unit,enabled,provider_supported,provider_notes) values
('NGN','Nigerian Naira',2,true,true,'Paystack NGN checkout is the currently configured launch currency.'),
('USD','United States Dollar',2,false,false,'Enable only after the selected payment provider confirms support for this account.'),
('GBP','Pound Sterling',2,false,false,'Provider support must be verified before checkout.'),
('EUR','Euro',2,false,false,'Provider support must be verified before checkout.'),
('GHS','Ghanaian Cedi',2,false,false,'Provider support must be verified before checkout.'),
('KES','Kenyan Shilling',2,false,false,'Provider support must be verified before checkout.'),
('ZAR','South African Rand',2,false,false,'Provider support must be verified before checkout.'),
('CAD','Canadian Dollar',2,false,false,'Provider support must be verified before checkout.'),
('AUD','Australian Dollar',2,false,false,'Provider support must be verified before checkout.'),
('INR','Indian Rupee',2,false,false,'Provider support must be verified before checkout.'),
('JPY','Japanese Yen',0,false,false,'Provider support must be verified before checkout.'),
('CNY','Chinese Yuan',2,false,false,'Provider support must be verified before checkout.'),
('CHF','Swiss Franc',2,false,false,'Provider support must be verified before checkout.'),
('AED','UAE Dirham',2,false,false,'Provider support must be verified before checkout.'),
('SAR','Saudi Riyal',2,false,false,'Provider support must be verified before checkout.'),
('XOF','West African CFA Franc',0,false,false,'Provider support must be verified before checkout.'),
('XAF','Central African CFA Franc',0,false,false,'Provider support must be verified before checkout.'),
('UGX','Ugandan Shilling',0,false,false,'Provider support must be verified before checkout.'),
('TZS','Tanzanian Shilling',2,false,false,'Provider support must be verified before checkout.'),
('RWF','Rwandan Franc',0,false,false,'Provider support must be verified before checkout.'),
('EGP','Egyptian Pound',2,false,false,'Provider support must be verified before checkout.'),
('MAD','Moroccan Dirham',2,false,false,'Provider support must be verified before checkout.'),
('BRL','Brazilian Real',2,false,false,'Provider support must be verified before checkout.'),
('MXN','Mexican Peso',2,false,false,'Provider support must be verified before checkout.'),
('SGD','Singapore Dollar',2,false,false,'Provider support must be verified before checkout.'),
('HKD','Hong Kong Dollar',2,false,false,'Provider support must be verified before checkout.'),
('NZD','New Zealand Dollar',2,false,false,'Provider support must be verified before checkout.'),
('SEK','Swedish Krona',2,false,false,'Provider support must be verified before checkout.'),
('NOK','Norwegian Krone',2,false,false,'Provider support must be verified before checkout.'),
('DKK','Danish Krone',2,false,false,'Provider support must be verified before checkout.'),
('PLN','Polish Zloty',2,false,false,'Provider support must be verified before checkout.'),
('TRY','Turkish Lira',2,false,false,'Provider support must be verified before checkout.'),
('PKR','Pakistani Rupee',2,false,false,'Provider support must be verified before checkout.'),
('BDT','Bangladeshi Taka',2,false,false,'Provider support must be verified before checkout.'),
('PHP','Philippine Peso',2,false,false,'Provider support must be verified before checkout.'),
('THB','Thai Baht',2,false,false,'Provider support must be verified before checkout.'),
('IDR','Indonesian Rupiah',2,false,false,'Provider support must be verified before checkout.'),
('MYR','Malaysian Ringgit',2,false,false,'Provider support must be verified before checkout.'),
('KRW','South Korean Won',0,false,false,'Provider support must be verified before checkout.'),
('RUB','Russian Ruble',2,false,false,'Provider support must be verified before checkout.')
on conflict(currency_code) do nothing;

create table if not exists public.mc_pricing_services (
  service_key text primary key check (service_key ~ '^[a-z0-9_]{2,80}$'),
  display_name text not null,
  description text not null default '',
  billing_unit text not null default 'one_time',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.mc_pricing_services(service_key,display_name,description,billing_unit) values
('teacher_tutorial_60m','Teacher tutorial platform fee — 60 minutes','Teacher pays for exactly 60 minutes of live-class access.','per_60_minutes'),
('private_lesson_hour','Private lesson — 60 minutes','Parent-paid private online lesson.','per_60_minutes'),
('private_lesson_half_hour','Private lesson — 30 minutes','Parent-paid private online lesson.','per_30_minutes'),
('teacher_tutorial_join','Teacher tutorial student access','Director-configurable parent-paid/student access price; student never pays directly.','per_student'),
('subscription','Mathematics Clinic subscription','Subscription price catalogue entry.','per_period'),
('assignment_service','Paid assignment service','Assignment-related price catalogue entry.','per_order'),
('coin_bundle','Coins and wallet bundles','Coin bundle price catalogue entry.','per_bundle')
on conflict(service_key) do nothing;

create table if not exists public.mc_service_prices (
  id uuid primary key default gen_random_uuid(),
  service_key text not null references public.mc_pricing_services(service_key) on delete restrict,
  currency_code text not null references public.mc_currency_catalog(currency_code) on delete restrict,
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  amount_minor bigint not null check (amount_minor >= 0),
  active boolean not null default true,
  effective_from timestamptz not null default now(),
  effective_until timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint mc_service_prices_valid_window check (effective_until is null or effective_until > effective_from)
);
create unique index if not exists mc_service_prices_active_scope_uq
  on public.mc_service_prices(service_key,currency_code,coalesce(country_code,'*'))
  where active and effective_until is null;
create index if not exists mc_service_prices_lookup_idx
  on public.mc_service_prices(service_key,currency_code,country_code,active,effective_from desc);

create table if not exists public.mc_pricing_editor_grants (
  user_id uuid primary key references auth.users(id) on delete cascade,
  can_edit_global boolean not null default false,
  country_codes text[] not null default '{}',
  enabled boolean not null default true,
  granted_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mc_pricing_editor_country_codes check (array_position(country_codes,null) is null)
);

create table if not exists public.mc_pricing_audit_log (
  id bigint generated always as identity primary key,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null,
  service_key text,
  currency_code text,
  country_code text,
  old_amount_minor bigint,
  new_amount_minor bigint,
  target_user_id uuid,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists mc_pricing_audit_recent_idx on public.mc_pricing_audit_log(created_at desc);

-- Teacher level extension requests are reviewed by Customer Care/Director; approval changes
-- the single approved level only after a privileged backend decision.
create table if not exists public.mc_teacher_level_requests (
  id uuid primary key default gen_random_uuid(),
  teacher_user_id uuid not null references auth.users(id) on delete restrict,
  current_level smallint not null check (current_level between 1 and 3),
  requested_level smallint not null check (requested_level between 1 and 3),
  reason text not null check (length(trim(reason)) between 10 and 2000),
  status text not null default 'pending' check (status in ('pending','approved','declined','withdrawn')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mc_teacher_level_request_different check (current_level <> requested_level)
);
create index if not exists mc_teacher_level_requests_teacher_idx on public.mc_teacher_level_requests(teacher_user_id,created_at desc);

-- New tutorial session model. It is deliberately separate from the legacy, not-yet-deployed
-- tutorial migration so that the live product is not forced into the old NGN-only schedule model.
create table if not exists public.mc_teacher_tutorial_sessions (
  id uuid primary key default gen_random_uuid(),
  teacher_user_id uuid not null references auth.users(id) on delete restrict,
  teacher_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  title text not null check (length(trim(title)) between 3 and 120),
  topic text not null check (length(trim(topic)) between 2 and 180),
  academic_level smallint not null check (academic_level between 1 and 3),
  starts_at timestamptz not null,
  duration_seconds integer not null default 3600 check (duration_seconds = 3600),
  ends_at timestamptz not null,
  price_id uuid references public.mc_service_prices(id) on delete restrict,
  amount_minor bigint not null check (amount_minor >= 0),
  currency_code text not null references public.mc_currency_catalog(currency_code),
  payment_provider text not null default 'paystack',
  payment_reference text unique,
  payment_status text not null default 'pending' check (payment_status in ('pending','paid','failed','refunded')),
  session_status text not null default 'awaiting_payment' check (session_status in ('awaiting_payment','scheduled','live','completed','cancelled','expired')),
  livekit_room_name text unique,
  live_started_at timestamptz,
  live_ended_at timestamptz,
  teacher_display_name text not null,
  attribution_label text not null,
  ownership_agreed_at timestamptz not null,
  disclaimer_text text not null default 'This is a third-party lesson/tutorial. The official Mathematics Clinic lessons are the lessons produced by Mathematics Clinic and available inside the Mathematics Clinic app.',
  recording_drive_file_id text,
  recording_youtube_video_id text,
  recording_status text not null default 'not_started' check (recording_status in ('not_started','recording','processing','stored','published','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mc_tutorial_session_start_future check (starts_at > created_at - interval '1 minute')
);
create or replace function public.mc_set_tutorial_session_end()
returns trigger language plpgsql set search_path = public as $
begin
  if new.duration_seconds <> 3600 then
    raise exception 'Teacher tutorial sessions must be exactly 60 minutes';
  end if;
  new.ends_at := new.starts_at + interval '60 minutes';
  return new;
end;
$;
drop trigger if exists mc_tutorial_session_end_trigger on public.mc_teacher_tutorial_sessions;
create trigger mc_tutorial_session_end_trigger
before insert or update of starts_at,duration_seconds on public.mc_teacher_tutorial_sessions
for each row execute function public.mc_set_tutorial_session_end();

create index if not exists mc_teacher_tutorial_sessions_teacher_idx on public.mc_teacher_tutorial_sessions(teacher_user_id,starts_at desc);
create index if not exists mc_teacher_tutorial_sessions_schedule_idx on public.mc_teacher_tutorial_sessions(session_status,starts_at);

create table if not exists public.mc_teacher_tutorial_session_invites (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.mc_teacher_tutorial_sessions(id) on delete cascade,
  student_user_id uuid not null references auth.users(id) on delete restrict,
  student_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  invite_status text not null default 'invited' check (invite_status in ('invited','accepted','declined','attended','missed')),
  disclaimer_accepted_at timestamptz,
  disclaimer_version text,
  created_at timestamptz not null default now(),
  unique(session_id,student_user_id)
);
create index if not exists mc_tutorial_session_invites_student_idx on public.mc_teacher_tutorial_session_invites(student_user_id,created_at desc);

create table if not exists public.mc_tutorial_join_events (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.mc_teacher_tutorial_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete restrict,
  event_type text not null check (event_type in ('disclaimer_accepted','token_issued','joined','left','mic_toggle')),
  event_details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists mc_tutorial_join_events_session_idx on public.mc_tutorial_join_events(session_id,created_at);

alter table public.mc_currency_catalog enable row level security;
alter table public.mc_pricing_services enable row level security;
alter table public.mc_service_prices enable row level security;
alter table public.mc_pricing_editor_grants enable row level security;
alter table public.mc_pricing_audit_log enable row level security;
alter table public.mc_teacher_level_requests enable row level security;
alter table public.mc_teacher_tutorial_sessions enable row level security;
alter table public.mc_teacher_tutorial_session_invites enable row level security;
alter table public.mc_tutorial_join_events enable row level security;

revoke all on public.mc_currency_catalog,public.mc_pricing_services,public.mc_service_prices,
 public.mc_pricing_editor_grants,public.mc_pricing_audit_log,public.mc_teacher_level_requests,
 public.mc_teacher_tutorial_sessions,public.mc_teacher_tutorial_session_invites,public.mc_tutorial_join_events
 from public,anon,authenticated;
grant select,insert,update,delete on public.mc_currency_catalog,public.mc_pricing_services,public.mc_service_prices,
 public.mc_pricing_editor_grants,public.mc_teacher_level_requests,public.mc_teacher_tutorial_sessions,
 public.mc_teacher_tutorial_session_invites,public.mc_tutorial_join_events to service_role;
grant select,insert on public.mc_pricing_audit_log to service_role;
grant usage,select on all sequences in schema public to service_role;

comment on table public.mc_service_prices is 'Independent amount per service, currency and optional country. No automatic exchange-rate conversion is used.';
comment on table public.mc_pricing_editor_grants is 'Explicit Director delegation for global or selected-country price editing.';
comment on table public.mc_teacher_tutorial_sessions is 'One-hour third-party teacher tutorial sessions. Access is issued only after verified payment and within the scheduled 60-minute window.';
