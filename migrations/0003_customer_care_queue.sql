-- Private Customer Care call queue. This stores call requests and assignment
-- metadata only; it does not store audio, deduct coins, or claim a call connected.
create table if not exists care_call_requests (
  id text primary key,
  caller_user_id text not null,
  topic text not null default 'General assistance',
  status text not null default 'queued'
    check (status in ('queued', 'assigned', 'cancelled', 'completed')),
  assigned_staff_user_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  assigned_at timestamptz,
  completed_at timestamptz
);
create index if not exists care_call_queue_idx
  on care_call_requests(status, created_at) where status in ('queued', 'assigned');
create index if not exists care_call_caller_idx
  on care_call_requests(caller_user_id, created_at desc);
