-- 152: how many messages come in each minute (owner's decision of 01.12.2026: tell her when the app comes close to what it
-- can answer). Counted here because the turns may run in several workers. No person and no text: a minute and a number,
-- kept for a month, so that the busiest times can be looked up.

CREATE TABLE public.reply_load (
  minute   timestamptz PRIMARY KEY,
  messages integer     NOT NULL
);
COMMENT ON TABLE public.reply_load IS 'Messages that came to the reply queue in each minute. No person, no text; kept a month.';
ALTER TABLE public.reply_load ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reply_load FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.reply_load TO service_role;

-- Counts one message and answers how many have come in the current minute.
CREATE FUNCTION public.note_reply_message()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_minute timestamptz := pg_catalog.date_trunc('minute', pg_catalog.clock_timestamp()); v_messages integer;
BEGIN
  INSERT INTO public.reply_load AS l (minute, messages) VALUES (v_minute, 1)
  ON CONFLICT (minute) DO UPDATE SET messages = l.messages + 1
  RETURNING l.messages INTO v_messages;
  IF v_messages = 1 THEN
    DELETE FROM public.reply_load WHERE minute < v_minute - interval '31 days';
  END IF;
  RETURN v_messages;
END;
$$;

REVOKE ALL ON FUNCTION public.note_reply_message() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.note_reply_message() TO service_role;
