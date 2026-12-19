drop policy if exists "conversation members read messages" on public.mc_messages;
revoke select on public.mc_messages from public, anon, authenticated;
