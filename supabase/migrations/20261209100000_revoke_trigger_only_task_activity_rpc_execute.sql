-- This function is invoked only by the mc_director_tasks table trigger.
-- It is not an RPC/API entry point; trigger execution does not require callers
-- to hold EXECUTE on the trigger function.
revoke execute on function public.mc_log_director_task_activity()
  from public, anon, authenticated;
