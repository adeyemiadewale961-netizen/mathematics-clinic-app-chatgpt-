-- Direct-dial Customer Care calls. A call is created immediately by the learner;
-- staff can answer/decline/end it. No request queue or staff assignment workflow.
create table if not exists care_live_calls (
  id text primary key,
  caller_user_id text not null,
  status text not null default 'ringing'
    check (status in ('ringing','answered','declined','ended','missed')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz,
  answered_by_user_id text
);
create index if not exists care_live_calls_status_created_idx
  on care_live_calls(status, created_at desc);
create index if not exists care_live_calls_caller_idx
  on care_live_calls(caller_user_id, created_at desc);
