-- Keep Customer Care and WebRTC signaling tables private to trusted server code.
-- The existing server routes currently use a privileged database connection.
-- Future Edge Functions may use the service_role key, which bypasses RLS by design.
-- No browser-facing policies are created here: anon/authenticated clients must not
-- read, write, or enumerate call queues, live-call metadata, room membership, or
-- signaling payloads directly.

do $$
begin
  if to_regclass('public.care_call_requests') is not null then
    alter table public.care_call_requests enable row level security;
    revoke all on table public.care_call_requests from anon, authenticated;
  end if;

  if to_regclass('public.care_live_calls') is not null then
    alter table public.care_live_calls enable row level security;
    revoke all on table public.care_live_calls from anon, authenticated;
  end if;

  if to_regclass('public.rtc_room_members') is not null then
    alter table public.rtc_room_members enable row level security;
    revoke all on table public.rtc_room_members from anon, authenticated;
  end if;

  if to_regclass('public.rtc_signals') is not null then
    alter table public.rtc_signals enable row level security;
    revoke all on table public.rtc_signals from anon, authenticated;
  end if;
end;
$$;
