-- Keep the scheduled upload worker invocation reproducible from source.
create or replace function private.invoke_mc_lesson_video_upload_worker()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  worker_token text;
begin
  select secret_value into worker_token
  from public.mc_internal_worker_secrets
  where name = 'lesson_video_upload_worker';

  if worker_token is null then
    raise warning 'Mathematics Clinic video upload worker secret is missing';
    return;
  end if;

  perform net.http_post(
    url := 'https://mqykebttvxfwrtcyfpdf.supabase.co/functions/v1/clinic-youtube-upload-worker',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', 'sb_publishable_rbB9VnA8ZsOdySTYApSXxA_-JXWYtR1'
    ),
    body := jsonb_build_object('worker_token', worker_token)
  );
end;
$function$;

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'mc-lesson-video-upload-worker') then
    perform cron.schedule(
      'mc-lesson-video-upload-worker',
      '* * * * *',
      'select private.invoke_mc_lesson_video_upload_worker();'
    );
  end if;
end $$;
