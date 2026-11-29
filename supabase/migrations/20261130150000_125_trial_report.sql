-- 125: «Твои итоги и открытия» (owner's decision of 29.11.2026): when the thirty free messages are out, a look back
-- over everything the person wrote arrives in the conversation. Made by the server only, once for a round of free
-- messages, read on the free plan, gone with the conversation and part of the file taken before a deletion.

ALTER TABLE public.progress_entries DROP CONSTRAINT progress_entries_entry_type_check;
ALTER TABLE public.progress_entries ADD CONSTRAINT progress_entries_entry_type_check
  CHECK (entry_type IN ('note', 'shift', 'step', 'weekly', 'insight', 'tension', 'monthly', 'trial'));

-- Both quote the person's messages, so both go with the conversation.
CREATE OR REPLACE FUNCTION public.delete_month_summaries_for_conversation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.progress_entries
  WHERE user_id = OLD.user_id AND entry_type IN ('monthly', 'trial')
    AND (conversation_id = OLD.id OR origin_conversation_id = OLD.id);
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.delete_month_summaries_for_conversation() FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE public.trial_report_runs (
  run_id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id uuid        NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  state           text        NOT NULL DEFAULT 'running' CHECK (state IN ('running', 'done', 'failed')),
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz
);
CREATE INDEX trial_report_runs_person ON public.trial_report_runs (user_id, started_at DESC);
COMMENT ON TABLE public.trial_report_runs IS 'When the report at the end of the free messages was made. No text.';
ALTER TABLE public.trial_report_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trial_report_runs FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.trial_report_runs TO service_role;

-- not_found, done, running, not_due (messages are left, or something was bought), too_many, failed, available.
-- A round of free messages comes back after three months of quiet (migration 086), so one report in sixty days is one
-- for a round.
CREATE FUNCTION public.trial_report_state(p_user_id uuid, p_conversation_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_due boolean; v_last text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.conversations WHERE id = p_conversation_id AND user_id = p_user_id) THEN
    RETURN pg_catalog.jsonb_build_object('state', 'not_found');
  END IF;
  IF EXISTS (SELECT 1 FROM public.trial_report_runs WHERE user_id = p_user_id AND state = 'done'
             AND finished_at > pg_catalog.now() - interval '60 days') THEN
    RETURN pg_catalog.jsonb_build_object('state', 'done');
  END IF;
  IF EXISTS (SELECT 1 FROM public.trial_report_runs WHERE user_id = p_user_id AND state = 'running'
             AND started_at > pg_catalog.now() - interval '10 minutes') THEN
    RETURN pg_catalog.jsonb_build_object('state', 'running');
  END IF;
  -- The free plan, never bought, its messages spent and not yet come back, no pack of messages open.
  SELECT EXISTS (
    SELECT 1 FROM public.user_usage_tiers t JOIN public.usage_tier_limits l ON l.tier = t.tier
    WHERE t.user_id = p_user_id AND t.tier = 'free' AND NOT t.unlimited_usage AND NOT t.is_suspended
      AND t.first_real_purchase_at IS NULL
      AND t.period_requests_used >= l.period_request_limit
      AND (l.renew_after_idle_months IS NULL OR pg_catalog.now()
           < coalesce(t.last_request_at, t.period_started_at) + pg_catalog.make_interval(months => l.renew_after_idle_months))
      AND NOT EXISTS (SELECT 1 FROM public.message_packs p WHERE p.user_id = t.user_id AND p.voided_at IS NULL
                      AND p.messages_left > 0 AND p.expires_at > pg_catalog.now())
  ) INTO v_due;
  IF NOT v_due THEN
    RETURN pg_catalog.jsonb_build_object('state', 'not_due');
  END IF;
  -- Attempts that failed cost money too: three a day.
  IF (SELECT count(*) FROM public.trial_report_runs WHERE user_id = p_user_id
      AND started_at > pg_catalog.now() - interval '24 hours') >= 3 THEN
    RETURN pg_catalog.jsonb_build_object('state', 'too_many');
  END IF;
  SELECT state INTO v_last FROM public.trial_report_runs
  WHERE user_id = p_user_id AND started_at > pg_catalog.now() - interval '24 hours'
  ORDER BY started_at DESC LIMIT 1;
  RETURN pg_catalog.jsonb_build_object('state', CASE WHEN v_last IN ('failed', 'running') THEN 'failed' ELSE 'available' END);
END;
$$;

CREATE FUNCTION public.claim_trial_report(p_user_id uuid, p_conversation_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_state jsonb; v_run uuid;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('trial_report:' || p_user_id::text, 0));
  v_state := public.trial_report_state(p_user_id, p_conversation_id);
  IF v_state->>'state' NOT IN ('available', 'failed') THEN RETURN v_state; END IF;
  UPDATE public.trial_report_runs SET state = 'failed', finished_at = pg_catalog.now()
  WHERE user_id = p_user_id AND state = 'running';
  INSERT INTO public.trial_report_runs (user_id, conversation_id) VALUES (p_user_id, p_conversation_id)
  RETURNING run_id INTO v_run;
  RETURN pg_catalog.jsonb_build_object('state', 'claimed', 'runId', v_run);
END;
$$;

CREATE FUNCTION public.finish_trial_report(p_run_id uuid, p_content text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid; v_conversation uuid;
BEGIN
  UPDATE public.trial_report_runs SET state = 'done', finished_at = pg_catalog.now()
  WHERE run_id = p_run_id AND state = 'running'
  RETURNING user_id, conversation_id INTO v_user, v_conversation;
  IF v_user IS NULL THEN RETURN false; END IF;
  INSERT INTO public.progress_entries (user_id, conversation_id, entry_type, content, entry_date)
  VALUES (v_user, v_conversation, 'trial', pg_catalog.left(p_content, 20000),
          (pg_catalog.now() AT TIME ZONE 'Europe/Moscow')::date);
  RETURN true;
END;
$$;

CREATE FUNCTION public.fail_trial_report(p_run_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.trial_report_runs SET state = 'failed', finished_at = pg_catalog.now()
  WHERE run_id = p_run_id AND state = 'running';
$$;

REVOKE ALL ON FUNCTION public.trial_report_state(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.claim_trial_report(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.finish_trial_report(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fail_trial_report(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.trial_report_state(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_trial_report(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_trial_report(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_trial_report(uuid) TO service_role;

-- 122 again, with the report at the end of the free messages.
CREATE OR REPLACE FUNCTION public.export_my_conversation(p_conversation_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT pg_catalog.jsonb_build_object(
    'title', coalesce(c.title, ''),
    'messages', coalesce((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('sender', m.sender, 'content', m.content, 'createdAt', m.created_at)
        ORDER BY m.created_at, m.sender DESC, m.id)
      FROM public.messages m WHERE m.conversation_id = c.id), '[]'::jsonb),
    'facts', coalesce((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'memoryKey', i.memory_key, 'conversationId', i.conversation_id, 'kind', i.kind, 'claim', i.claim, 'status', i.status,
        'sensitivity', i.sensitivity, 'eventTimeStart', i.event_time_start, 'eventTimeEnd', i.event_time_end,
        'topic', i.topic, 'firstSeenAt', i.first_seen_at, 'updatedAt', i.updated_at, 'alternative', i.alternative)
        ORDER BY i.first_seen_at, i.memory_key COLLATE "C")
      FROM public.memory_v3_dialogue_items i WHERE i.user_id = c.user_id AND i.conversation_id = c.id), '[]'::jsonb),
    'sharedFacts', coalesce((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'memoryKey', i.memory_key, 'kind', i.kind, 'claim', i.claim, 'status', i.status,
        'sensitivity', i.sensitivity, 'eventTimeStart', i.event_time_start, 'eventTimeEnd', i.event_time_end,
        'topic', i.topic, 'firstSeenAt', i.first_seen_at, 'updatedAt', i.updated_at, 'alternative', i.alternative)
        ORDER BY i.first_seen_at, i.memory_key COLLATE "C")
      FROM public.memory_v3_lifecycle_shadow_items i
      WHERE i.user_id = c.user_id AND EXISTS (SELECT 1 FROM public.memory_v3_lifecycle_shadow_evidence e
        WHERE e.user_id = i.user_id AND e.memory_key = i.memory_key AND e.conversation_id = c.id)), '[]'::jsonb),
    'monthSummaries', coalesce((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('content', p.content, 'createdAt', p.created_at)
        ORDER BY p.created_at, p.id)
      FROM public.progress_entries p
      WHERE p.user_id = c.user_id AND p.entry_type = 'monthly'
        AND coalesce(p.origin_conversation_id, p.conversation_id) = c.id), '[]'::jsonb),
    'trialReports', coalesce((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('content', p.content, 'createdAt', p.created_at)
        ORDER BY p.created_at, p.id)
      FROM public.progress_entries p
      WHERE p.user_id = c.user_id AND p.entry_type = 'trial'
        AND coalesce(p.origin_conversation_id, p.conversation_id) = c.id), '[]'::jsonb)
  )
  FROM public.conversations c JOIN public.profiles p ON p.id = c.user_id
  WHERE c.id = p_conversation_id AND c.user_id = auth.uid() AND c.is_active IS TRUE
    AND p.room_deletion_requested_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.export_my_conversation(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.export_my_conversation(uuid) TO authenticated;
