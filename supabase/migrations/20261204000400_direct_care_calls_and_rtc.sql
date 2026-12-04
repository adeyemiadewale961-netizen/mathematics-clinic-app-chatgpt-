-- Supabase schema for direct Customer Care calling and private WebRTC signaling.
-- This migration is source-only until the owner separately approves live deployment.
-- There is deliberately no care_call_requests table or request-queue workflow.

create table if not exists public.care_live_calls (
  id text primary key,
  caller_user_id uuid not null references auth.users(id),
  status text not null default 'ringing'
    check (status in ('ringing', 'answered', 'declined', 'ended', 'missed')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz,
  answered_by_user_id uuid references auth.users(id)
);

create index if not exists care_live_calls_status_created_idx
  on public.care_live_calls(status, created_at desc);
create index if not exists care_live_calls_caller_idx
  on public.care_live_calls(caller_user_id, created_at desc);

create table if not exists public.rtc_room_members (
  room_id text not null,
  user_id uuid not null references auth.users(id),
  display_name text not null default 'Participant',
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create index if not exists rtc_room_members_seen_idx
  on public.rtc_room_members(room_id, last_seen_at desc);

create table if not exists public.rtc_signals (
  id bigserial primary key,
  room_id text not null,
  from_user_id uuid not null references auth.users(id),
  to_user_id uuid not null references auth.users(id),
  kind text not null check (kind in ('offer', 'answer', 'ice')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists rtc_signals_delivery_idx
  on public.rtc_signals(room_id, to_user_id, id);

alter table public.care_live_calls enable row level security;
alter table public.rtc_room_members enable row level security;
alter table public.rtc_signals enable row level security;

revoke all on public.care_live_calls from anon, authenticated;
revoke all on public.rtc_room_members from anon, authenticated;
revoke all on public.rtc_signals from anon, authenticated;
