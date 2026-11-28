-- 115: voice on Cloud.ru (dictation and «Слушать»), approved 28.11.2026.
--   * ai_usage_logs.audio_seconds: how much audio a voice call recognised or made; the minutes of a plan are the sum of it.
--   * usage_tier_limits.voice_seconds_limit: free none, basic 60 minutes, premium 120, dictation and listening together.
--   * voice_allowance(user): what the person has left. The quiet ceiling of money stops the voice too (bought packs raise
--     it, as for messages). An unlimited account is never stopped.

ALTER TABLE public.ai_usage_logs
  ADD COLUMN IF NOT EXISTS audio_seconds numeric NOT NULL DEFAULT 0;

ALTER TABLE public.usage_tier_limits
  ADD COLUMN IF NOT EXISTS voice_seconds_limit integer NOT NULL DEFAULT 0 CHECK (voice_seconds_limit >= 0);

UPDATE public.usage_tier_limits
SET voice_seconds_limit = CASE tier WHEN 'basic' THEN 3600 WHEN 'premium' THEN 7200 ELSE 0 END;

CREATE OR REPLACE FUNCTION public.voice_allowance(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_now          timestamptz := clock_timestamp();
  v_row          public.user_usage_tiers%ROWTYPE;
  v_limits       public.usage_tier_limits%ROWTYPE;
  v_period_start timestamptz;
  v_used         numeric := 0;
  v_spent        numeric := 0;
  v_allowance    numeric := 0;
  v_reason       text;
BEGIN
  PERFORM public.expire_purchased_access_at(p_user_id, v_now);

  SELECT * INTO v_row FROM public.user_usage_tiers WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('tier', 'free', 'unlimited', false, 'allowed', false, 'reason', 'missing_tier',
      'limit_seconds', 0, 'used_seconds', 0);
  END IF;

  SELECT * INTO v_limits FROM public.usage_tier_limits WHERE tier = v_row.tier;

  v_period_start := v_row.period_started_at;
  -- A month plan starts a new period after 30 days (the same rule as for messages).
  IF v_row.access_source <> 'purchase' AND v_limits.period_kind = 'month' AND v_now - v_period_start > interval '30 days' THEN
    v_period_start := v_now;
  END IF;

  SELECT coalesce(sum(audio_seconds), 0), coalesce(sum(cost), 0)
  INTO v_used, v_spent
  FROM public.ai_usage_logs
  WHERE user_id = p_user_id AND created_at >= v_period_start;

  IF v_row.is_suspended THEN
    v_reason := 'suspended';
  ELSIF NOT v_row.unlimited_usage THEN
    SELECT coalesce(sum(cost_budget_usd), 0)
    INTO v_allowance
    FROM public.message_packs
    WHERE user_id = p_user_id AND cost_budget_period_at = v_period_start;

    IF coalesce(v_limits.voice_seconds_limit, 0) = 0 THEN
      v_reason := 'no_voice_in_plan';
    ELSIF v_limits.cost_cap_usd IS NOT NULL AND v_spent >= v_limits.cost_cap_usd + v_allowance THEN
      v_reason := 'cost_cap';
    ELSIF v_used >= v_limits.voice_seconds_limit THEN
      v_reason := 'minutes_used';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'tier', v_row.tier,
    'unlimited', v_row.unlimited_usage,
    'allowed', v_reason IS NULL,
    'reason', v_reason,
    'limit_seconds', CASE WHEN v_row.unlimited_usage THEN NULL ELSE coalesce(v_limits.voice_seconds_limit, 0) END,
    'used_seconds', v_used
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.voice_allowance(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.voice_allowance(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.voice_allowance(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.voice_allowance(uuid) TO service_role;
