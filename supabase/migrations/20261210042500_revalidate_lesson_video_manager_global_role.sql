-- A prior video-manager assignment must not outlive its global administrator grant.
-- Re-check the target's current global role whenever lesson-video management is authorized.
CREATE OR REPLACE FUNCTION public.mc_can_manage_lesson_videos()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT public.mc_is_global_director()
    OR EXISTS (
      SELECT 1
      FROM public.mc_lesson_video_managers m
      JOIN public.user_roles r ON r.user_id = m.user_id
      WHERE m.user_id = (SELECT auth.uid())
        AND r.role IN ('admin', 'lead', 'lead_admin')
        AND r.branch_id IS NULL
    );
$function$;
