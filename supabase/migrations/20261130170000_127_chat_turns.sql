-- 127: the server keeps each turn itself (owner's decision of 29.11.2026). The person's message and the reply are saved
-- before the answer leaves, so a lost connection loses nothing and a repeated send is not counted twice; a turn whose
-- worker died is given back; «стоп» (the premium plan) takes the turn back before the reply is saved.

CREATE TABLE public.chat_turns (
  user_id         uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id      text        NOT NULL CHECK (char_length(request_id) BETWEEN 8 AND 100),
  conversation_id uuid        NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  state           text        NOT NULL DEFAULT 'answering' CHECK (state IN ('answering', 'answered', 'failed', 'cancelled')),
  from_pack       boolean,
  file_request    uuid,
  pictures        integer     NOT NULL DEFAULT 0,
  -- Presses of «стоп»; kept when the same message is sent again, so that the day's limit holds.
  cancels         integer     NOT NULL DEFAULT 0,
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  PRIMARY KEY (user_id, request_id)
);
COMMENT ON TABLE public.chat_turns IS 'Where each sent message stands, so that it is answered and counted once. No text.';
ALTER TABLE public.chat_turns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_turns FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.chat_turns TO service_role;

-- 'new': answer it. 'answering': the same message is being answered. 'answered': its reply is saved already.
-- 'cancelled': «стоп» came before the message did.
-- Turns of the person that never ended (the worker died) are given back here, and old rows are removed.
CREATE FUNCTION public.begin_chat_turn(p_user_id uuid, p_request_id text, p_conversation_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_state text; v_dead record;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('chat_turn:' || p_user_id::text, 0));
  -- A worker lives less than seven minutes.
  FOR v_dead IN
    UPDATE public.chat_turns SET state = 'failed', finished_at = pg_catalog.now()
    WHERE user_id = p_user_id AND state = 'answering' AND started_at < pg_catalog.now() - interval '8 minutes'
    RETURNING from_pack, pictures, file_request
  LOOP
    IF v_dead.from_pack IS NOT NULL OR v_dead.pictures > 0 OR v_dead.file_request IS NOT NULL THEN
      PERFORM public.give_back_ai_turn(p_user_id, v_dead.from_pack, v_dead.pictures, v_dead.file_request);
    END IF;
  END LOOP;
  DELETE FROM public.chat_turns WHERE user_id = p_user_id AND started_at < pg_catalog.now() - interval '7 days';
  SELECT state INTO v_state FROM public.chat_turns WHERE user_id = p_user_id AND request_id = p_request_id;
  IF v_state IN ('answering', 'answered') THEN RETURN v_state; END IF;
  IF v_state = 'cancelled' THEN
    UPDATE public.chat_turns SET state = 'failed', finished_at = pg_catalog.now() WHERE user_id = p_user_id AND request_id = p_request_id;
    RETURN 'cancelled';
  END IF;
  INSERT INTO public.chat_turns (user_id, request_id, conversation_id) VALUES (p_user_id, p_request_id, p_conversation_id)
  ON CONFLICT (user_id, request_id) DO UPDATE SET conversation_id = excluded.conversation_id, state = 'answering',
    from_pack = NULL, file_request = NULL, pictures = 0, started_at = pg_catalog.now(), finished_at = NULL;
  RETURN 'new';
END;
$$;

-- What the turn has taken, so that a dead worker's turn can be given back.
CREATE FUNCTION public.note_chat_turn(p_user_id uuid, p_request_id text, p_from_pack boolean, p_pictures integer, p_file_request uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.chat_turns SET from_pack = p_from_pack, pictures = coalesce(p_pictures, 0), file_request = p_file_request
  WHERE user_id = p_user_id AND request_id = p_request_id AND state = 'answering';
$$;

-- Saves the pair and ends the turn in one step. 'cancelled': the person pressed «стоп», nothing is saved.
-- 'missing': there is no such turn (the conversation was deleted meanwhile).
CREATE FUNCTION public.complete_chat_turn(p_user_id uuid, p_request_id text, p_user_content text, p_ai_content text, p_sent_at timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_turn public.chat_turns%ROWTYPE;
BEGIN
  SELECT * INTO v_turn FROM public.chat_turns WHERE user_id = p_user_id AND request_id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;
  IF v_turn.state = 'cancelled' THEN RETURN 'cancelled'; END IF;
  IF v_turn.state = 'answered' THEN RETURN 'saved'; END IF;
  -- The same rows the app writes (migration 023): its own saving finds them and adds nothing.
  INSERT INTO public.messages (conversation_id, sender, content, client_message_id, created_at)
  VALUES (v_turn.conversation_id, 'user', p_user_content, p_request_id,
          least(coalesce(p_sent_at, pg_catalog.clock_timestamp()), pg_catalog.clock_timestamp()))
  ON CONFLICT (conversation_id, client_message_id, sender) WHERE client_message_id IS NOT NULL DO NOTHING;
  INSERT INTO public.messages (conversation_id, sender, content, client_message_id, created_at)
  VALUES (v_turn.conversation_id, 'ai', p_ai_content, p_request_id, pg_catalog.clock_timestamp())
  ON CONFLICT (conversation_id, client_message_id, sender) WHERE client_message_id IS NOT NULL DO NOTHING;
  -- Production's messages also name their role and their owner; the schema built from these files does not
  -- (migration 025).
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'messages' AND column_name = 'role') THEN
    EXECUTE 'UPDATE public.messages SET role = CASE sender WHEN ''ai'' THEN ''assistant'' ELSE ''user'' END WHERE conversation_id = $1 AND client_message_id = $2'
      USING v_turn.conversation_id, p_request_id;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'messages' AND column_name = 'user_id') THEN
    EXECUTE 'UPDATE public.messages SET user_id = $1 WHERE conversation_id = $2 AND client_message_id = $3 AND user_id IS NULL'
      USING p_user_id, v_turn.conversation_id, p_request_id;
  END IF;
  UPDATE public.conversations SET last_message_at = pg_catalog.clock_timestamp()
  WHERE id = v_turn.conversation_id AND user_id = p_user_id;
  UPDATE public.chat_turns SET state = 'answered', finished_at = pg_catalog.now()
  WHERE user_id = p_user_id AND request_id = p_request_id;
  RETURN 'saved';
END;
$$;

CREATE FUNCTION public.fail_chat_turn(p_user_id uuid, p_request_id text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.chat_turns SET state = 'failed', finished_at = pg_catalog.now()
  WHERE user_id = p_user_id AND request_id = p_request_id AND state IN ('answering', 'cancelled');
$$;

-- «стоп». 'cancelled': the reply will not be saved or shown and the message is given back by the worker, or the
-- message will not be answered at all when it has not arrived yet. 'too_late': the reply is saved already. 'too_many':
-- twenty a day (each may cost money). 'unknown': not a conversation of the person.
CREATE FUNCTION public.cancel_chat_turn(p_user_id uuid, p_request_id text, p_conversation_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_state text;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('chat_turn:' || p_user_id::text, 0));
  SELECT state INTO v_state FROM public.chat_turns WHERE user_id = p_user_id AND request_id = p_request_id FOR UPDATE;
  IF v_state IS NULL AND NOT EXISTS (SELECT 1 FROM public.conversations WHERE id = p_conversation_id AND user_id = p_user_id) THEN
    RETURN 'unknown';
  END IF;
  IF v_state = 'answered' THEN RETURN 'too_late'; END IF;
  IF v_state IN ('failed', 'cancelled') THEN RETURN 'cancelled'; END IF;
  IF (SELECT coalesce(sum(cancels), 0) FROM public.chat_turns WHERE user_id = p_user_id
      AND started_at > pg_catalog.now() - interval '24 hours') >= 20 THEN
    RETURN 'too_many';
  END IF;
  INSERT INTO public.chat_turns AS t (user_id, request_id, conversation_id, state, cancels)
  VALUES (p_user_id, p_request_id, p_conversation_id, 'cancelled', 1)
  ON CONFLICT (user_id, request_id) DO UPDATE SET state = 'cancelled', cancels = t.cancels + 1;
  RETURN 'cancelled';
END;
$$;

REVOKE ALL ON FUNCTION public.begin_chat_turn(uuid, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.note_chat_turn(uuid, text, boolean, integer, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.complete_chat_turn(uuid, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fail_chat_turn(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.cancel_chat_turn(uuid, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.begin_chat_turn(uuid, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.note_chat_turn(uuid, text, boolean, integer, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_chat_turn(uuid, text, text, text, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_chat_turn(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_chat_turn(uuid, text, uuid) TO service_role;
