-- Securely schedule the private assignment-content retention worker.
-- A cryptographically random bearer secret is created inside PostgreSQL and
-- stored only in Supabase Vault. The Edge Function retrieves it through a
-- service-role-only RPC; cron reads it directly from Vault.

select vault.create_secret(
  encode(gen_random_bytes(48), 'hex'),
  'mc_assignment_retention_cron_secret',
  'Bearer secret for the scheduled Mathematics Clinic private-content retention worker'
);

create or replace function public.mc_get_assignment_retention_secret()
returns text
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  v_secret text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'mc_assignment_retention_cron_secret'
  order by created_at desc
  limit 1;
  if v_secret is null then
    raise exception 'retention_secret_missing';
  end if;
  return v_secret;
end;
$$;

revoke all on function public.mc_get_assignment_retention_secret() from public, anon, authenticated;
grant execute on function public.mc_get_assignment_retention_secret() to service_role;

select cron.unschedule(jobid)
from cron.job
where jobname = 'mc-assignment-content-retention';

select cron.schedule(
  'mc-assignment-content-retention',
  '*/15 * * * *',
  $job$
    select net.http_post(
      url := 'https://mqykebttvxfwrtcyfpdf.supabase.co/functions/v1/assignment-retention',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-assignment-retention-secret',
        (select decrypted_secret
         from vault.decrypted_secrets
         where name = 'mc_assignment_retention_cron_secret'
         order by created_at desc
         limit 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 20000
    );
  $job$
);
