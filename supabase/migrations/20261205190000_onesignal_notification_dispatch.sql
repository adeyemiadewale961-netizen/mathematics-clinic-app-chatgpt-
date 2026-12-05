create extension if not exists pg_net with schema extensions;

alter table public.mc_notifications
  add column if not exists push_sent_at timestamptz,
  add column if not exists push_attempts integer not null default 0 check (push_attempts >= 0),
  add column if not exists push_last_error text;

create index if not exists mc_notifications_pending_push_idx
  on public.mc_notifications(scheduled_for, created_at)
  where push_sent_at is null and push_attempts < 8;

create or replace function public.mc_claim_pending_push_notifications(p_limit integer default 200)
returns table(id uuid, user_id uuid, title text, body text, payload jsonb)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with candidates as (
    select n.id
    from public.mc_notifications n
    where n.scheduled_for <= now()
      and n.push_sent_at is null
      and n.push_attempts < 8
    order by n.scheduled_for, n.created_at
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 200), 500))
  )
  update public.mc_notifications n
  set push_attempts = n.push_attempts + 1
  from candidates c
  where n.id = c.id
  returning n.id, n.user_id, n.title, n.body, n.payload;
end;
$$;

create or replace function public.mc_finish_push_notifications(p_ids uuid[], p_error text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.mc_notifications
  set push_sent_at = case when p_error is null then now() else null end,
      push_last_error = case when p_error is null then null else left(p_error, 500) end
  where id = any(coalesce(p_ids, '{}'::uuid[]))
    and push_sent_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.mc_claim_pending_push_notifications(integer) from public, anon, authenticated;
revoke all on function public.mc_finish_push_notifications(uuid[], text) from public, anon, authenticated;
grant execute on function public.mc_claim_pending_push_notifications(integer) to service_role;
grant execute on function public.mc_finish_push_notifications(uuid[], text) to service_role;

select vault.create_secret('https://mqykebttvxfwrtcyfpdf.supabase.co', 'mc_project_url', 'Mathematics Clinic Supabase project URL for OneSignal queue dispatch');
select vault.create_secret('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1xeWtlYnR0dnhmd3J0Y3lmcGRmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyOTM4ODUsImV4cCI6MjExMTg2OTg4NX0.NIXuX42Emzwy9m4xhtWHnwyrDrLzDl4r1yPdfbI-zvI', 'mc_push_anon_key', 'Public anon API key used only to invoke the private queue dispatcher from pg_cron');

do $$
begin
  if exists(select 1 from cron.job where jobname = 'mc-onesignal-notification-dispatch') then
    perform cron.unschedule('mc-onesignal-notification-dispatch');
  end if;
  perform cron.schedule(
    'mc-onesignal-notification-dispatch',
    '* * * * *',
    $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'mc_project_url') || '/functions/v1/onesignal-dispatch',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'mc_push_anon_key')
        ),
        body := '{}'::jsonb
      );
    $job$
  );
end;
$$;
