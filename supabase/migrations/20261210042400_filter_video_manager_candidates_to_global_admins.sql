-- The video-manager picker must list only global administrators.
-- Branch-scoped administrators cannot be assigned global YouTube access.
CREATE OR REPLACE FUNCTION public.mc_list_lesson_video_admins()
RETURNS TABLE(user_id uuid, display_name text, role text, is_assigned boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.mc_is_global_director() THEN
    RAISE EXCEPTION 'Only the Director can manage YouTube video access' USING errcode = '42501';
  END IF;
  RETURN QUERY
    SELECT DISTINCT ON (r.user_id)
      r.user_id,
      coalesce(nullif(p.display_name, ''), 'Clinic administrator')::text,
      r.role,
      EXISTS (
        SELECT 1 FROM public.mc_lesson_video_managers m
        WHERE m.user_id = r.user_id
      )
    FROM public.user_roles r
    LEFT JOIN public.user_profiles p ON p.user_id = r.user_id
    WHERE r.role IN ('admin', 'lead', 'lead_admin')
      AND r.branch_id IS NULL
    ORDER BY r.user_id, r.role;
END;
$function$;
