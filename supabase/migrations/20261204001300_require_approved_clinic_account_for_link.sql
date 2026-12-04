-- Tighten identity linking: a Clinic ID must already exist in the central register
-- and have passed Director review before it can be linked to a Supabase Auth user.
-- SOURCE ONLY. Apply only after the account-register migration and with owner approval.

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
     or v_clinic_id !~ '^(MCS|MCT|MCP|MCA)[0-9]{2,8}$' then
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

  if not exists (
    select 1 from public.mc_clinic_accounts
    where clinic_id = v_clinic_id and account_status = 'active'
  ) then
    raise exception 'The Clinic account must exist and be approved before linking'
      using errcode = '22023';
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

comment on function public.mc_link_clinic_identity(uuid, text, uuid) is
  'Global Director only. Links an Auth user only to an existing active, Director-approved central Clinic account.';
