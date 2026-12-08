-- Trigger-only SECURITY DEFINER functions must not be exposed as RPC endpoints.
revoke all on function public.mc_enforce_student_teacher_question_only() from public,anon,authenticated;
revoke all on function public.mc_finalize_competition_stage() from public,anon,authenticated;
revoke all on function public.mc_validate_competition_registration() from public,anon,authenticated;

-- Cover newly introduced foreign-key access paths.
create index if not exists mc_teacher_application_documents_user_idx
  on public.mc_teacher_application_documents(user_id,uploaded_at desc);
create index if not exists mc_competition_qualifications_user_idx
  on public.mc_competition_qualifications(user_id,created_at desc);
create index if not exists mc_competition_qualifications_source_idx
  on public.mc_competition_qualifications(source_competition_id,source_stage_id);
create index if not exists mc_competitions_host_branch_idx
  on public.mc_competitions(host_branch_id) where host_branch_id is not null;
create index if not exists mc_lesson_watch_sessions_video_idx
  on public.mc_lesson_watch_sessions(lesson_video_id,started_at desc);
