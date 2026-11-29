-- 122: «Итоги месяца» (premium): a look back over thirty days of one conversation, made by a button (the trial approved
-- by the owner on 28.11.2026). The server writes the text into progress_entries as 'monthly'. It quotes the person's
-- messages, so it goes with the conversation and is part of the file taken before a deletion. One per conversation in
-- thirty days; the runs are counted here, so deleting a summary does not buy another paid one.

ALTER TABLE public.progress_entries DROP CONSTRAINT progress_entries_entry_type_check;
ALTER TABLE public.progress_entries ADD CONSTRAINT progress_entries_entry_type_check
  CHECK (entry_type IN ('note', 'shift', 'step', 'weekly', 'insight', 'tension', 'monthly'));

-- Read only with paid features, like the weekly dynamics.
DROP POLICY archive_progress_read ON public.progress_entries;
CREATE POLICY archive_progress_read ON public.progress_entries AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.has_my_paid_features() OR
    (entry_type NOT IN ('weekly', 'monthly') AND ((origin_conversation_id IS NULL AND conversation_id IS NULL)
      OR public.can_read_my_conversation(coalesce(origin_conversation_id, conversation_id)))));

CREATE FUNCTION public.delete_month_summaries_for_conversation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.progress_entries
  WHERE user_id = OLD.user_id AND entry_type = 'monthly'
    AND (conversation_id = OLD.id OR origin_conversation_id = OLD.id);
  RETURN OLD;
END;
$$;
CREATE TRIGGER delete_month_summaries BEFORE DELETE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.delete_month_summaries_for_conversation();

CREATE TABLE public.month_summary_runs (
  run_id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id uuid        NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  state           text        NOT NULL DEFAULT 'running' CHECK (state IN ('running', 'done', 'failed')),
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz
);
CREATE INDEX month_summary_runs_conversation ON public.month_summary_runs (conversation_id, started_at DESC);
CREATE INDEX month_summary_runs_person ON public.month_summary_runs (user_id, started_at DESC);
COMMENT ON TABLE public.month_summary_runs IS 'When a month summary was asked for and how it ended. No text.';
ALTER TABLE public.month_summary_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.month_summary_runs FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.month_summary_runs TO service_role;

-- Where the month summary of a conversation stands: not_found, running, wait (with nextAt), too_many, failed, available.
-- A run that has not ended in ten minutes is dead: the function that makes it lives less than seven.
CREATE FUNCTION public.month_summary_state(p_user_id uuid, p_conversation_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_done timestamptz; v_last text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.conversations WHERE id = p_conversation_id AND user_id = p_user_id) THEN
    RETURN pg_catalog.jsonb_build_object('state', 'not_found');
  END IF;
  IF EXISTS (SELECT 1 FROM public.month_summary_runs WHERE conversation_id = p_conversation_id AND state = 'running'
             AND started_at > pg_catalog.now() - interval '10 minutes') THEN
    RETURN pg_catalog.jsonb_build_object('state', 'running');
  END IF;
  SELECT max(finished_at) INTO v_done FROM public.month_summary_runs
  WHERE conversation_id = p_conversation_id AND state = 'done';
  IF v_done > pg_catalog.now() - interval '30 days' THEN
    RETURN pg_catalog.jsonb_build_object('state', 'wait', 'nextAt', v_done + interval '30 days');
  END IF;
  -- Attempts that failed cost money too: three a day for a conversation, ten for a person.
  IF (SELECT count(*) FROM public.month_summary_runs WHERE conversation_id = p_conversation_id
        AND started_at > pg_catalog.now() - interval '24 hours') >= 3
     OR (SELECT count(*) FROM public.month_summary_runs WHERE user_id = p_user_id
        AND started_at > pg_catalog.now() - interval '24 hours') >= 10 THEN
    RETURN pg_catalog.jsonb_build_object('state', 'too_many');
  END IF;
  SELECT state INTO v_last FROM public.month_summary_runs
  WHERE conversation_id = p_conversation_id AND started_at > pg_catalog.now() - interval '24 hours'
  ORDER BY started_at DESC LIMIT 1;
  RETURN pg_catalog.jsonb_build_object('state', CASE WHEN v_last IN ('failed', 'running') THEN 'failed' ELSE 'available' END);
END;
$$;

CREATE FUNCTION public.claim_month_summary(p_user_id uuid, p_conversation_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_state jsonb; v_run uuid;
BEGIN
  -- Two requests of one person wait for each other here, so that only one starts.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('month_summary:' || p_user_id::text, 0));
  v_state := public.month_summary_state(p_user_id, p_conversation_id);
  IF v_state->>'state' NOT IN ('available', 'failed') THEN RETURN v_state; END IF;
  UPDATE public.month_summary_runs SET state = 'failed', finished_at = pg_catalog.now()
  WHERE conversation_id = p_conversation_id AND state = 'running';
  INSERT INTO public.month_summary_runs (user_id, conversation_id) VALUES (p_user_id, p_conversation_id)
  RETURNING run_id INTO v_run;
  RETURN pg_catalog.jsonb_build_object('state', 'claimed', 'runId', v_run);
END;
$$;

-- Saves the text and ends the run in one step. false: the run is gone (the conversation was deleted meanwhile).
CREATE FUNCTION public.finish_month_summary(p_run_id uuid, p_content text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid; v_conversation uuid;
BEGIN
  UPDATE public.month_summary_runs SET state = 'done', finished_at = pg_catalog.now()
  WHERE run_id = p_run_id AND state = 'running'
  RETURNING user_id, conversation_id INTO v_user, v_conversation;
  IF v_user IS NULL THEN RETURN false; END IF;
  INSERT INTO public.progress_entries (user_id, conversation_id, entry_type, content, entry_date)
  VALUES (v_user, v_conversation, 'monthly', pg_catalog.left(p_content, 20000),
          (pg_catalog.now() AT TIME ZONE 'Europe/Moscow')::date);
  RETURN true;
END;
$$;

CREATE FUNCTION public.fail_month_summary(p_run_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.month_summary_runs SET state = 'failed', finished_at = pg_catalog.now()
  WHERE run_id = p_run_id AND state = 'running';
$$;

REVOKE ALL ON FUNCTION public.delete_month_summaries_for_conversation() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.month_summary_state(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.claim_month_summary(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.finish_month_summary(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fail_month_summary(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.month_summary_state(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_month_summary(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_month_summary(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_month_summary(uuid) TO service_role;

-- A place for this paid work (migration 119).
ALTER TABLE public.paid_work_slots DROP CONSTRAINT paid_work_slots_kind_check;
ALTER TABLE public.paid_work_slots ADD CONSTRAINT paid_work_slots_kind_check
  CHECK (kind IN ('chat', 'voice', 'dictation', 'speech', 'reflection', 'attachment', 'month'));

-- 116 again, now with the month summaries, which go away together with the conversation.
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
        AND coalesce(p.origin_conversation_id, p.conversation_id) = c.id), '[]'::jsonb)
  )
  FROM public.conversations c JOIN public.profiles p ON p.id = c.user_id
  WHERE c.id = p_conversation_id AND c.user_id = auth.uid() AND c.is_active IS TRUE
    AND p.room_deletion_requested_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.export_my_conversation(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.export_my_conversation(uuid) TO authenticated;
