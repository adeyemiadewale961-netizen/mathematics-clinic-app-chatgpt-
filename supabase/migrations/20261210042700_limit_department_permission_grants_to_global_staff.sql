-- Do not create global department permissions for branch-scoped or non-staff accounts.
CREATE OR REPLACE FUNCTION public.mc_director_set_admin_permission(
  p_actor_user_id uuid,
  p_target_user_id uuid,
  p_permission_key text,
  p_granted boolean,
  p_note text DEFAULT NULL
)
RETURNS public.mc_admin_permission_grants
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  result_row public.mc_admin_permission_grants;
  v_action text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = p_actor_user_id AND role = 'director' AND branch_id IS NULL
  ) THEN
    RAISE EXCEPTION USING errcode='42501', message='Global Director permission required.';
  END IF;
  IF p_actor_user_id = p_target_user_id THEN
    RAISE EXCEPTION USING errcode='22023', message='Director permission changes must target another account.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_target_user_id) THEN
    RAISE EXCEPTION USING errcode='P0002', message='Target account not found.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = p_target_user_id
      AND role IN ('director', 'lead', 'admin', 'manager', 'lead_admin')
      AND branch_id IS NULL
  ) THEN
    RAISE EXCEPTION USING errcode='42501', message='Department permissions can only be granted to globally authorised staff.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.mc_admin_permission_catalog
    WHERE permission_key = p_permission_key AND active
  ) THEN
    RAISE EXCEPTION USING errcode='22023', message='Unknown or inactive permission.';
  END IF;
  IF p_granted THEN
    INSERT INTO public.mc_admin_permission_grants(user_id, permission_key, granted_by, grant_note)
    VALUES(p_target_user_id, p_permission_key, p_actor_user_id, nullif(left(coalesce(p_note,''),500),''))
    ON CONFLICT(user_id, permission_key) WHERE revoked_at IS NULL
    DO UPDATE SET grant_note = excluded.grant_note
    RETURNING * INTO result_row;
    v_action := 'department_permission_granted';
  ELSE
    UPDATE public.mc_admin_permission_grants
    SET revoked_by = p_actor_user_id,
        revoked_at = now(),
        grant_note = coalesce(nullif(left(coalesce(p_note,''),500),''), grant_note)
    WHERE user_id = p_target_user_id
      AND permission_key = p_permission_key
      AND revoked_at IS NULL
    RETURNING * INTO result_row;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING errcode='P0002', message='Active permission grant not found.';
    END IF;
    v_action := 'department_permission_revoked';
  END IF;
  INSERT INTO public.mc_director_audit_log(actor_user_id, action, target_type, target_id, details)
  VALUES(
    p_actor_user_id, v_action, 'staff', p_target_user_id::text,
    jsonb_build_object('permission_key', p_permission_key, 'grant_id', result_row.id,
      'note', nullif(left(coalesce(p_note,''),500),''))
  );
  RETURN result_row;
END;
$function$;
