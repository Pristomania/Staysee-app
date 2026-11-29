-- 126: a turn that got no reply because of a failure is given back on every plan (owner's decision of 29.11.2026):
-- the message (of the plan or of a bought pack), the day's count, the file and the pictures of the month. The money
-- already spent stays in the cost log and under the hidden ceiling.

-- Pictures are counted from the cost log, which is never deleted: what is given back is written beside it.
CREATE TABLE public.picture_refunds (
  id         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pictures   integer     NOT NULL CHECK (pictures > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX picture_refunds_person ON public.picture_refunds (user_id, created_at);
COMMENT ON TABLE public.picture_refunds IS 'Pictures of the month given back after a failed turn. No content.';
ALTER TABLE public.picture_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.picture_refunds FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.picture_refunds TO service_role;

-- p_from_pack: true or false for a message taken from a pack or from the plan; NULL when no message was taken (the
-- pictures failed before it).
CREATE FUNCTION public.give_back_ai_turn(p_user_id uuid, p_from_pack boolean, p_pictures integer, p_file_request uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- The same lock the taking holds.
  PERFORM 1 FROM public.user_usage_tiers WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF p_from_pack IS NOT NULL THEN
    IF p_from_pack THEN
      -- Packs are spent one after another, the one that ends first goes first: the one just spent from is the last to
      -- end among those that are no longer whole.
      UPDATE public.message_packs SET messages_left = messages_left + 1
      WHERE id = (SELECT id FROM public.message_packs
                  WHERE user_id = p_user_id AND voided_at IS NULL AND expires_at > pg_catalog.now() AND messages_left < messages_total
                  ORDER BY expires_at DESC, purchased_at DESC LIMIT 1);
    ELSE
      UPDATE public.user_usage_tiers SET period_requests_used = greatest(period_requests_used - 1, 0)
      WHERE user_id = p_user_id;
    END IF;
    UPDATE public.user_usage_tiers SET daily_requests_used = greatest(daily_requests_used - 1, 0), updated_at = pg_catalog.now()
    WHERE user_id = p_user_id;
  END IF;
  IF p_pictures > 0 THEN
    INSERT INTO public.picture_refunds (user_id, pictures) VALUES (p_user_id, p_pictures);
  END IF;
  IF p_file_request IS NOT NULL THEN
    DELETE FROM public.file_uses WHERE user_id = p_user_id AND request_id = p_file_request;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.give_back_ai_turn(uuid, boolean, integer, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.give_back_ai_turn(uuid, boolean, integer, uuid) TO service_role;

-- 117 again: the pictures given back are taken off the month's count.
CREATE OR REPLACE FUNCTION public.attachment_allowance(p_user_id uuid)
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
    'pictures_used', greatest(0, (SELECT count(*) FROM public.ai_usage_logs
      WHERE user_id = p_user_id AND call_kind = 'image_description' AND created_at >= v_start)
      - (SELECT coalesce(sum(pictures), 0) FROM public.picture_refunds WHERE user_id = p_user_id AND created_at >= v_start)),
    'files_limit', coalesce(v_limits.files_limit, 0),
    'files_used', (SELECT count(*) FROM public.file_uses WHERE user_id = p_user_id AND created_at >= v_start)
  );
END;
$$;
