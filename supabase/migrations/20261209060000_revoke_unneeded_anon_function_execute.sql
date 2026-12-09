-- Restrict public RPC access to Director-only lesson-video management
-- and prevent direct RPC invocation of trigger-only activity trackers.
-- Existing trigger bindings remain intact; authenticated users retain no
-- direct execute privilege on trigger functions.

revoke execute on function public.mc_can_manage_lesson_videos() from anon;
revoke execute on function public.mc_list_lesson_video_admins() from anon;
revoke execute on function public.mc_set_lesson_video_manager(uuid, boolean) from anon;

revoke execute on function public.mc_track_completed_practice_activity()
  from public, anon, authenticated;
revoke execute on function public.mc_track_scored_competition_activity()
  from public, anon, authenticated;
