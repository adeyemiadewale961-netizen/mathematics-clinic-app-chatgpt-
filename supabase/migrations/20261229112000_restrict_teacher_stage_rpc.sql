revoke all on function public.mc_teacher_stage(uuid) from anon;
revoke all on function public.mc_teacher_stage(uuid) from public;
grant execute on function public.mc_teacher_stage(uuid) to authenticated, service_role;
