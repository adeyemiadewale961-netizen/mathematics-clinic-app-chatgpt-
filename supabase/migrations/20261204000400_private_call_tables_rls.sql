-- Keep direct Customer Care calls and WebRTC signaling private to trusted server code.
-- Edge Functions use the service_role key only after verifying the caller's JWT
-- and applying explicit caller/staff/room authorization. No browser policies are
-- created for call metadata, room membership, or signaling payloads.

do $$
begin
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
