-- Mathematics Clinic: reject role assignments to missing or archived branches.
-- REVIEW ONLY. Do not apply to staging or production without separate approval.
-- The branch registry migration must precede this migration.

create or replace function public.assign_user_role_with_audit(
  p_actor_user_id uuid,
  p_target_user_id uuid,
  p_role text,
  p_branch_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assignment public.user_roles;
  v_branch_status text;
begin
  if p_actor_user_id is null or p_target_user_id is null then
    raise exception 'A verified Director and target user are required'
      using errcode = '22023';
  end if;

  if p_role is null or p_role not in ('lead', 'admin', 'teacher', 'student', 'parent') then
    raise exception 'Role is not assignable through this endpoint'
      using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.user_roles ur
    where ur.user_id = p_actor_user_id
      and ur.role = 'director'
      and ur.branch_id is null
  ) then
    raise exception 'Director permission required'
      using errcode = '42501';
  end if;

  -- Global grants remain supported. A branch-scoped grant must target a
  -- registered branch that is currently active; the FK separately protects
  -- against nonexistent branch IDs.
  if p_branch_id is not null then
    select b.status into v_branch_status
    from public.mc_branches b
    where b.id = p_branch_id
    for key share;

    if v_branch_status is null then
      raise exception 'The selected branch does not exist'
        using errcode = '23503';
    end if;

    if v_branch_status <> 'active' then
      raise exception 'Cannot assign a role to an archived branch'
        using errcode = '55000';
    end if;
  end if;

  insert into public.user_roles (
    user_id,
    role,
    branch_id,
    assigned_by
  )
  values (
    p_target_user_id,
    p_role,
    p_branch_id,
    p_actor_user_id
  )
  returning * into v_assignment;

  insert into public.role_audit_log (
    actor_user_id,
    target_user_id,
    action,
    details
  )
  values (
    p_actor_user_id,
    p_target_user_id,
    'role_assigned',
    jsonb_build_object(
      'role', p_role,
      'branch_id', p_branch_id,
      'role_assignment_id', v_assignment.id,
      'branch_status_at_assignment', case
        when p_branch_id is null then 'global'
        else v_branch_status
      end
    )
  );

  return jsonb_build_object(
    'id', v_assignment.id,
    'user_id', v_assignment.user_id,
    'role', v_assignment.role,
    'branch_id', v_assignment.branch_id,
    'assigned_by', v_assignment.assigned_by,
    'created_at', v_assignment.created_at
  );
end;
$$;

revoke all on function public.assign_user_role_with_audit(uuid, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.assign_user_role_with_audit(uuid, uuid, text, uuid)
  to service_role;

comment on function public.assign_user_role_with_audit(uuid, uuid, text, uuid)
  is 'Atomically assigns an allowed role and audit event. Requires a global Director; branch grants are allowed only for active registered branches.';
