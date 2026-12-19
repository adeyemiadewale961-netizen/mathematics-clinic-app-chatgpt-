drop policy if exists "chat members read room settings" on public.mc_chat_room_settings;
revoke all on public.mc_chat_room_settings from public, anon, authenticated;
