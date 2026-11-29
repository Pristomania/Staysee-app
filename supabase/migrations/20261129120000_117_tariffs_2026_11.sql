-- 117: the tariffs approved on 28-29.11.2026.
--   * plans: free 30 messages, basic 300, premium 700; the hidden ceilings 100 / 1 200 / 2 700 rubles at 90 per dollar;
--     pictures per period 0 / 30 / 70 and files 0 / 10 / 30;
--   * a pack of 100 messages adds 450 rubles (5 dollars) to the ceiling and costs 990 rubles;
--   * a pack of voice (60 minutes, 390 rubles, 12 months), spent after the plan's minutes, adds 60 rubles to the ceiling;
--   * the owner can give a person their resource back after the ceiling stopped them (admin_restore_resource): the
--     spending of the ceiling is then counted from that moment.
-- The numbers of the app are in supabase/functions/_shared/plans.ts; a test keeps the two the same.

-- ── Plans ──────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.usage_tier_limits
  ADD COLUMN IF NOT EXISTS pictures_limit integer NOT NULL DEFAULT 0 CHECK (pictures_limit >= 0),
  ADD COLUMN IF NOT EXISTS files_limit integer NOT NULL DEFAULT 0 CHECK (files_limit >= 0);

UPDATE public.usage_tier_limits SET period_request_limit = 30,  cost_cap_usd = 1.1111,  pictures_limit = 0,  files_limit = 0  WHERE tier = 'free';
UPDATE public.usage_tier_limits SET period_request_limit = 300, cost_cap_usd = 13.3333, pictures_limit = 30, files_limit = 10 WHERE tier = 'basic';
UPDATE public.usage_tier_limits SET period_request_limit = 700, cost_cap_usd = 30.0000, pictures_limit = 70, files_limit = 30 WHERE tier = 'premium';

ALTER TABLE public.user_usage_tiers
  ADD COLUMN IF NOT EXISTS cost_reset_at timestamptz;
COMMENT ON COLUMN public.user_usage_tiers.cost_reset_at IS
  'Set by the owner when a person gets their resource back: the hidden ceiling counts the spending from this moment.';

ALTER TABLE public.ai_usage_logs
  ADD COLUMN IF NOT EXISTS pack_seconds numeric NOT NULL DEFAULT 0 CHECK (pack_seconds >= 0);
COMMENT ON COLUMN public.ai_usage_logs.pack_seconds IS 'How much of audio_seconds was taken from bought voice packs, not from the plan.';

-- ── Bought voice ───────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.voice_packs (
  id                    uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid          NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  seconds_total         integer       NOT NULL CHECK (seconds_total > 0),
  seconds_left          numeric       NOT NULL CHECK (seconds_left >= 0 AND seconds_left <= seconds_total),
  cost_allowance_usd    numeric(10,4) NOT NULL CHECK (cost_allowance_usd >= 0),
  purchased_at          timestamptz   NOT NULL DEFAULT now(),
  expires_at            timestamptz   NOT NULL,
  payment_ref           text          NOT NULL UNIQUE,
  voided_at             timestamptz,
  cost_budget_period_at timestamptz,
  cost_budget_usd       numeric(10,4) NOT NULL DEFAULT 0 CHECK (cost_budget_usd >= 0)
);
COMMENT ON TABLE public.voice_packs IS
  'Bought voice minutes. Spent after the plan''s minutes, the pack that ends first goes first; 12 months. Written only by the service.';
CREATE INDEX voice_packs_open_idx ON public.voice_packs (user_id, expires_at) WHERE seconds_left > 0 AND voided_at IS NULL;
ALTER TABLE public.voice_packs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read own voice packs" ON public.voice_packs FOR SELECT USING (auth.uid() = user_id);
REVOKE ALL ON public.voice_packs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.voice_packs TO authenticated;
GRANT SELECT ON public.voice_packs TO service_role;

CREATE FUNCTION public.grant_voice_pack(p_user_id uuid, p_payment_ref text, p_seconds integer DEFAULT 3600)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_now     timestamptz := now();
  v_pack_id uuid;
  v_owner   uuid;
BEGIN
  IF p_seconds IS NULL OR p_seconds < 60 OR p_seconds > 36000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_pack_size';
  END IF;
  IF p_payment_ref IS NULL OR btrim(p_payment_ref) = '' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'payment_ref_required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_usage_tiers WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'unknown_user';
  END IF;

  INSERT INTO public.voice_packs (user_id, seconds_total, seconds_left, cost_allowance_usd, purchased_at, expires_at, payment_ref)
  VALUES (p_user_id, p_seconds, p_seconds, round(p_seconds * 0.6667 / 3600, 4), v_now, v_now + interval '12 months', p_payment_ref)
  ON CONFLICT (payment_ref) DO NOTHING
  RETURNING id INTO v_pack_id;

  IF v_pack_id IS NULL THEN
    SELECT id, user_id INTO v_pack_id, v_owner FROM public.voice_packs WHERE payment_ref = p_payment_ref;
    IF v_owner <> p_user_id THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'payment_ref_taken';
    END IF;
    RETURN jsonb_build_object('granted', false, 'duplicate', true, 'pack_id', v_pack_id);
  END IF;
  RETURN jsonb_build_object('granted', true, 'duplicate', false, 'pack_id', v_pack_id, 'seconds', p_seconds);
END;
$$;

CREATE FUNCTION public.void_voice_pack(p_pack_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_pack public.voice_packs%ROWTYPE;
BEGIN
  SELECT * INTO v_pack FROM public.voice_packs WHERE id = p_pack_id FOR UPDATE;
  IF NOT FOUND OR v_pack.voided_at IS NOT NULL THEN
    RETURN jsonb_build_object('voided', false);
  END IF;
  UPDATE public.voice_packs SET seconds_left = 0, voided_at = now() WHERE id = p_pack_id;
  RETURN jsonb_build_object('voided', true, 'bought_seconds', v_pack.seconds_total, 'unused_seconds', v_pack.seconds_left);
END;
$$;

-- What the bought voice adds to the ceiling in this accounting period (the same rule as for message packs, 103).
-- The first call of a period notes each pack's share before anything of the period is spent from it.
CREATE FUNCTION public.voice_pack_allowance_usd(p_user_id uuid, p_period_start timestamptz, p_now timestamptz)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_sum numeric;
BEGIN
  UPDATE public.voice_packs SET cost_budget_period_at = p_period_start,
    cost_budget_usd = CASE
      WHEN voided_at IS NOT NULL THEN 0
      WHEN purchased_at >= p_period_start THEN cost_allowance_usd
      WHEN expires_at > p_now THEN round(cost_allowance_usd * seconds_left / seconds_total, 4)
      ELSE 0 END
  WHERE user_id = p_user_id AND cost_budget_period_at IS DISTINCT FROM p_period_start;
  SELECT coalesce(sum(cost_budget_usd) FILTER (WHERE voided_at IS NULL), 0) INTO v_sum
  FROM public.voice_packs WHERE user_id = p_user_id AND cost_budget_period_at = p_period_start;
  RETURN v_sum;
END;
$$;

-- The start of the person's accounting period now: a month plan starts a new one after 30 days.
CREATE FUNCTION public.current_period_start(p_user_id uuid, p_now timestamptz)
RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN u.access_source <> 'purchase' AND l.period_kind = 'month' AND p_now - u.period_started_at > interval '30 days'
    THEN p_now ELSE u.period_started_at END
  FROM public.user_usage_tiers u LEFT JOIN public.usage_tier_limits l ON l.tier = u.tier
  WHERE u.user_id = p_user_id;
$$;

-- ── Voice: what is left, and writing what was used ─────────────────────────────────────────────────────────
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
    coalesce(sum(cost) FILTER (WHERE created_at >= greatest(v_period_start, coalesce(v_row.cost_reset_at, v_period_start))), 0)
  INTO v_used, v_spent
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
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'tier', v_row.tier,
    'unlimited', v_row.unlimited_usage,
    'allowed', v_reason IS NULL,
    'reason', v_reason,
    'limit_seconds', CASE WHEN v_row.unlimited_usage THEN NULL ELSE coalesce(v_limits.voice_seconds_limit, 0) END,
    'used_seconds', v_used,
    'pack_seconds_left', v_pack_left
  );
END;
$function$;

-- The cost of one voice call, with the part of its sound taken from bought packs (after the plan's own minutes).
CREATE FUNCTION public.record_voice_usage(
  p_user_id uuid, p_conversation_id uuid, p_call_kind text, p_model text, p_cost numeric, p_seconds numeric, p_latency_ms integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_now          timestamptz := clock_timestamp();
  v_row          public.user_usage_tiers%ROWTYPE;
  v_limit        integer;
  v_period_start timestamptz;
  v_used         numeric;
  v_over         numeric := 0;
  v_taken        numeric := 0;
  v_take         numeric;
  v_pack         record;
BEGIN
  IF p_call_kind NOT IN ('voice_dictation', 'voice_speech') OR p_seconds IS NULL OR p_seconds < 0 OR p_cost IS NULL OR p_cost < 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_voice_usage';
  END IF;
  SELECT * INTO v_row FROM public.user_usage_tiers WHERE user_id = p_user_id FOR UPDATE;
  IF FOUND AND NOT v_row.unlimited_usage THEN
    SELECT voice_seconds_limit INTO v_limit FROM public.usage_tier_limits WHERE tier = v_row.tier;
    IF coalesce(v_limit, 0) > 0 THEN
      v_period_start := public.current_period_start(p_user_id, v_now);
      -- The packs' share of the ceiling is noted before anything is taken from them.
      PERFORM public.voice_pack_allowance_usd(p_user_id, v_period_start, v_now);
      SELECT coalesce(sum(audio_seconds - pack_seconds), 0) INTO v_used
      FROM public.ai_usage_logs WHERE user_id = p_user_id AND created_at >= v_period_start;
      v_over := greatest(0, p_seconds - greatest(0, v_limit - v_used));
      FOR v_pack IN
        SELECT id, seconds_left FROM public.voice_packs
        WHERE user_id = p_user_id AND voided_at IS NULL AND seconds_left > 0 AND expires_at > v_now
        ORDER BY expires_at, purchased_at FOR UPDATE
      LOOP
        EXIT WHEN v_over <= 0;
        v_take := least(v_over, v_pack.seconds_left);
        UPDATE public.voice_packs SET seconds_left = seconds_left - v_take WHERE id = v_pack.id;
        v_over := v_over - v_take;
        v_taken := v_taken + v_take;
      END LOOP;
    END IF;
  END IF;

  INSERT INTO public.ai_usage_logs (user_id, conversation_id, model, cost, audio_seconds, pack_seconds, call_kind, cost_category, latency_ms)
  VALUES (p_user_id,
    -- A conversation that no longer exists must not lose the cost.
    (SELECT id FROM public.conversations WHERE id = p_conversation_id),
    p_model, p_cost, p_seconds, v_taken, p_call_kind, 'automatic', p_latency_ms);
  RETURN jsonb_build_object('pack_seconds', v_taken);
END;
$$;

-- ── Pictures and files of a period ─────────────────────────────────────────────────────────────────────────
CREATE TABLE public.file_uses (
  user_id    uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id uuid        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id)
);
COMMENT ON TABLE public.file_uses IS 'One row per sent message made from a file; the plan allows a number per period. No text, no names.';
ALTER TABLE public.file_uses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.file_uses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.file_uses TO service_role;

CREATE FUNCTION public.attachment_allowance(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_now    timestamptz := clock_timestamp();
  v_row    public.user_usage_tiers%ROWTYPE;
  v_limits public.usage_tier_limits%ROWTYPE;
  v_start  timestamptz;
BEGIN
  PERFORM public.expire_purchased_access_at(p_user_id, v_now);
  SELECT * INTO v_row FROM public.user_usage_tiers WHERE user_id = p_user_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO v_limits FROM public.usage_tier_limits WHERE tier = v_row.tier;
  v_start := public.current_period_start(p_user_id, v_now);
  RETURN jsonb_build_object(
    'unlimited', v_row.unlimited_usage,
    'tier', v_row.tier,
    'pictures_limit', coalesce(v_limits.pictures_limit, 0),
    'pictures_used', (SELECT count(*) FROM public.ai_usage_logs
      WHERE user_id = p_user_id AND call_kind = 'image_description' AND created_at >= v_start),
    'files_limit', coalesce(v_limits.files_limit, 0),
    'files_used', (SELECT count(*) FROM public.file_uses WHERE user_id = p_user_id AND created_at >= v_start)
  );
END;
$$;

-- Takes one file of the period for a message. The same message asked twice (a retry) takes one. With p_take false it
-- only says whether the message may go: the file is taken after the message itself was accepted.
CREATE FUNCTION public.claim_file_use(p_user_id uuid, p_request_id uuid, p_take boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_allowance jsonb;
BEGIN
  IF p_request_id IS NULL THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'request_id_required'; END IF;
  PERFORM 1 FROM public.user_usage_tiers WHERE user_id = p_user_id FOR UPDATE;
  v_allowance := public.attachment_allowance(p_user_id);
  IF v_allowance IS NULL THEN RETURN jsonb_build_object('allowed', false); END IF;
  IF EXISTS (SELECT 1 FROM public.file_uses WHERE user_id = p_user_id AND request_id = p_request_id) THEN
    RETURN v_allowance || jsonb_build_object('allowed', true);
  END IF;
  IF NOT (v_allowance->>'unlimited')::boolean AND (v_allowance->>'files_used')::int >= (v_allowance->>'files_limit')::int THEN
    RETURN v_allowance || jsonb_build_object('allowed', false);
  END IF;
  IF NOT p_take THEN RETURN v_allowance || jsonb_build_object('allowed', true); END IF;
  INSERT INTO public.file_uses (user_id, request_id) VALUES (p_user_id, p_request_id);
  RETURN v_allowance || jsonb_build_object('allowed', true, 'files_used', (v_allowance->>'files_used')::int + 1);
END;
$$;

CREATE FUNCTION public.get_my_attachment_usage()
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.attachment_allowance(auth.uid()) WHERE auth.uid() IS NOT NULL;
$$;

-- ── The owner gives the resource back ──────────────────────────────────────────────────────────────────────
CREATE FUNCTION public.admin_restore_resource(p_admin_id uuid, p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_at timestamptz := clock_timestamp();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = p_admin_id) THEN
    RAISE EXCEPTION 'not_admin';
  END IF;
  UPDATE public.user_usage_tiers SET cost_reset_at = v_at, updated_at = v_at WHERE user_id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_user'; END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_user_id, details)
  VALUES (p_admin_id, 'restore_resource', p_user_id, '{}'::jsonb);
  RETURN jsonb_build_object('user_id', p_user_id, 'restored_at', v_at);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_restore_resource(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.grant_voice_pack(uuid, text, integer), public.void_voice_pack(uuid),
  public.voice_pack_allowance_usd(uuid, timestamptz, timestamptz), public.current_period_start(uuid, timestamptz),
  public.record_voice_usage(uuid, uuid, text, text, numeric, numeric, integer), public.attachment_allowance(uuid),
  public.claim_file_use(uuid, uuid, boolean), public.get_my_attachment_usage(), public.admin_restore_resource(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.grant_voice_pack(uuid, text, integer), public.void_voice_pack(uuid),
  public.record_voice_usage(uuid, uuid, text, text, numeric, numeric, integer), public.attachment_allowance(uuid),
  public.claim_file_use(uuid, uuid, boolean), public.admin_restore_resource(uuid, uuid)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.get_my_attachment_usage() TO authenticated;

-- The message check: as in 103, plus the moment of a given-back resource and the allowance of bought voice.
CREATE OR REPLACE FUNCTION public.reserve_ai_request_at(p_user_id uuid,v_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row          public.user_usage_tiers%ROWTYPE;
  v_limits       public.usage_tier_limits%ROWTYPE;
  v_has_limits   boolean;
  v_day_expired  boolean;
  v_period_used  int;
  v_period_start timestamptz;
  v_spent        numeric := 0;
  v_limit_hit    boolean := false;
  v_cap_hit      boolean := false;
  v_pack_id      uuid;
  v_use_pack     boolean := false;
  v_open_packs   int;
  v_allowance    numeric;
  v_voice        numeric := 0;
BEGIN
  PERFORM public.expire_purchased_access_at(p_user_id,v_now);
  SELECT *
  INTO v_row
  FROM public.user_usage_tiers
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'can_renew_messages', coalesce(v_row.access_source <> 'purchase' AND (v_row.tier <> 'free' OR v_row.first_real_purchase_at IS NULL),false),
      'allowed', false,
      'tier', 'free',
      'reason', 'missing_tier'
    );
  END IF;

  IF v_row.is_suspended THEN
    RETURN jsonb_build_object(
      'can_renew_messages', coalesce(v_row.access_source <> 'purchase' AND (v_row.tier <> 'free' OR v_row.first_real_purchase_at IS NULL),false),
      'allowed', false,
      'tier', v_row.tier,
      'reason', 'suspended'
    );
  END IF;

  v_day_expired := v_now - v_row.day_reset_at > interval '24 hours';

  -- Unlimited: let through before any limit; the counters and the clock still run.
  IF v_row.unlimited_usage THEN
    UPDATE public.user_usage_tiers
    SET
      daily_requests_used = CASE WHEN v_day_expired THEN 1 ELSE daily_requests_used + 1 END,
      day_reset_at = CASE WHEN v_day_expired THEN v_now ELSE day_reset_at END,
      period_requests_used = period_requests_used + 1,
      last_request_at = v_now,
      updated_at = v_now
    WHERE user_id = p_user_id;

    RETURN jsonb_build_object(
      'can_renew_messages', coalesce(v_row.access_source <> 'purchase' AND (v_row.tier <> 'free' OR v_row.first_real_purchase_at IS NULL),false),
      'allowed', true,
      'tier', v_row.tier
    );
  END IF;

  SELECT *
  INTO v_limits
  FROM public.usage_tier_limits
  WHERE tier = v_row.tier;
  v_has_limits := FOUND;

  v_period_used := v_row.period_requests_used;
  v_period_start := v_row.period_started_at;

  -- A month plan starts a new period after 30 days.
  IF v_row.access_source <> 'purchase' AND v_has_limits AND v_limits.period_kind = 'month' AND v_now - v_period_start > interval '30 days' THEN
    v_period_used := 0;
    v_period_start := v_now;
  END IF;

  -- A plan that renews by idleness (the free one): N calendar months after the last message the count
  -- and the money start again. A person with no message yet counts from the period start.
  IF v_has_limits AND v_row.first_real_purchase_at IS NULL
     AND v_limits.renew_after_idle_months IS NOT NULL
     AND v_now >= coalesce(v_row.last_request_at, v_row.period_started_at)
                  + make_interval(months => v_limits.renew_after_idle_months) THEN
    v_period_used := 0;
    v_period_start := v_now;
  END IF;

  IF v_has_limits THEN
    -- Serialize on usage (held above), then snapshot each pack's share in this accounting phase once.
    -- Do not drop already-funded spending merely because the pack's message balance became zero.
    UPDATE public.message_packs SET cost_budget_period_at=v_period_start,
      cost_budget_usd=CASE
        WHEN voided_at IS NOT NULL THEN 0
        WHEN purchased_at>=v_period_start THEN cost_allowance_usd
        WHEN expires_at>v_now THEN round(cost_allowance_usd*messages_left/messages_total,4)
        ELSE 0 END
      WHERE user_id=p_user_id AND cost_budget_period_at IS DISTINCT FROM v_period_start;
    -- The visible limit and the quiet ceiling (the money already spent on this person in the period).
    v_limit_hit := v_limits.period_request_limit IS NOT NULL AND v_period_used >= v_limits.period_request_limit;

    IF v_limits.cost_cap_usd IS NOT NULL THEN
      -- From the start of the period, or from the moment the owner gave the resource back.
      SELECT coalesce(sum(cost), 0)
      INTO v_spent
      FROM public.ai_usage_logs
      WHERE user_id = p_user_id
        AND created_at >= greatest(v_period_start, coalesce(v_row.cost_reset_at, v_period_start));

      -- Bought voice raises the ceiling by its allowance, so that listening to it does not stop the messages.
      v_voice := public.voice_pack_allowance_usd(p_user_id, v_period_start, v_now);
      v_cap_hit := v_spent >= v_limits.cost_cap_usd + v_voice;
    END IF;

    IF v_limit_hit OR v_cap_hit THEN
      -- The plan has nothing more to give, or the quiet ceiling is reached: only bought messages can go on.
      SELECT count(*) FILTER(WHERE voided_at IS NULL AND messages_left>0 AND expires_at>v_now),
        coalesce(sum(cost_budget_usd), 0)
      INTO v_open_packs, v_allowance
      FROM public.message_packs
      WHERE user_id = p_user_id AND cost_budget_period_at=v_period_start;

      IF v_open_packs = 0 THEN
        RETURN jsonb_build_object(
      'can_renew_messages', coalesce(v_row.access_source <> 'purchase' AND (v_row.tier <> 'free' OR v_row.first_real_purchase_at IS NULL),false),
          'allowed', false,
          'tier', v_row.tier,
          'reason', CASE WHEN v_limit_hit THEN 'period_limit' ELSE 'cost_cap' END
        );
      END IF;

      -- The bought messages raise the quiet ceiling by their allowance.
      IF v_limits.cost_cap_usd IS NOT NULL AND v_spent >= v_limits.cost_cap_usd + v_voice + v_allowance THEN
        RETURN jsonb_build_object(
      'can_renew_messages', coalesce(v_row.access_source <> 'purchase' AND (v_row.tier <> 'free' OR v_row.first_real_purchase_at IS NULL),false),
          'allowed', false,
          'tier', v_row.tier,
          'reason', 'cost_cap'
        );
      END IF;

      -- A pack is spent only when the plan's own messages are out, the one that ends first goes first. With plan
      -- messages left (only the ceiling was reached) this message is a plan message and the pack stays whole.
      IF v_limit_hit THEN
        SELECT id
        INTO v_pack_id
        FROM public.message_packs
        WHERE user_id = p_user_id
          AND voided_at IS NULL
          AND messages_left > 0
          AND expires_at > v_now
        ORDER BY expires_at, purchased_at
        LIMIT 1
        FOR UPDATE;

        IF v_pack_id IS NULL THEN
          RETURN jsonb_build_object(
      'can_renew_messages', coalesce(v_row.access_source <> 'purchase' AND (v_row.tier <> 'free' OR v_row.first_real_purchase_at IS NULL),false),
            'allowed', false,
            'tier', v_row.tier,
            'reason', 'period_limit'
          );
        END IF;

        v_use_pack := true;
      END IF;
    END IF;
  END IF;

  IF NOT v_day_expired AND v_row.daily_requests_used >= v_row.daily_request_limit THEN
    RETURN jsonb_build_object(
      'can_renew_messages', coalesce(v_row.access_source <> 'purchase' AND (v_row.tier <> 'free' OR v_row.first_real_purchase_at IS NULL),false),
      'allowed', false,
      'tier', v_row.tier,
      'reason', 'daily_limit'
    );
  END IF;

  IF v_use_pack THEN
    UPDATE public.message_packs
    SET messages_left = messages_left - 1
    WHERE id = v_pack_id;
  END IF;

  -- Only here, for an allowed message, the clock of the last message moves. A message taken from a pack does not
  -- count against the plan's own messages.
  UPDATE public.user_usage_tiers
  SET
    daily_requests_used = CASE WHEN v_day_expired THEN 1 ELSE daily_requests_used + 1 END,
    day_reset_at = CASE WHEN v_day_expired THEN v_now ELSE day_reset_at END,
    period_requests_used = CASE WHEN v_use_pack THEN v_period_used ELSE v_period_used + 1 END,
    period_started_at = v_period_start,
    last_request_at = v_now,
    updated_at = v_now
  WHERE user_id = p_user_id;

  IF v_use_pack THEN
    RETURN jsonb_build_object(
      'can_renew_messages', coalesce(v_row.access_source <> 'purchase' AND (v_row.tier <> 'free' OR v_row.first_real_purchase_at IS NULL),false),
      'allowed', true,
      'tier', v_row.tier,
      'from_pack', true
    );
  END IF;

  RETURN jsonb_build_object(
      'can_renew_messages', coalesce(v_row.access_source <> 'purchase' AND (v_row.tier <> 'free' OR v_row.first_real_purchase_at IS NULL),false),
    'allowed', true,
    'tier', v_row.tier
  );
END;
$$;

-- A bought pack of messages: as in 090, with 5 dollars (450 rubles) of ceiling for 100 messages.
CREATE OR REPLACE FUNCTION public.grant_message_pack(
  p_user_id     uuid,
  p_messages    int  DEFAULT 100,
  p_payment_ref text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now     timestamptz := now();
  v_pack_id uuid;
  v_owner   uuid;
BEGIN
  IF p_messages IS NULL OR p_messages < 1 OR p_messages > 1000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_pack_size';
  END IF;

  IF p_payment_ref IS NULL OR btrim(p_payment_ref) = '' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'payment_ref_required';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.user_usage_tiers WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'unknown_user';
  END IF;

  INSERT INTO public.message_packs (user_id, messages_total, messages_left, cost_allowance_usd, purchased_at, expires_at, payment_ref)
  VALUES (p_user_id, p_messages, p_messages, round(p_messages * 0.05, 4), v_now, v_now + interval '12 months', p_payment_ref)
  ON CONFLICT (payment_ref) DO NOTHING
  RETURNING id INTO v_pack_id;

  IF v_pack_id IS NULL THEN
    SELECT id, user_id INTO v_pack_id, v_owner FROM public.message_packs WHERE payment_ref = p_payment_ref;
    IF v_owner <> p_user_id THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'payment_ref_taken';
    END IF;
    RETURN jsonb_build_object('granted', false, 'duplicate', true, 'pack_id', v_pack_id);
  END IF;

  RETURN jsonb_build_object('granted', true, 'duplicate', false, 'pack_id', v_pack_id, 'messages', p_messages);
END;
$$;

-- The pack of voice becomes a product.
ALTER TABLE public.billing_live_orders DROP CONSTRAINT billing_live_orders_product_id_check;
ALTER TABLE public.billing_live_orders ADD CONSTRAINT billing_live_orders_product_id_check CHECK (product_id IN ('basic','premium','pack100','voice60'));
ALTER TABLE public.robokassa_test_orders DROP CONSTRAINT robokassa_test_orders_product_id_check;
ALTER TABLE public.robokassa_test_orders ADD CONSTRAINT robokassa_test_orders_product_id_check CHECK (product_id IN ('basic','premium','pack100','voice60'));

CREATE OR REPLACE FUNCTION public.create_billing_live_order(p_user_id uuid,p_product_id text,p_idempotency_key uuid,p_merchant_login text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_row public.user_usage_tiers%ROWTYPE; v_order public.billing_live_orders%ROWTYPE;
  v_now timestamptz; v_amount integer; v_name text;
BEGIN
  IF NOT coalesce((SELECT create_enabled FROM public.billing_live_settings WHERE singleton),false) THEN
    RAISE EXCEPTION 'live_creation_disabled' USING ERRCODE='22023';
  END IF;
  IF p_idempotency_key IS NULL OR p_merchant_login IS NULL OR p_merchant_login !~ '^[A-Za-z0-9_-]{1,100}$' THEN
    RAISE EXCEPTION 'invalid_order_input' USING ERRCODE='22023';
  END IF;
  CASE p_product_id
    WHEN 'basic' THEN v_amount:=249000; v_name:='Базовый StaySee AI, 30 дней';
    WHEN 'premium' THEN v_amount:=499000; v_name:='Премиум StaySee AI, 30 дней';
    WHEN 'pack100' THEN v_amount:=99000; v_name:='100 сообщений StaySee AI';
    WHEN 'voice60' THEN v_amount:=39000; v_name:='60 минут голоса StaySee AI';
    ELSE RAISE EXCEPTION 'unknown_product' USING ERRCODE='22023';
  END CASE;
  SELECT * INTO v_row FROM public.user_usage_tiers WHERE user_id=p_user_id FOR UPDATE;
  v_now:=clock_timestamp();
  IF NOT FOUND OR v_row.is_suspended OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_user_id AND room_deletion_requested_at IS NULL) THEN
    RAISE EXCEPTION 'account_inactive' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_order FROM public.billing_live_orders
    WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND idempotency_key=p_idempotency_key FOR UPDATE;
  IF FOUND THEN
    IF v_order.product_id<>p_product_id THEN RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE='22023'; END IF;
    RETURN to_jsonb(v_order)-'idempotency_key';
  END IF;
  -- Voice works on a paid plan only: nobody is sold minutes that cannot be used.
  IF p_product_id='voice60' AND NOT public.conversation_paid_features_for(p_user_id) THEN
    RAISE EXCEPTION 'voice_pack_needs_plan' USING ERRCODE='22023';
  END IF;
  IF p_product_id NOT IN ('pack100','voice60') AND NOT (p_product_id='premium' AND v_row.tier='basic' AND v_row.access_source='purchase'
    AND NOT v_row.unlimited_usage AND v_row.paid_access_until>v_now) AND (v_row.unlimited_usage OR
    (v_row.tier<>'free' AND NOT(v_row.access_source='purchase' AND v_row.paid_access_until<=v_now))) THEN
    RAISE EXCEPTION 'monthly_plan_not_purchasable' USING ERRCODE='22023';
  END IF;
  IF p_product_id NOT IN ('pack100','voice60') AND EXISTS(SELECT 1 FROM public.billing_live_orders
    WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND product_id NOT IN ('pack100','voice60') AND status='pending' AND expires_at>v_now) THEN
    RAISE EXCEPTION 'monthly_order_pending' USING ERRCODE='22023';
  END IF;
  IF (SELECT count(*) FROM public.billing_live_orders WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND created_at>v_now-interval '1 minute')>=3
    OR (SELECT count(*) FROM public.billing_live_orders WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND created_at>v_now-interval '1 hour')>=10
    OR (SELECT count(*) FROM public.billing_live_orders WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND status='pending' AND expires_at>v_now)>=3 THEN
    RAISE EXCEPTION 'too_many_orders' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.billing_live_orders(user_id,merchant_login,product_id,amount_kopecks,product_name,idempotency_key,created_at,expires_at,purchase_kind)
    VALUES(p_user_id,p_merchant_login,p_product_id,v_amount,v_name,p_idempotency_key,v_now,v_now+interval '1 hour',
      CASE WHEN p_product_id='premium' AND v_row.tier='basic' AND v_row.access_source='purchase'
        AND NOT v_row.unlimited_usage AND v_row.paid_access_until>v_now THEN 'upgrade' ELSE 'new_period' END) RETURNING * INTO v_order;
  RETURN to_jsonb(v_order)-'idempotency_key';
END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_billing_live_order(p_order_id uuid,p_amount_kopecks integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_order public.billing_live_orders%ROWTYPE; v_row public.user_usage_tiers%ROWTYPE;
  v_owner uuid; v_now timestamptz; v_reason text; v_pack jsonb;
BEGIN
  -- Nonlocking owner lookup only; ownership can become NULL on auth deletion, but is never reassigned.
  SELECT user_id INTO v_owner FROM public.billing_live_orders WHERE id=p_order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found' USING ERRCODE='22023'; END IF;
  IF v_owner IS NOT NULL THEN
    SELECT * INTO v_row FROM public.user_usage_tiers WHERE user_id=v_owner FOR UPDATE;
  END IF;
  SELECT * INTO v_order FROM public.billing_live_orders WHERE id=p_order_id FOR UPDATE;
  -- Eligibility and the full term start after both serialization locks, not at transaction start.
  v_now:=clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found' USING ERRCODE='22023'; END IF;
  IF p_amount_kopecks IS NULL OR p_amount_kopecks<>v_order.amount_kopecks THEN RAISE EXCEPTION 'amount_mismatch' USING ERRCODE='22023'; END IF;
  IF v_order.status<>'pending' THEN
    RETURN jsonb_build_object('status',v_order.status,'duplicate',true,'reason',v_order.fulfillment_reason);
  END IF;
  IF v_order.user_id IS NOT NULL AND v_row.user_id IS NOT NULL THEN
    -- The money is real even if fulfillment is refused. Never manufacture a trial on later unblocking.
    UPDATE public.user_usage_tiers SET first_real_purchase_at=coalesce(first_real_purchase_at,v_now) WHERE user_id=v_row.user_id;
  END IF;
  IF v_order.user_id IS NULL OR v_row.user_id IS NULL OR v_row.is_suspended OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=v_order.user_id AND room_deletion_requested_at IS NULL) THEN
    v_reason:='account_inactive';
  ELSE
    IF v_order.purchase_kind='upgrade' AND v_row.access_source='manual' THEN
      v_reason:='manual_access';
    ELSIF v_order.product_id NOT IN ('pack100','voice60') AND NOT (v_order.product_id='premium' AND v_row.tier='basic' AND v_row.access_source='purchase'
    AND NOT v_row.unlimited_usage AND v_row.paid_access_until>v_now) AND (v_row.unlimited_usage OR
      (v_row.tier<>'free' AND NOT(v_row.access_source='purchase' AND v_row.paid_access_until<=v_now))) THEN
      v_reason:=CASE WHEN v_row.access_source='purchase' THEN 'active_plan' ELSE 'manual_access' END;
    ELSIF v_order.product_id='pack100' THEN
      v_pack:=public.grant_message_pack(v_order.user_id,100,'robokassa-live:'||v_order.id::text);
      IF v_pack->>'granted' IS DISTINCT FROM 'true' THEN
        RAISE EXCEPTION 'pack_reference_conflict' USING ERRCODE='22023';
      END IF;
    ELSIF v_order.product_id='voice60' THEN
      v_pack:=public.grant_voice_pack(v_order.user_id,'robokassa-live:'||v_order.id::text,3600);
      IF v_pack->>'granted' IS DISTINCT FROM 'true' THEN
        RAISE EXCEPTION 'pack_reference_conflict' USING ERRCODE='22023';
      END IF;
    ELSE
      UPDATE public.user_usage_tiers SET tier=v_order.product_id,access_source='purchase',paid_access_until=v_now+interval '30 days',
        period_requests_used=0,period_started_at=v_now,daily_requests_used=0,day_reset_at=v_now,
        daily_request_limit=CASE v_order.product_id WHEN 'basic' THEN 200 ELSE 1000 END,updated_at=v_now
        WHERE user_id=v_order.user_id;
    END IF;
  END IF;
  UPDATE public.billing_live_orders SET paid_at=v_now,status=CASE WHEN v_reason IS NULL THEN 'applied' ELSE 'paid_unfulfilled' END,
    applied_at=CASE WHEN v_reason IS NULL THEN v_now ELSE NULL END,fulfillment_reason=v_reason WHERE id=p_order_id;
  RETURN jsonb_build_object('status',CASE WHEN v_reason IS NULL THEN 'applied' ELSE 'paid_unfulfilled' END,'duplicate',false,'reason',v_reason);
END;
$$;

-- The test orders of the acceptance use the same prices.
CREATE OR REPLACE FUNCTION public.create_robokassa_test_order(p_user_id uuid,p_product_id text,p_idempotency_key uuid,p_merchant_login text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_suspended boolean;
  v_order public.robokassa_test_orders%ROWTYPE;
  v_amount integer;
  v_name text;
BEGIN
  IF p_idempotency_key IS NULL OR p_merchant_login IS NULL OR p_merchant_login !~ '^[A-Za-z0-9_-]{1,100}$' THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid_order';
  END IF;
  CASE p_product_id
    WHEN 'basic' THEN v_amount:=249000;v_name:='StaySee AI: Базовый, 30 дней';
    WHEN 'premium' THEN v_amount:=499000;v_name:='StaySee AI: Премиум, 30 дней';
    WHEN 'pack100' THEN v_amount:=99000;v_name:='StaySee AI: 100 сообщений';
    WHEN 'voice60' THEN v_amount:=39000;v_name:='StaySee AI: 60 минут голоса';
    ELSE RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='unknown_product';
  END CASE;
  -- Serializes retries/rate-limit checks per user without changing the usage row.
  SELECT is_suspended INTO v_suspended FROM public.user_usage_tiers WHERE user_id=p_user_id FOR UPDATE;
  IF NOT FOUND OR v_suspended IS DISTINCT FROM false
    OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=p_user_id AND room_deletion_requested_at IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='account_unavailable';
  END IF;
  -- Expire abandoned test checkouts; retain their IDs/receipt so a delayed signed result can still be recorded.
  UPDATE public.robokassa_test_orders SET status='expired'
    WHERE user_id=p_user_id AND status='pending' AND expires_at<=now();
  SELECT * INTO v_order FROM public.robokassa_test_orders
    WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND idempotency_key=p_idempotency_key;
  IF FOUND THEN
    IF v_order.product_id<>p_product_id THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='idempotency_conflict';END IF;
    RETURN public.robokassa_test_order_json(v_order);
  END IF;
  IF p_product_id IN ('basic','premium') AND EXISTS (
    SELECT 1 FROM public.robokassa_test_orders WHERE user_id=p_user_id AND merchant_login=p_merchant_login
      AND status='pending' AND product_id IN ('basic','premium')
  ) THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='monthly_order_pending';END IF;
  IF (SELECT count(*) FROM public.robokassa_test_orders WHERE user_id=p_user_id AND created_at>now()-interval '1 minute')>=3
    OR (SELECT count(*) FROM public.robokassa_test_orders WHERE user_id=p_user_id AND created_at>now()-interval '1 hour')>=10
    OR (SELECT count(*) FROM public.robokassa_test_orders WHERE user_id=p_user_id AND status='pending')>=3 THEN
    RAISE EXCEPTION USING ERRCODE='54000',MESSAGE='too_many_orders';
  END IF;
  INSERT INTO public.robokassa_test_orders(user_id,merchant_login,idempotency_key,product_id,amount_kopecks,product_name,receipt_json)
    VALUES(p_user_id,p_merchant_login,p_idempotency_key,p_product_id,v_amount,v_name,
      jsonb_build_object('sno','usn_income','items',jsonb_build_array(jsonb_build_object(
        'name',v_name,'quantity',1,'sum',v_amount/100.0,'payment_method','full_prepayment','payment_object','service','tax','none'
      )))::text) RETURNING * INTO v_order;
  RETURN public.robokassa_test_order_json(v_order);
END;
$$;

-- The people of the admin panel: as in 097, found also by the account number.
CREATE OR REPLACE FUNCTION public.admin_people(
  p_search text DEFAULT NULL,
  p_label  text DEFAULT NULL,
  p_limit  integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit   integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset  integer := greatest(coalesce(p_offset, 0), 0);
  v_text    text    := nullif(btrim(coalesce(p_search, '')), '');
  v_pattern text;
BEGIN
  IF v_text IS NOT NULL THEN
    -- The backslash is the escape character: double it first, then protect % and _ so that they stand for themselves.
    v_pattern := replace(replace(replace(lower(v_text), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  END IF;

  RETURN (
    WITH filtered AS (
      SELECT u.id, u.created_at
      FROM auth.users u
      LEFT JOIN public.account_label_assignments a ON a.user_id = u.id
      -- By the start of the e-mail, or of the account number (the letter about a stopped person carries the number).
      WHERE (v_pattern IS NULL OR lower(u.email::text) LIKE v_pattern ESCAPE '\' OR u.id::text LIKE v_pattern ESCAPE '\')
        AND (p_label IS NULL OR coalesce(a.label_key, 'person') = p_label)
    ),
    page AS (
      SELECT id FROM filtered ORDER BY created_at DESC LIMIT v_limit OFFSET v_offset
    )
    SELECT jsonb_build_object(
      'total', (SELECT count(*) FROM filtered),
      'rows', coalesce((
        SELECT jsonb_agg(q.row ORDER BY q.created_at DESC)
        FROM (
          SELECT
            u.created_at,
            jsonb_build_object(
              'user_id', u.id,
              'email', u.email::text,
              'registered_at', u.created_at,
              'last_sign_in_at', u.last_sign_in_at,
              'label_key', coalesce(a.label_key, 'person'),
              'label_title', coalesce(l.title, 'Человек'),
              'tier', t.tier,
              'conversations', (SELECT count(*) FROM public.conversations c WHERE c.user_id = u.id),
              'user_messages', (
                SELECT count(*) FROM public.messages m
                JOIN public.conversations c ON c.id = m.conversation_id
                WHERE c.user_id = u.id AND m.sender = 'user'
              ),
              'cost_user_usd', (
                SELECT coalesce(sum(x.cost), 0) FROM public.ai_usage_logs x
                WHERE x.user_id = u.id AND x.created_at >= now() - interval '30 days'
                  AND public.admin_cost_class(x.cost_category, l.cost_class) = 'user'
              ),
              'cost_technical_usd', (
                SELECT coalesce(sum(x.cost), 0) FROM public.ai_usage_logs x
                WHERE x.user_id = u.id AND x.created_at >= now() - interval '30 days'
                  AND public.admin_cost_class(x.cost_category, l.cost_class) = 'technical'
              )
            ) AS row
          FROM page p
          JOIN auth.users u ON u.id = p.id
          LEFT JOIN public.account_label_assignments a ON a.user_id = u.id
          LEFT JOIN public.account_labels l ON l.key = coalesce(a.label_key, 'person')
          LEFT JOIN public.user_usage_tiers t ON t.user_id = u.id
        ) q
      ), '[]'::jsonb)
    )
  );
END;
$$;
