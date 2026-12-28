create table if not exists public.mc_teacher_tutorial_ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.mc_teacher_tutorial_sessions(id) on delete cascade,
  teacher_user_id uuid not null references auth.users(id) on delete restrict,
  payment_reference text not null unique,
  amount_minor integer not null default 50000 check (amount_minor=50000),
  currency_code text not null default 'NGN' check (currency_code='NGN'),
  payment_status text not null default 'pending' check (payment_status in ('pending','paid','failed')),
  campaign_status text not null default 'pending' check (campaign_status in ('pending','active','expired','cancelled')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists mc_teacher_tutorial_ad_campaigns_active_idx
  on public.mc_teacher_tutorial_ad_campaigns(campaign_status,starts_at,ends_at);
create index if not exists mc_teacher_tutorial_ad_campaigns_teacher_idx
  on public.mc_teacher_tutorial_ad_campaigns(teacher_user_id,created_at desc);

create table if not exists public.mc_teacher_tutorial_ad_views (
  campaign_id uuid not null references public.mc_teacher_tutorial_ad_campaigns(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('dismissed','clicked')),
  viewed_at timestamptz not null default now(),
  primary key(campaign_id,user_id)
);
alter table public.mc_teacher_tutorial_ad_campaigns enable row level security;
alter table public.mc_teacher_tutorial_ad_views enable row level security;
revoke all on public.mc_teacher_tutorial_ad_campaigns from public,anon,authenticated;
revoke all on public.mc_teacher_tutorial_ad_views from public,anon,authenticated;
