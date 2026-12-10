-- Keep global staff capabilities restricted to global role grants.
-- Branch-scoped staff roles must use explicit branch-aware authorization checks.
CREATE OR REPLACE FUNCTION public.mc_current_user_has_role(p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = (SELECT auth.uid())
      AND lower(ur.role) = ANY (SELECT lower(x) FROM unnest(p_roles) AS x)
      AND (
        lower(ur.role) NOT IN ('director', 'lead', 'admin', 'manager', 'lead_admin')
        OR ur.branch_id IS NULL
      )
  );
$function$;

COMMENT ON FUNCTION public.mc_current_user_has_role(text[]) IS
'Checks the signed-in user role. Global staff roles (director, lead, admin, manager, lead_admin) are accepted only when branch_id IS NULL. Branch-scoped staff roles must not authorize global staff operations; add explicit branch-aware policies before enabling branch staff access to branch-owned resources.';
