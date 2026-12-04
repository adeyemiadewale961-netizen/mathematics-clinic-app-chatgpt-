-- Mathematics Clinic: parent/child account linking.
-- SOURCE ONLY. Do not apply until reviewed and separately approved.
-- Supports a household phone shared by a parent and child while keeping each
-- person's Clinic ID, PIN hash, Auth identity, balances and records separate.

alter table public.mc_clinic_accounts
  add column if not exists parent_phone text;

create table if not exists public.mc_parent_child_links (
  child_clinic_id text primary key references public.mc_clinic_accounts(clinic_id) on delete restrict,
  parent_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  linked_by uuid not null references auth.users(id) on delete restrict,
  linked_at timestamptz not null default now(),
  constraint mc_parent_child_links_not_self check (child_clinic_id <> parent_clinic_id)
);

create index if not exists mc_parent_child_links_parent_idx
  on public.mc_parent_child_links(parent_clinic_id, linked_at desc);

alter table public.mc_parent_child_links enable row level security;
revoke all on public.mc_parent_child_links from public, anon, authenticated;
grant all on public.mc_parent_child_links to service_role;

create or replace function public.mc_set_student_parent_phone(
  p_student_user_id uuid,
  p_parent_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_child_id text;
  v_parent_id text;
  v_phone text;
  v_matches integer;
begin
  if p_student_user_id is null then
    raise exception 'A signed-in student account is required' using errcode = '42501';
  end if;

  select a.clinic_id into v_child_id
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id = i.clinic_id
  where i.user_id = p_student_user_id
    and i.identity_kind = 'phone_pin'
    and a.account_role = 'student'
    and a.account_status = 'active';

  if v_child_id is null then
    raise exception 'Only a signed-in student can add a parent phone number' using errcode = '42501';
  end if;

  v_phone := regexp_replace(coalesce(p_parent_phone, ''), '[^0-9]', '', 'g');
  if length(v_phone) = 0 then
    delete from public.mc_parent_child_links where child_clinic_id = v_child_id;
    update public.mc_clinic_accounts set parent_phone = null, updated_at = now()
      where clinic_id = v_child_id;
    return jsonb_build_object('ok', true, 'linked', false);
  end if;
  if length(v_phone) < 8 or length(v_phone) > 15 then
    raise exception 'Enter a valid parent phone number' using errcode = '22023';
  end if;

  select count(*), min(a.clinic_id)
    into v_matches, v_parent_id
    from public.mc_clinic_accounts a
    where a.account_role = 'parent'
      and a.account_status = 'active'
      and regexp_replace(coalesce(a.phone, ''), '[^0-9]', '', 'g') = v_phone;

  if v_matches = 0 then
    raise exception 'No active parent account uses this phone number yet' using errcode = 'P0002';
  elsif v_matches > 1 then
    raise exception 'More than one parent account uses this number; contact the Clinic for account matching' using errcode = '21000';
  end if;

  insert into public.mc_parent_child_links(child_clinic_id, parent_clinic_id, linked_by)
  values (v_child_id, v_parent_id, p_student_user_id)
  on conflict (child_clinic_id) do update
    set parent_clinic_id = excluded.parent_clinic_id,
        linked_by = excluded.linked_by,
        linked_at = now();

  update public.mc_clinic_accounts
    set parent_phone = v_phone, updated_at = now()
    where clinic_id = v_child_id;

  return jsonb_build_object('ok', true, 'linked', true, 'parent_clinic_id', v_parent_id);
end;
$$;

create or replace function public.mc_get_parent_linked_children(p_parent_user_id uuid)
returns table (
  clinic_id text,
  full_name text,
  academic_level smallint,
  state text,
  linked_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent_id text;
begin
  select a.clinic_id into v_parent_id
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id = i.clinic_id
  where i.user_id = p_parent_user_id
    and i.identity_kind = 'phone_pin'
    and a.account_role = 'parent'
    and a.account_status = 'active';

  if v_parent_id is null then
    raise exception 'A signed-in parent account is required' using errcode = '42501';
  end if;

  return query
  select child.clinic_id, child.full_name, child.academic_level, child.state, link.linked_at
  from public.mc_parent_child_links link
  join public.mc_clinic_accounts child on child.clinic_id = link.child_clinic_id
  where link.parent_clinic_id = v_parent_id
    and child.account_status = 'active'
  order by link.linked_at desc;
end;
$$;

revoke all on function public.mc_set_student_parent_phone(uuid, text) from public, anon, authenticated;
revoke all on function public.mc_get_parent_linked_children(uuid) from public, anon, authenticated;
grant execute on function public.mc_set_student_parent_phone(uuid, text) to service_role;
grant execute on function public.mc_get_parent_linked_children(uuid) to service_role;


create or replace function public.mc_get_student_parent_phone(p_student_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
begin
  select child.parent_phone into v_phone
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts child on child.clinic_id = i.clinic_id
  where i.user_id = p_student_user_id
    and i.identity_kind = 'phone_pin'
    and child.account_role = 'student'
    and child.account_status = 'active';
  if not found then
    raise exception 'A signed-in student account is required' using errcode = '42501';
  end if;
  return v_phone;
end;
$$;

revoke all on function public.mc_get_student_parent_phone(uuid) from public, anon, authenticated;
grant execute on function public.mc_get_student_parent_phone(uuid) to service_role;

comment on table public.mc_parent_child_links is
  'Private server-only parent/child relationship. A student opts in by adding the parent's registered phone number to their profile; parent and child retain separate accounts.';
