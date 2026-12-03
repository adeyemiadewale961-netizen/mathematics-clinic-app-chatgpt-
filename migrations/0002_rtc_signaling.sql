-- Authenticated WebRTC signaling for Mathematics Clinic audio rooms.
-- Membership expires automatically through last_seen_at filtering; clients
-- refresh membership on every poll. Signal payloads are short-lived metadata only.
create table if not exists rtc_room_members (
  room_id text not null,
  user_id text not null,
  display_name text not null default 'Participant',
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists rtc_room_members_seen_idx on rtc_room_members(room_id, last_seen_at desc);

create table if not exists rtc_signals (
  id bigserial primary key,
  room_id text not null,
  from_user_id text not null,
  to_user_id text not null,
  kind text not null check (kind in ('offer', 'answer', 'ice')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists rtc_signals_delivery_idx on rtc_signals(room_id, to_user_id, id);
