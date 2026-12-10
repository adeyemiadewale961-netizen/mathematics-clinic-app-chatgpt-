-- Department permission grants currently have no branch ownership column.
-- Until branch-scoped permission grants are designed, only global staff grants
-- may exercise these global department permissions.
CREATE OR REPLACE FUNCTION public.mc_has_department_permission(p_user_id uuid, p_permission_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NOT NULL AND auth.uid() <> p_user_id THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.mc_admin_permission_grants g
      JOIN public.mc_admin_permission_catalog c
        ON c.permission_key = g.permission_key AND c.active
      JOIN public.mc_admin_departments d
        ON d.department_key = c.department_key AND d.active
      WHERE g.user_id = p_user_id
        AND g.permission_key = p_permission_key
        AND g.revoked_at IS NULL
        AND EXISTS (
          SELECT 1
          FROM public.user_roles r
          WHERE r.user_id = p_user_id
            AND r.role IN ('director', 'lead', 'admin', 'manager', 'lead_admin')
            AND r.branch_id IS NULL
        )
    )
  END;
$function$;
