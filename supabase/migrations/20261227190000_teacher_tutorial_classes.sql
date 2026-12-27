-- Teacher-owned tutorial classes: flat ₦1,000 platform fee per class for now.
create table if not exists public.mc_teacher_tutorial_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default true,
  pricing_mode text not null default 'flat' check (pricing_mode in ('flat','tiered')),
  base_fee_kobo bigint not null default 100000 check (base_fee_kobo >= 0),
  future_pricing_rules jsonb not null default '{"mode":"flat","flat_fee_kobo":100000,"tiers":[]}'::jsonb,
  youtube_playlist_id text,
  share_external_enabled boolean not null default false,
  share_teacher_association_enabled boolean not null default false,
  share_student_awards_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.mc_teacher_tutorial_settings(singleton,enabled,pricing_mode,base_fee_kobo,future_pricing_rules)
values(true,true,'flat',100000,'{"mode":"flat","flat_fee_kobo":100000,"tiers":[]}'::jsonb)
on conflict(singleton) do nothing;

alter table public.mc_teacher_profiles
  add column if not exists approved_teaching_level smallint
  check (approved_teaching_level is null or approved_teaching_level in (1,2,3));

create table if not exists public.mc_teacher_tutorial_classes (
  id uuid primary key default gen_random_uuid(),
  teacher_user_id uuid not null references auth.users(id) on delete restrict,
  teacher_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  title text not null,
  topic text not null,
  is_random_topic boolean not null default false,
  academic_level smallint not null check (academic_level in (1,2,3)),
  scheduled_at timestamptz not null,
  fee_kobo bigint not null check (fee_kobo >= 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  payment_status text not null default 'awaiting_payment'
    check (payment_status in ('awaiting_payment','paid','failed','refunded')),
  paystack_reference text unique,
  status text not null default 'awaiting_payment'
    check (status in ('awaiting_payment','scheduled','live','completed','cancelled')),
  youtube_video_id text,
  recording_url text,
  recording_storage text check (recording_storage is null or recording_storage in ('youtube','google_drive')),
  recording_status text not null default 'not_started'
    check (recording_status in ('not_started','recording','processing','published','failed')),
  teacher_attribution text not null,
  ownership_agreed_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists mc_teacher_tutorial_classes_teacher_recent_idx
  on public.mc_teacher_tutorial_classes(teacher_user_id,created_at desc);
create index if not exists mc_teacher_tutorial_classes_schedule_idx
  on public.mc_teacher_tutorial_classes(scheduled_at);

create table if not exists public.mc_teacher_tutorial_invites (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.mc_teacher_tutorial_classes(id) on delete cascade,
  teacher_user_id uuid not null references auth.users(id) on delete restrict,
  student_user_id uuid not null references auth.users(id) on delete restrict,
  student_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  invite_status text not null default 'invited'
    check (invite_status in ('invited','accepted','declined','attended','missed')),
  created_at timestamptz not null default now(),
  unique(class_id,student_user_id)
);
create index if not exists mc_teacher_tutorial_invites_student_idx
  on public.mc_teacher_tutorial_invites(student_user_id,created_at desc);
create index if not exists mc_teacher_tutorial_invites_teacher_idx
  on public.mc_teacher_tutorial_invites(teacher_user_id,created_at desc);

alter table public.mc_teacher_tutorial_settings enable row level security;
alter table public.mc_teacher_tutorial_classes enable row level security;
alter table public.mc_teacher_tutorial_invites enable row level security;
revoke all on public.mc_teacher_tutorial_settings from public,anon,authenticated;
revoke all on public.mc_teacher_tutorial_classes from public,anon,authenticated;
revoke all on public.mc_teacher_tutorial_invites from public,anon,authenticated;

comment on table public.mc_teacher_tutorial_classes is
  'Teacher-organised tutorial sessions. The teacher pays the Mathematics Clinic platform fee once per class, regardless of invitee count. All class recordings are governed by the teacher ownership agreement.';
comment on column public.mc_teacher_tutorial_classes.teacher_attribution is
  'Server-generated mandatory teacher name and MCT Clinic ID attribution for all recordings and public sharing.';
comment on column public.mc_teacher_tutorial_settings.future_pricing_rules is
  'Director-configurable future per-group pricing rules. Initial live pricing remains flat at NGN 100000 kobo per class.';
