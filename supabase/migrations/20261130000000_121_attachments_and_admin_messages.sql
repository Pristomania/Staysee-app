-- 121 (29.11.2026): a turn with a file or pictures has its own single place; the owner sees what a person has used and
-- gives them messages from the admin panel (her request). Nothing is deleted or rewritten.

-- ── 1. One turn with a file or pictures at a time ──────────────────────────────────────────────────────────
-- The files and pictures of a month are counted when the turn is done, so two turns together both saw the last one.
ALTER TABLE public.paid_work_slots DROP CONSTRAINT paid_work_slots_kind_check;
ALTER TABLE public.paid_work_slots ADD CONSTRAINT paid_work_slots_kind_check
  CHECK (kind IN ('chat', 'voice', 'dictation', 'speech', 'reflection', 'attachment'));

-- ── 2. What a person has used ──────────────────────────────────────────────────────────────────────────────
CREATE FUNCTION public.admin_person_usage(p_user_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_now    timestamptz := pg_catalog.clock_timestamp();
  v_voice  jsonb;
  v_row    public.user_usage_tiers%ROWTYPE;
  v_limits public.usage_tier_limits%ROWTYPE;
  v_caps   public.safety_caps%ROWTYPE;
  v_start  timestamptz;
  v_reset  timestamptz;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_usage_tiers WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'unknown_user';
  END IF;
  -- Asked first: it also closes paid access that has ended, so everything below is read after that.
  v_voice := public.voice_allowance(p_user_id);
  SELECT * INTO v_row FROM public.user_usage_tiers WHERE user_id = p_user_id;
  SELECT * INTO v_limits FROM public.usage_tier_limits WHERE tier = v_row.tier;
  SELECT * INTO v_caps FROM public.safety_caps;
  v_start := public.current_period_start(p_user_id, v_now);
  v_reset := coalesce(v_row.cost_reset_at, '-infinity'::timestamptz);

  RETURN jsonb_build_object(
    'unlimited', v_row.unlimited_usage,
    'tier', v_row.tier,
    'stopped_by_money', public.paid_work_stopped(p_user_id),
    'period_started_at', v_start,
    -- A plan that has just begun its new month has used nothing of it yet.
    'messages_used', CASE WHEN v_start > v_row.period_started_at THEN 0 ELSE v_row.period_requests_used END,
    'messages_limit', CASE WHEN v_row.unlimited_usage THEN NULL ELSE v_limits.period_request_limit END,
    'pack_messages_left', (SELECT coalesce(sum(messages_left), 0) FROM public.message_packs
                           WHERE user_id = p_user_id AND voided_at IS NULL AND expires_at > v_now),
    'spent_usd', (SELECT coalesce(sum(cost), 0) FROM public.ai_usage_logs
                  WHERE user_id = p_user_id AND created_at >= greatest(v_start, v_reset)),
    'ceiling_usd', CASE WHEN v_row.unlimited_usage THEN NULL ELSE v_limits.cost_cap_usd END,
    'day_spent_usd', (SELECT coalesce(sum(cost), 0) FROM public.ai_usage_logs
                      WHERE user_id = p_user_id AND created_at >= greatest(v_now - interval '24 hours', v_reset)),
    'day_ceiling_usd', CASE WHEN v_row.unlimited_usage THEN v_caps.day_usd END,
    'month_spent_usd', (SELECT coalesce(sum(cost), 0) FROM public.ai_usage_logs
                        WHERE user_id = p_user_id AND created_at >= greatest(v_now - interval '30 days', v_reset)),
    'month_ceiling_usd', CASE WHEN v_row.unlimited_usage THEN v_caps.month_usd END,
    'voice', v_voice,
    'attachments', public.attachment_allowance(p_user_id)
  );
END;
$$;

-- ── 3. Messages given by the owner ─────────────────────────────────────────────────────────────────────────
-- A pack like a bought one: used when the plan's messages are out, valid 12 months, and it raises the money ceiling by
-- its share. The request number makes a second press give nothing more.
CREATE FUNCTION public.admin_grant_messages(p_admin_id uuid, p_user_id uuid, p_messages integer, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_result jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = p_admin_id) THEN
    RAISE EXCEPTION 'not_admin';
  END IF;
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'bad_kind'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_usage_tiers WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'unknown_user';
  END IF;
  v_result := public.grant_message_pack(p_user_id, p_messages, 'admin:' || p_request_id::text);
  IF (v_result->>'granted')::boolean THEN
    INSERT INTO public.admin_audit_log (admin_id, action, target_user_id, details)
    VALUES (p_admin_id, 'grant_messages', p_user_id, jsonb_build_object('messages', p_messages));
  END IF;
  RETURN jsonb_build_object('user_id', p_user_id, 'messages', p_messages, 'granted', v_result->'granted');
END;
$$;

REVOKE ALL ON FUNCTION public.admin_person_usage(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_grant_messages(uuid, uuid, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_person_usage(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_grant_messages(uuid, uuid, integer, uuid) TO service_role;
