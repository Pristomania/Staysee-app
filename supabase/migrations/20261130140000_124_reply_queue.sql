-- 124: the queue for replies at the busiest moments (owner's decision of 29.11.2026): premium first, then basic, free
-- last; inside one priority, whoever asked first. The chat asks again and again under one ticket until it is let in
-- (supabase/functions/_shared/replyQueue.ts). A waiting row that stops asking dies in ten seconds; a row that was let in
-- dies in two hundred, longer than a reply takes.

CREATE TABLE public.reply_queue (
  ticket     uuid        PRIMARY KEY,
  user_id    uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  priority   smallint    NOT NULL CHECK (priority BETWEEN 1 AND 3),
  asked_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
  granted    boolean     NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL
);
COMMENT ON TABLE public.reply_queue IS 'Who is waiting for a reply or being answered right now. No text; a row lives seconds.';
ALTER TABLE public.reply_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reply_queue FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.reply_queue TO service_role;

-- true: this ticket may ask the model now. false: not yet, ask again.
CREATE FUNCTION public.reply_place_take(p_ticket uuid, p_user_id uuid, p_priority integer, p_capacity integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_mine public.reply_queue; v_free integer; v_ahead integer;
BEGIN
  IF p_ticket IS NULL OR p_user_id IS NULL OR p_priority IS NULL OR p_priority NOT BETWEEN 1 AND 3
     OR p_capacity IS NULL OR p_capacity < 1 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_queue_request';
  END IF;
  -- One decision at a time, so that two cannot take the last place.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('reply_queue', 0));
  DELETE FROM public.reply_queue WHERE expires_at <= pg_catalog.clock_timestamp();
  INSERT INTO public.reply_queue AS q (ticket, user_id, priority, expires_at)
  VALUES (p_ticket, p_user_id, p_priority, pg_catalog.clock_timestamp() + interval '10 seconds')
  ON CONFLICT (ticket) DO UPDATE
    SET expires_at = CASE WHEN q.granted THEN q.expires_at ELSE excluded.expires_at END
  RETURNING * INTO v_mine;
  IF v_mine.granted THEN RETURN true; END IF;
  v_free := p_capacity - (SELECT count(*) FROM public.reply_queue WHERE granted);
  IF v_free <= 0 THEN RETURN false; END IF;
  SELECT count(*) INTO v_ahead FROM public.reply_queue
  WHERE NOT granted AND ticket <> p_ticket
    AND (priority > v_mine.priority
      OR (priority = v_mine.priority AND (asked_at, ticket) < (v_mine.asked_at, v_mine.ticket)));
  IF v_ahead >= v_free THEN RETURN false; END IF;
  UPDATE public.reply_queue SET granted = true, expires_at = pg_catalog.clock_timestamp() + interval '200 seconds'
  WHERE ticket = p_ticket;
  RETURN true;
END;
$$;

CREATE FUNCTION public.reply_place_leave(p_ticket uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM public.reply_queue WHERE ticket = p_ticket;
$$;

REVOKE ALL ON FUNCTION public.reply_place_take(uuid, uuid, integer, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.reply_place_leave(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reply_place_take(uuid, uuid, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.reply_place_leave(uuid) TO service_role;
