-- Restrict sensitive workflow mutations to the authenticated workflow service.
revoke update on public.mc_teacher_profiles from authenticated;
grant update(display_name,qualification,subjects,biography) on public.mc_teacher_profiles to authenticated;
revoke insert, update, delete on public.mc_invites from authenticated;
revoke insert, update, delete on public.mc_conversations from authenticated;
revoke insert, update, delete on public.mc_conversation_members from authenticated;
revoke update on public.mc_notifications from authenticated;
grant update(read_at) on public.mc_notifications to authenticated;
revoke insert, update, delete on public.mc_competition_entries from authenticated;
grant insert(competition_id,stage_id,user_id) on public.mc_competition_entries to authenticated;
revoke update on public.mc_competition_entries from authenticated;
revoke insert, update, delete on public.mc_competition_scores from authenticated;
revoke insert, update, delete on public.mc_competition_events from authenticated;
revoke insert, update, delete on public.mc_practice_settings from authenticated;
revoke insert, update, delete on public.mc_account_suspensions from authenticated;
