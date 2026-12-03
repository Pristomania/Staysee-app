-- 158: the money of the voice is limited like its minutes (owner, 03.12.2026).
-- Her words: the reserve on Yandex costs more than Cloud.ru, so "the voice on Yandex gets the same price as the plan's minutes"; if the money is
-- spent before the minutes, the person is told to write to support. A new reason of voice_allowance: 'voice_cost_cap' (after 'minutes_used').
-- The cap is computed here, not kept in a column: (plan seconds + seconds taken from packs this period + seconds left in packs) at the price of
-- Cloud.ru's dictation, 0.01 rouble a second, 90 roubles a dollar, with a tenth for the rounding of every call. The support's reset of the spending
-- (user_usage_tiers.cost_reset_at, the same one that restores the chat after the ceiling) restores the voice too. Accounts without limits have none.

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
  v_voice_spent  numeric := 0;
  v_pack_used    numeric := 0;
  v_voice_cap    numeric := 0;
  v_allowance    numeric := 0;
  v_pack_left    numeric := 0;
  v_reason       text;
BEGIN
  PERFORM public.expire_purchased_access_at(p_user_id, v_now);

  SELECT * INTO v_row FROM public.user_usage_tiers WHERE user_id = p_user_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('tier', 'free', 'unlimited', false, 'allowed', false, 'reason', 'missing_tier',
      'limit_seconds', 0, 'used_seconds', 0, 'pack_seconds_left', 0);
  END IF;

  SELECT * INTO v_limits FROM public.usage_tier_limits WHERE tier = v_row.tier;
  v_period_start := public.current_period_start(p_user_id, v_now);

  -- The minutes of the plan: what came from packs is not counted against them.
  SELECT coalesce(sum(audio_seconds - pack_seconds), 0),
    coalesce(sum(cost) FILTER (WHERE created_at >= greatest(v_period_start, coalesce(v_row.cost_reset_at, v_period_start))), 0),
    -- What the voice itself cost this period (dictation and listening, whoever made the sound), and the seconds of it that came from packs.
    coalesce(sum(cost) FILTER (WHERE call_kind IN ('voice_dictation', 'voice_speech')
      AND created_at >= greatest(v_period_start, coalesce(v_row.cost_reset_at, v_period_start))), 0),
    coalesce(sum(pack_seconds) FILTER (WHERE call_kind IN ('voice_dictation', 'voice_speech')), 0)
  INTO v_used, v_spent, v_voice_spent, v_pack_used
  FROM public.ai_usage_logs
  WHERE user_id = p_user_id AND created_at >= v_period_start;

  SELECT coalesce(sum(seconds_left), 0) INTO v_pack_left
  FROM public.voice_packs
  WHERE user_id = p_user_id AND voided_at IS NULL AND seconds_left > 0 AND expires_at > v_now;

  IF v_row.is_suspended THEN
    v_reason := 'suspended';
  ELSIF NOT v_row.unlimited_usage THEN
    SELECT coalesce(sum(cost_budget_usd), 0)
    INTO v_allowance
    FROM public.message_packs
    WHERE user_id = p_user_id AND cost_budget_period_at = v_period_start;
    v_allowance := v_allowance + public.voice_pack_allowance_usd(p_user_id, v_period_start, v_now);

    IF coalesce(v_limits.voice_seconds_limit, 0) = 0 THEN
      v_reason := 'no_voice_in_plan';
    ELSIF v_limits.cost_cap_usd IS NOT NULL AND v_spent >= v_limits.cost_cap_usd + v_allowance THEN
      v_reason := 'cost_cap';
    ELSIF v_used >= v_limits.voice_seconds_limit AND v_pack_left <= 0 THEN
      v_reason := 'minutes_used';
    ELSE
      -- The money of the voice (owner, 03.12.2026): the minutes of the plan and of the packs are worth what Cloud.ru takes for them
      -- (dictation, 0.01 rouble a second, at 90 roubles a dollar), and no more is spent on the voice in a period, whoever makes the sound.
      -- Yandex, the reserve, costs more: its minutes then end sooner than the plan's, and the person is told to write to support.
      -- A tenth is added for the rounding of the seconds of every call.
      v_voice_cap := (v_limits.voice_seconds_limit + v_pack_used + v_pack_left) * (0.01 / 90) * 1.1;
      IF v_voice_spent >= v_voice_cap THEN v_reason := 'voice_cost_cap'; END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'tier', v_row.tier,
    'unlimited', v_row.unlimited_usage,
    'allowed', v_reason IS NULL,
    'reason', v_reason,
    'limit_seconds', CASE WHEN v_row.unlimited_usage THEN NULL ELSE coalesce(v_limits.voice_seconds_limit, 0) END,
    'used_seconds', v_used,
    'pack_seconds_left', v_pack_left,
    'voice_spent_usd', v_voice_spent,
    'voice_cap_usd', CASE WHEN v_row.unlimited_usage THEN NULL ELSE v_voice_cap END
  );
END;
$function$;
