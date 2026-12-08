create table if not exists public.mc_youtube_subscription_invites (
  user_id uuid primary key references auth.users(id) on delete cascade,
  response text not null check (response in ('later', 'verify')),
  responded_at timestamptz not null default now()
);
alter table public.mc_youtube_subscription_invites enable row level security;
revoke all on public.mc_youtube_subscription_invites from anon, authenticated;
grant all on public.mc_youtube_subscription_invites to service_role;
