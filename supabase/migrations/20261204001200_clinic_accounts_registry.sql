-- Mathematics Clinic: private central account register foundation.
-- SOURCE ONLY. Do not apply to staging or production without separate owner approval.
-- This table deliberately excludes coins, points, wallet history, and staff grants.

create table if not exists public.mc_clinic_accounts (
  clinic_id text primary key
    check (
      length(clinic_id) between 5 and 11
      and clinic_id ~ '^(MCS|MCT|MCP|MCA)[0-9]{2,8}$'
    ),
  account_role text not null check (account_role in ('student', 'teacher', 'parent', 'lead')),
  full_name text not null check (length(btrim(full_name)) between 1 and 160),
  email text,
  phone text,
  gender text check (gender is null or gender in ('Male', 'Female')),
  salutation text check (salutation is null or salutation in ('Mr', 'Miss', 'Mrs')),
  age smallint check (age is null or age between 5 and 99),
  academic_level smallint check (academic_level is null or academic_level in (1, 2, 3)),
  state text,
  country text,
  profile_photo_url text,
  account_status text not null default 'pending_review'
    check (account_status in ('pending_review', 'active', 'suspended', 'archived')),
  pin_hash text,
  pin_hash_scheme text check (pin_hash_scheme is null or pin_hash_scheme in ('argon2id', 'bcrypt')),
  pin_hash_updated_at timestamptz,
  pin_failed_attempts integer not null default 0 check (pin_failed_attempts >= 0),
  pin_locked_until timestamptz,
  imported_at timestamptz,
  imported_by uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mc_clinic_accounts_pin_hash_pair check (
    (pin_hash is null and pin_hash_scheme is null)
    or (pin_hash is not null and pin_hash_scheme is not null)
  )
);

alter table public.mc_clinic_accounts enable row level security;

-- No policies are intentionally created. The account register is server-only.
revoke all on public.mc_clinic_accounts from public, anon, authenticated;
grant all on public.mc_clinic_accounts to service_role;

comment on table public.mc_clinic_accounts is
  'Private central Mathematics Clinic account register. Access only through trusted server functions. No balances or points are stored here.';
comment on column public.mc_clinic_accounts.pin_hash is
  'Trusted server-generated Argon2id or bcrypt hash only. Never import the legacy SHA-256 PIN digest.';
comment on column public.mc_clinic_accounts.account_status is
  'pending_review until a Director-approved legacy account reconciliation has completed.';
comment on column public.mc_clinic_accounts.profile_photo_url is
  'Reference to approved media storage; do not store base64 image payloads in this account table.';

create index if not exists mc_clinic_accounts_status_idx
  on public.mc_clinic_accounts (account_status);

-- Email and phone are intentionally not unique: legacy records may be shared or duplicated.
-- Clinic ID to Supabase Auth identity mapping remains in the separate
-- mc_clinic_identity_links table and is created only by the global Director.

-- No account import, PIN enrollment, Auth linking, or balance migration is performed here.
