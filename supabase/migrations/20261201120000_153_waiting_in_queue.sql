-- 153: a message waits in the queue instead of being refused (owner's decision of 01.12.2026: up to three minutes). The
-- server learns how many wait before it, so that those far back ask rarely; the app can ask whether its message is still
-- being waited for, so that a dropped connection shows the queue and not a failure.

ALTER TABLE public.reply_queue
  ADD COLUMN request_id text CHECK (request_id IS NULL OR char_length(request_id) BETWEEN 8 AND 100);

-- As reply_place_take (migration 124, kept for the code released before), answering 0 when the place is taken and else
-- the position of the ticket in the queue, 1 being next.
CREATE FUNCTION public.reply_place_ask(p_ticket uuid, p_user_id uuid, p_priority integer, p_capacity integer, p_request_id text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_mine public.reply_queue; v_free integer; v_ahead integer;
BEGIN
  IF p_ticket IS NULL OR p_user_id IS NULL OR p_priority IS NULL OR p_priority NOT BETWEEN 1 AND 3
     OR p_capacity IS NULL OR p_capacity < 1 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_queue_request';
  END IF;
  -- One decision at a time, so that two cannot take the last place.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('reply_queue', 0));
  DELETE FROM public.reply_queue WHERE expires_at <= pg_catalog.clock_timestamp();
  INSERT INTO public.reply_queue AS q (ticket, user_id, priority, expires_at, request_id)
  VALUES (p_ticket, p_user_id, p_priority, pg_catalog.clock_timestamp() + interval '10 seconds', p_request_id)
  ON CONFLICT (ticket) DO UPDATE
    SET expires_at = CASE WHEN q.granted THEN q.expires_at ELSE excluded.expires_at END
  RETURNING * INTO v_mine;
  IF v_mine.granted THEN RETURN 0; END IF;
  SELECT count(*) INTO v_ahead FROM public.reply_queue
  WHERE NOT granted AND ticket <> p_ticket
    AND (priority > v_mine.priority
      OR (priority = v_mine.priority AND (asked_at, ticket) < (v_mine.asked_at, v_mine.ticket)));
  v_free := p_capacity - (SELECT count(*) FROM public.reply_queue WHERE granted);
  IF v_ahead >= v_free THEN RETURN v_ahead + 1; END IF;
  UPDATE public.reply_queue SET granted = true, expires_at = pg_catalog.clock_timestamp() + interval '200 seconds'
  WHERE ticket = p_ticket;
  RETURN 0;
END;
$$;

-- The person's message of this conversation that the server is still working on: waiting in the queue or being answered.
-- A turn whose worker has died is not named once its place in the queue has run out.
CREATE FUNCTION public.my_waiting_turn(p_conversation_id uuid)
RETURNS TABLE (request_id text, queued boolean) LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT t.request_id,
         EXISTS (SELECT 1 FROM public.reply_queue q
                 WHERE q.user_id = t.user_id AND q.request_id = t.request_id AND NOT q.granted
                   AND q.expires_at > pg_catalog.clock_timestamp())
  FROM public.chat_turns t
  WHERE t.user_id = auth.uid() AND t.conversation_id = p_conversation_id AND t.state = 'answering'
    AND t.started_at > pg_catalog.now() - interval '8 minutes'
    -- Just begun and not in the queue yet, or just answered and not saved yet.
    AND (t.started_at > pg_catalog.now() - interval '20 seconds'
      OR EXISTS (SELECT 1 FROM public.reply_queue q
                 WHERE q.user_id = t.user_id AND q.request_id = t.request_id AND q.expires_at > pg_catalog.clock_timestamp()))
  ORDER BY t.started_at DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.reply_place_ask(uuid, uuid, integer, integer, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.my_waiting_turn(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reply_place_ask(uuid, uuid, integer, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.my_waiting_turn(uuid) TO authenticated;
