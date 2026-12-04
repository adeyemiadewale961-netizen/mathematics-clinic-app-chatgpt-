-- Mathematics Clinic: verified bridge from legacy Clinic IDs to Supabase Auth identities.
-- REVIEW ONLY. Do not apply to staging or production without separate owner approval.
-- A Director must verify the legacy register before linking an account. No balances are imported.

create table if not exists public.mc_clinic_identity_links (
  clinic_id text primary key
    check (
      length(clinic_id) between 5 and 11
      and clinic_id ~ '^(MCS|MCT|MCP|MCA)[0-9]{2,8}'
      and substring(clinic_id from 4) !~ '[^0-9]'
    ),
  user_id uuid not null unique references auth.users(id) on delete restrict,
  linked_by uuid not null references auth.users(id) on delete restrict,
  linked_at timestamptz not null default now()
);

create table if not exists public.mc_clinic_identity_link_audit (
  id uuid primary key default gen_random_uuid(),
  clinic_id text not null,
  user_id uuid not null references auth.users(id) on delete restrict,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('linked')),
  created_at timestamptz not null default now()
);

alter table public.mc_clinic_identity_links enable row level security;
alter table public.mc_clinic_identity_link_audit enable row level security;

drop policy if exists mc_clinic_identity_owner_read on public.mc_clinic_identity_links;
create policy mc_clinic_identity_owner_read on public.mc_clinic_identity_links
for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists mc_clinic_identity_audit_owner_read on public.mc_clinic_identity_link_audit;
create policy mc_clinic_identity_audit_owner_read on public.mc_clinic_identity_link_audit
for select to authenticated
using (user_id = (select auth.uid()));

revoke all on public.mc_clinic_identity_links from anon, authenticated;
revoke all on public.mc_clinic_identity_link_audit from anon, authenticated;
grant select on public.mc_clinic_identity_links to authenticated;
grant select on public.mc_clinic_identity_link_audit to authenticated;

-- Only a trusted server function may create a link. The actor must be a global Director.
create or replace function public.mc_link_clinic_identity(
  p_actor_user_id uuid,
  p_clinic_id text,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clinic_id text;
begin
  v_clinic_id := upper(regexp_replace(coalesce(p_clinic_id, ''), '[[:space:]]+', '', 'g'));

  if p_actor_user_id is null or p_user_id is null
     or length(v_clinic_id) not between 5 and 11
     or v_clinic_id !~ '^(MCS|MCT|MCP|MCA)[0-9]{2,8}'
     or substring(v_clinic_id from 4) ~ '[^0-9]' then
    raise exception 'A valid Director, Clinic ID, and Supabase user are required'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.user_roles
    where user_id = p_actor_user_id and role = 'director' and branch_id is null
  ) then
    raise exception 'Only the global Director can link a Clinic ID'
      using errcode = '42501';
  end if;

  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'The target Supabase account does not exist'
      using errcode = '22023';
  end if;

  insert into public.mc_clinic_identity_links (clinic_id, user_id, linked_by)
  values (v_clinic_id, p_user_id, p_actor_user_id);

  insert into public.mc_clinic_identity_link_audit (clinic_id, user_id, actor_user_id, action)
  values (v_clinic_id, p_user_id, p_actor_user_id, 'linked');

  return jsonb_build_object('ok', true, 'clinic_id', v_clinic_id, 'user_id', p_user_id);
end;
$$;

revoke all on function public.mc_link_clinic_identity(uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.mc_link_clinic_identity(uuid, text, uuid)
  to service_role;

-- Identity links and their audit trail are immutable after creation.
create or replace function public.mc_reject_clinic_identity_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Clinic identity links and audit records are immutable'
    using errcode = '55000';
end;
$$;
drop trigger if exists mc_clinic_identity_links_immutable on public.mc_clinic_identity_links;
create trigger mc_clinic_identity_links_immutable
before update or delete on public.mc_clinic_identity_links
for each row execute function public.mc_reject_clinic_identity_mutation();

drop trigger if exists mc_clinic_identity_audit_immutable on public.mc_clinic_identity_link_audit;
create trigger mc_clinic_identity_audit_immutable
before update or delete on public.mc_clinic_identity_link_audit
for each row execute function public.mc_reject_clinic_identity_mutation();

comment on table public.mc_clinic_identity_links is
  'Director-verified mapping from legacy Clinic IDs to Supabase Auth UUIDs. Does not migrate local coin or points balances.';
