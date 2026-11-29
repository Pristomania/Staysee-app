-- 120: a money ceiling also for the accounts without limits (owner's decision of 29.11.2026: a stolen sign-in must not
-- be able to spend the whole budget), the same question for paid work that is not a chat message, and separate places
-- for dictating and listening. Nothing is deleted or rewritten.

-- Far above the owner's own use (her busiest day on 29.11.2026 was about 300 rubles). In dollars, at 90 rubles:
-- 700 rubles in 24 hours and 6 000 rubles in 30 days. «Восстановить ресурс» in the admin panel starts both anew.
CREATE TABLE public.safety_caps (
  one       boolean       PRIMARY KEY DEFAULT true CHECK (one),
  day_usd   numeric(10,4) NOT NULL CHECK (day_usd > 0),
  month_usd numeric(10,4) NOT NULL CHECK (month_usd > 0)
);
COMMENT ON TABLE public.safety_caps IS 'The money ceiling of an account without limits: in 24 hours and in 30 days.';
ALTER TABLE public.safety_caps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.safety_caps FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.safety_caps TO service_role;
INSERT INTO public.safety_caps (day_usd, month_usd) VALUES (7.7778, 66.6667);

-- Whether paid work must not start for this person because of money. Asked for every turn of an account without limits,
-- and before pictures and the weekly look back on paid plans. The message count and the free plan's own renewal stay
-- with reserve_ai_request.
CREATE FUNCTION public.paid_work_stopped(p_user_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_now       timestamptz := pg_catalog.clock_timestamp();
  v_row       public.user_usage_tiers%ROWTYPE;
  v_caps      public.safety_caps%ROWTYPE;
  v_cap       numeric;
  v_start     timestamptz;
  v_spent     numeric;
  v_allowance numeric;
BEGIN
  SELECT * INTO v_row FROM public.user_usage_tiers WHERE user_id = p_user_id;
  IF NOT FOUND THEN RETURN true; END IF;

  IF v_row.unlimited_usage THEN
    SELECT * INTO v_caps FROM public.safety_caps;
    IF NOT FOUND THEN RETURN false; END IF;
    SELECT coalesce(sum(cost), 0) INTO v_spent FROM public.ai_usage_logs
    WHERE user_id = p_user_id AND created_at >= greatest(v_now - interval '24 hours', coalesce(v_row.cost_reset_at, '-infinity'::timestamptz));
    IF v_spent >= v_caps.day_usd THEN RETURN true; END IF;
    SELECT coalesce(sum(cost), 0) INTO v_spent FROM public.ai_usage_logs
    WHERE user_id = p_user_id AND created_at >= greatest(v_now - interval '30 days', coalesce(v_row.cost_reset_at, '-infinity'::timestamptz));
    RETURN v_spent >= v_caps.month_usd;
  END IF;

  SELECT cost_cap_usd INTO v_cap FROM public.usage_tier_limits WHERE tier = v_row.tier;
  IF v_cap IS NULL THEN RETURN false; END IF;
  v_start := public.current_period_start(p_user_id, v_now);
  SELECT coalesce(sum(cost), 0) INTO v_spent FROM public.ai_usage_logs
  WHERE user_id = p_user_id AND created_at >= greatest(v_start, coalesce(v_row.cost_reset_at, v_start));
  -- Bought packs raise the ceiling, by their share of this period when it is already noted.
  SELECT coalesce(sum(CASE WHEN cost_budget_period_at = v_start THEN cost_budget_usd
                           WHEN expires_at > v_now THEN cost_allowance_usd ELSE 0 END), 0)
  INTO v_allowance
  FROM (
    SELECT cost_budget_period_at, cost_budget_usd, cost_allowance_usd, expires_at FROM public.message_packs
    WHERE user_id = p_user_id AND voided_at IS NULL
    UNION ALL
    SELECT cost_budget_period_at, cost_budget_usd, cost_allowance_usd, expires_at FROM public.voice_packs
    WHERE user_id = p_user_id AND voided_at IS NULL
  ) AS bought;
  RETURN v_spent >= v_cap + v_allowance;
END;
$$;
REVOKE ALL ON FUNCTION public.paid_work_stopped(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.paid_work_stopped(uuid) TO service_role;

-- Dictating and listening have their own places: one recording at a time, so that its minutes are counted before the
-- next one. 'voice' stays accepted for the function that is being replaced.
ALTER TABLE public.paid_work_slots DROP CONSTRAINT paid_work_slots_kind_check;
ALTER TABLE public.paid_work_slots ADD CONSTRAINT paid_work_slots_kind_check
  CHECK (kind IN ('chat', 'voice', 'dictation', 'speech', 'reflection'));
