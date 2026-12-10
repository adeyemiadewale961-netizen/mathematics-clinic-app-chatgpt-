-- Branch-scoped administrator grants must not grant global video-management access.
-- A revoked/ineligible manager can still be removed from the manager list.
CREATE OR REPLACE FUNCTION public.mc_set_lesson_video_manager(p_user_id uuid, p_enabled boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.mc_is_global_director() THEN
    RAISE EXCEPTION 'Only the Director can assign YouTube video access' USING errcode = '42501';
  END IF;
  IF p_user_id IS NULL OR p_enabled IS NULL THEN
    RAISE EXCEPTION 'A target account and access state are required' USING errcode = '22023';
  END IF;
  IF p_enabled AND NOT EXISTS (
    SELECT 1 FROM public.user_roles r
    WHERE r.user_id = p_user_id
      AND r.role IN ('admin', 'lead', 'lead_admin')
      AND r.branch_id IS NULL
  ) THEN
    RAISE EXCEPTION 'The selected account is not an eligible global administrator' USING errcode = '22023';
  END IF;
  IF p_enabled THEN
    INSERT INTO public.mc_lesson_video_managers(user_id, assigned_by)
    VALUES (p_user_id, (SELECT auth.uid()))
    ON CONFLICT (user_id) DO UPDATE SET assigned_by = excluded.assigned_by;
  ELSE
    DELETE FROM public.mc_lesson_video_managers WHERE user_id = p_user_id;
  END IF;
END;
$function$;

-- Teachers may vote; staff voters must hold a global (unscoped) staff grant.
CREATE OR REPLACE FUNCTION public.mc_vote_video_clip(p_clip_id uuid, p_idempotency_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_wallet public.mc_coin_wallets%rowtype;
  v_clip public.mc_video_clips%rowtype;
  v_existing public.mc_coin_ledger%rowtype;
  v_cost integer := 10;
  v_charges_enabled boolean;
BEGIN
  SELECT charges_enabled INTO v_charges_enabled
  FROM public.mc_coin_charge_controls WHERE id = true;
  IF NOT coalesce(v_charges_enabled, false) THEN v_cost := 0; END IF;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING errcode = '42501';
  END IF;
  IF length(btrim(coalesce(p_idempotency_key, ''))) NOT BETWEEN 8 AND 200 THEN
    RAISE EXCEPTION 'Invalid payment reference' USING errcode = '22023';
  END IF;
  IF NOT (
    EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = v_user AND lower(r.role) = 'teacher')
    OR public.mc_current_user_has_role(ARRAY['lead','lead_admin','director','admin','manager'])
  ) THEN
    RAISE EXCEPTION 'Teachers and globally authorised staff vote on videos' USING errcode = '42501';
  END IF;
  SELECT * INTO v_clip FROM public.mc_video_clips
  WHERE id = p_clip_id AND status IN ('approved','uploaded') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This clip is not open for voting' USING errcode = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.mc_video_clip_votes WHERE clip_id = p_clip_id AND user_id = v_user) THEN
    SELECT * INTO v_wallet FROM public.mc_coin_wallets WHERE user_id = v_user;
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'balance', coalesce(v_wallet.balance, 0));
  END IF;
  SELECT * INTO v_existing FROM public.mc_coin_ledger
  WHERE user_id = v_user AND idempotency_key = p_idempotency_key;
  IF v_existing.id IS NOT NULL THEN RAISE EXCEPTION 'Payment reference already used' USING errcode = '23505'; END IF;
  IF v_cost > 0 THEN
    SELECT * INTO v_wallet FROM public.mc_coin_wallets WHERE user_id = v_user FOR UPDATE;
    IF NOT FOUND OR v_wallet.balance < v_cost THEN RAISE EXCEPTION 'Not enough coins to vote' USING errcode = '22023'; END IF;
  ELSE
    SELECT * INTO v_wallet FROM public.mc_coin_wallets WHERE user_id = v_user;
  END IF;
  INSERT INTO public.mc_video_clip_votes(clip_id, user_id) VALUES (p_clip_id, v_user);
  IF v_cost > 0 THEN
    INSERT INTO public.mc_coin_ledger(
      user_id, actor_user_id, coin_delta, balance_after, event_type,
      idempotency_key, source_type, source_id, metadata
    ) VALUES (
      v_user, v_user, -v_cost, v_wallet.balance - v_cost, 'video_vote',
      p_idempotency_key, 'video_clip', p_clip_id::text, '{}'::jsonb
    );
    UPDATE public.mc_coin_wallets SET balance = balance - v_cost, updated_at = now()
    WHERE user_id = v_user;
  END IF;
  RETURN jsonb_build_object('ok', true, 'duplicate', false,
    'balance', coalesce(v_wallet.balance, 0) - v_cost, 'charged', v_cost > 0);
END;
$function$;
