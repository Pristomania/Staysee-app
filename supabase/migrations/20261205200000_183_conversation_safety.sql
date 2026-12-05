-- Draft, feature OFF by default in code. Conversation-local bookkeeping only.
-- Does not enable the feature, change an account profile, memory or any payment.
CREATE TABLE public.conversation_safety_states(
 conversation_id uuid PRIMARY KEY REFERENCES public.conversations(id) ON DELETE CASCADE,
 status text NOT NULL CHECK(status IN ('normal','open')),
 revision bigint NOT NULL CHECK(revision>0),
 signal_message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
 last_clarify_message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
 last_assessed_message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
 last_request_id text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE public.conversation_safety_states IS 'Unresolved dialogue context, not a medical assessment. No text. Retained through memory-only clearing; cascades with conversation/account deletion.';
ALTER TABLE public.conversation_safety_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conversation_safety_states FROM PUBLIC,anon,authenticated,service_role;

-- The context builder already reads conversations.metadata. This protected bit
-- avoids a second state read on ordinary turns. It is not a client-write API.
CREATE FUNCTION public.protect_conversation_safety_hint() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' AND NEW.metadata->'conversationSafetyOpen' IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.metadata->'conversationSafetyOpen' IS NOT DISTINCT FROM OLD.metadata->'conversationSafetyOpen' THEN RETURN NEW; END IF;
 NEW.metadata:=(CASE WHEN jsonb_typeof(NEW.metadata)='object' THEN NEW.metadata ELSE '{}'::jsonb END)
  || jsonb_build_object('conversationSafetyOpen',EXISTS(SELECT 1 FROM public.conversation_safety_states s WHERE s.conversation_id=NEW.id AND s.status='open'));
 RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION public.protect_conversation_safety_hint() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER protect_conversation_safety_hint BEFORE INSERT OR UPDATE OF metadata ON public.conversations
FOR EACH ROW EXECUTE FUNCTION public.protect_conversation_safety_hint();

CREATE FUNCTION public.sync_conversation_safety_hint() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE conv uuid; opened boolean;
BEGIN
 IF TG_OP='DELETE' THEN conv:=OLD.conversation_id;opened:=false;
 ELSE conv:=NEW.conversation_id;opened:=NEW.status='open'; END IF;
 UPDATE public.conversations SET metadata=(CASE WHEN jsonb_typeof(metadata)='object' THEN metadata ELSE '{}'::jsonb END)
  || jsonb_build_object('conversationSafetyOpen',opened)
 WHERE id=conv AND metadata->'conversationSafetyOpen' IS DISTINCT FROM to_jsonb(opened);
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION public.sync_conversation_safety_hint() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER sync_conversation_safety_hint AFTER INSERT OR UPDATE OR DELETE ON public.conversation_safety_states
FOR EACH ROW EXECUTE FUNCTION public.sync_conversation_safety_hint();

CREATE FUNCTION public.load_conversation_safety_from_api(p_user_id uuid,p_conversation_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.conversation_safety_states%ROWTYPE; packet jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.conversations c JOIN public.profiles p ON p.id=c.user_id
  WHERE c.id=p_conversation_id AND c.user_id=p_user_id AND c.is_active AND p.room_deletion_requested_at IS NULL)
 THEN RAISE EXCEPTION 'conversation_unavailable'; END IF;
 SELECT * INTO s FROM public.conversation_safety_states WHERE conversation_id=p_conversation_id;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'role',CASE WHEN m.sender='user' THEN 'user' ELSE 'assistant' END,'content',m.content)
  ORDER BY m.created_at,m.id),'[]'::jsonb) INTO packet FROM public.messages m
 WHERE m.conversation_id=p_conversation_id AND (m.id=s.signal_message_id OR m.id IN
  (SELECT id FROM public.messages WHERE conversation_id=p_conversation_id ORDER BY created_at DESC,id DESC LIMIT 40));
 RETURN jsonb_build_object('state',jsonb_build_object('conversationId',p_conversation_id,'revision',coalesce(s.revision,0),
  'status',coalesce(s.status,'normal'),'signalMessageId',s.signal_message_id,'lastClarifyMessageId',s.last_clarify_message_id,
  'lastAssessedMessageId',s.last_assessed_message_id),'messages',packet);
END$$;
REVOKE ALL ON FUNCTION public.load_conversation_safety_from_api(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.load_conversation_safety_from_api(uuid,uuid) TO service_role;

-- Preserve the existing atomic pair saver. The new route uses this wrapper only
-- when the feature is explicitly enabled and a validated transition exists.
CREATE FUNCTION public.complete_chat_turn_with_safety(p_user_id uuid,p_request_id text,p_user_content text,p_ai_content text,
 p_sent_at timestamptz,p_safety jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.chat_turns%ROWTYPE; s public.conversation_safety_states%ROWTYPE; outcome text; current_id uuid;
 expected bigint; candidate jsonb; status_value text; signal_id uuid; clarify_id uuid; assessed_id uuid; raw_id text;
BEGIN
 -- Same lock order as the legacy saver: turn, conversation, then own state.
 SELECT * INTO t FROM public.chat_turns WHERE user_id=p_user_id AND request_id=p_request_id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('turn','missing','safetyApplied',false); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.conversations c JOIN public.profiles p ON p.id=c.user_id
  WHERE c.id=t.conversation_id AND c.user_id=p_user_id AND c.is_active AND p.room_deletion_requested_at IS NULL)
 THEN RAISE EXCEPTION 'conversation_unavailable'; END IF;
 IF t.state='answered' THEN RETURN jsonb_build_object('turn','saved','safetyApplied',false,'duplicate',true); END IF;
 outcome:=public.complete_chat_turn(p_user_id,p_request_id,p_user_content,p_ai_content,p_sent_at);
 IF outcome<>'saved' OR p_safety IS NULL THEN RETURN jsonb_build_object('turn',outcome,'safetyApplied',false); END IF;
 IF jsonb_typeof(p_safety)<>'object' OR p_safety->>'conversationId' IS DISTINCT FROM t.conversation_id::text
  OR jsonb_typeof(p_safety->'expectedRevision')<>'number' OR jsonb_typeof(p_safety->'state')<>'object'
 THEN RAISE EXCEPTION 'invalid_safety_transition'; END IF;
 expected:=(p_safety->>'expectedRevision')::bigint;candidate:=p_safety->'state';
 IF expected<0 OR candidate->>'conversationId' IS DISTINCT FROM t.conversation_id::text
  OR (candidate->>'revision')::bigint IS DISTINCT FROM expected+1 OR candidate->>'status' NOT IN ('normal','open')
 THEN RAISE EXCEPTION 'invalid_safety_transition'; END IF;
 SELECT id INTO current_id FROM public.messages WHERE conversation_id=t.conversation_id AND sender='user' AND client_message_id=p_request_id;
 IF current_id IS NULL THEN RAISE EXCEPTION 'missing_safety_source'; END IF;
 IF current_id IS DISTINCT FROM (SELECT id FROM public.messages WHERE conversation_id=t.conversation_id AND sender='user' ORDER BY created_at DESC,id DESC LIMIT 1)
 THEN RETURN jsonb_build_object('turn','saved','safetyApplied',false,'stale',true,'staleReason','newer_turn'); END IF;
 SELECT * INTO s FROM public.conversation_safety_states WHERE conversation_id=t.conversation_id FOR UPDATE;
 -- Roll back the pair as well. The newest turn is re-evaluated from a fresh
 -- snapshot before retry, never exposed with a decision from an old revision.
 IF coalesce(s.revision,0)<>expected THEN RAISE EXCEPTION 'stale_safety_revision'; END IF;
 status_value:=candidate->>'status';
 raw_id:=candidate->>'signalMessageId';signal_id:=CASE WHEN raw_id='@current' THEN current_id ELSE raw_id::uuid END;
 raw_id:=candidate->>'lastClarifyMessageId';clarify_id:=CASE WHEN raw_id='@current' THEN current_id ELSE raw_id::uuid END;
 raw_id:=candidate->>'lastAssessedMessageId';assessed_id:=CASE WHEN raw_id='@current' THEN current_id ELSE raw_id::uuid END;
 IF assessed_id IS DISTINCT FROM current_id OR (status_value='normal' AND (signal_id IS NOT NULL OR clarify_id IS NOT NULL))
  OR EXISTS(SELECT 1 FROM unnest(ARRAY[signal_id,clarify_id,assessed_id]) e(id) WHERE id IS NOT NULL AND NOT EXISTS
   (SELECT 1 FROM public.messages m WHERE m.id=e.id AND m.conversation_id=t.conversation_id AND m.sender='user'))
 THEN RAISE EXCEPTION 'invalid_safety_evidence'; END IF;
 -- A contact-bearing final reply can start a new episode after a clear. The
 -- server supplies this bit from the existing assistant-only contact detector.
 IF status_value='normal' AND p_safety->>'openFromAssistantContacts'='true' THEN
  status_value:='open';signal_id:=current_id;clarify_id:=NULL;
 END IF;
 INSERT INTO public.conversation_safety_states(conversation_id,status,revision,signal_message_id,last_clarify_message_id,last_assessed_message_id,last_request_id)
 VALUES(t.conversation_id,status_value,expected+1,signal_id,clarify_id,assessed_id,p_request_id)
 ON CONFLICT(conversation_id) DO UPDATE SET status=EXCLUDED.status,revision=EXCLUDED.revision,
  signal_message_id=EXCLUDED.signal_message_id,last_clarify_message_id=EXCLUDED.last_clarify_message_id,
  last_assessed_message_id=EXCLUDED.last_assessed_message_id,last_request_id=EXCLUDED.last_request_id,updated_at=clock_timestamp()
 WHERE public.conversation_safety_states.revision=expected;
 IF NOT FOUND THEN RAISE EXCEPTION 'stale_safety_revision'; END IF;
 RETURN jsonb_build_object('turn','saved','safetyApplied',true);
END$$;
REVOKE ALL ON FUNCTION public.complete_chat_turn_with_safety(uuid,text,text,text,timestamptz,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.complete_chat_turn_with_safety(uuid,text,text,text,timestamptz,jsonb) TO service_role;

-- A failed optional-state write must not discard an otherwise complete reply.
-- Keep the same owner/deletion guard, turn lock and idempotent legacy pair saver;
-- do not read or write safety metadata and do not reserve/refund quota here.
CREATE FUNCTION public.complete_chat_turn_preserving_safety(p_user_id uuid,p_request_id text,p_user_content text,p_ai_content text,p_sent_at timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.chat_turns%ROWTYPE; outcome text;
BEGIN
 SELECT * INTO t FROM public.chat_turns WHERE user_id=p_user_id AND request_id=p_request_id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('turn','missing'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.conversations c JOIN public.profiles p ON p.id=c.user_id
  WHERE c.id=t.conversation_id AND c.user_id=p_user_id AND c.is_active AND p.room_deletion_requested_at IS NULL)
 THEN RAISE EXCEPTION 'conversation_unavailable'; END IF;
 outcome:=public.complete_chat_turn(p_user_id,p_request_id,p_user_content,p_ai_content,p_sent_at);
 RETURN jsonb_build_object('turn',outcome,'safetyApplied',false);
END$$;
REVOKE ALL ON FUNCTION public.complete_chat_turn_preserving_safety(uuid,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.complete_chat_turn_preserving_safety(uuid,text,text,text,timestamptz) TO service_role;

-- No model or pre-save state read: opening is derived from the ready assistant
-- reply's contacts, then committed with its user/assistant pair. The source is
-- the paired user row, never an assistant text relabelled as user evidence.
CREATE FUNCTION public.complete_chat_turn_opening_safety(p_user_id uuid,p_request_id text,p_user_content text,p_ai_content text,p_sent_at timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.chat_turns%ROWTYPE; s public.conversation_safety_states%ROWTYPE; outcome text; current_id uuid; expected bigint;
BEGIN
 SELECT * INTO t FROM public.chat_turns WHERE user_id=p_user_id AND request_id=p_request_id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('turn','missing'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.conversations c JOIN public.profiles p ON p.id=c.user_id
  WHERE c.id=t.conversation_id AND c.user_id=p_user_id AND c.is_active AND p.room_deletion_requested_at IS NULL)
 THEN RAISE EXCEPTION 'conversation_unavailable'; END IF;
 IF t.state='answered' THEN RETURN jsonb_build_object('turn','saved','duplicate',true,'safetyApplied',false); END IF;
 outcome:=public.complete_chat_turn(p_user_id,p_request_id,p_user_content,p_ai_content,p_sent_at);
 IF outcome<>'saved' THEN RETURN jsonb_build_object('turn',outcome,'safetyApplied',false); END IF;
 SELECT id INTO current_id FROM public.messages WHERE conversation_id=t.conversation_id AND sender='user' AND client_message_id=p_request_id;
 IF current_id IS NULL THEN RAISE EXCEPTION 'missing_safety_source'; END IF;
 IF current_id IS DISTINCT FROM (SELECT id FROM public.messages WHERE conversation_id=t.conversation_id AND sender='user' ORDER BY created_at DESC,id DESC LIMIT 1)
 THEN RETURN jsonb_build_object('turn','saved','safetyApplied',false,'stale',true); END IF;
 SELECT * INTO s FROM public.conversation_safety_states WHERE conversation_id=t.conversation_id FOR UPDATE;
 IF s.status='open' THEN RETURN jsonb_build_object('turn','saved','safetyApplied',false); END IF;
 expected:=coalesce(s.revision,0);
 INSERT INTO public.conversation_safety_states(conversation_id,status,revision,signal_message_id,last_clarify_message_id,last_assessed_message_id,last_request_id)
 VALUES(t.conversation_id,'open',expected+1,current_id,NULL,current_id,p_request_id)
 ON CONFLICT(conversation_id) DO UPDATE SET status='open',revision=EXCLUDED.revision,signal_message_id=EXCLUDED.signal_message_id,
  last_clarify_message_id=NULL,last_assessed_message_id=EXCLUDED.last_assessed_message_id,last_request_id=EXCLUDED.last_request_id,updated_at=clock_timestamp()
 WHERE public.conversation_safety_states.status='normal' AND public.conversation_safety_states.revision=expected;
 IF NOT FOUND THEN RAISE EXCEPTION 'stale_safety_revision'; END IF;
 RETURN jsonb_build_object('turn','saved','safetyApplied',true);
END$$;
REVOKE ALL ON FUNCTION public.complete_chat_turn_opening_safety(uuid,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.complete_chat_turn_opening_safety(uuid,text,text,text,timestamptz) TO service_role;

CREATE FUNCTION public.export_my_conversation_safety() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('conversationId',s.conversation_id,'conversationTitle',coalesce(c.title,''),'status',s.status,'revision',s.revision,
  'signalMessageId',s.signal_message_id,'lastClarifyMessageId',s.last_clarify_message_id,'lastAssessedMessageId',s.last_assessed_message_id,'updatedAt',s.updated_at)
  ORDER BY s.conversation_id),'[]'::jsonb)
 FROM public.conversation_safety_states s JOIN public.conversations c ON c.id=s.conversation_id JOIN public.profiles p ON p.id=c.user_id
 WHERE c.user_id=auth.uid() AND c.is_active AND p.room_deletion_requested_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.export_my_conversation_safety() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.export_my_conversation_safety() TO authenticated;
-- Keep the existing RPC name/signature for staged deployments. A null ID is a
-- versioned capability envelope on this schema and NULL on the legacy schema.
CREATE OR REPLACE FUNCTION public.export_my_conversation(p_conversation_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_conversation_id IS NULL THEN
    RETURN jsonb_build_object('conversationSafetyVersion',1,'conversationSafety',
      CASE WHEN EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND p.room_deletion_requested_at IS NULL)
      THEN public.export_my_conversation_safety() ELSE NULL END);
  END IF;
  RETURN (
  SELECT pg_catalog.jsonb_build_object(
    'title', coalesce(c.title, ''),
    'conversationSafetyVersion',1,
    'conversationSafety',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'conversationId',s.conversation_id,'conversationTitle',coalesce(c.title,''),'status',s.status,'revision',s.revision,
      'signalMessageId',s.signal_message_id,'lastClarifyMessageId',s.last_clarify_message_id,
      'lastAssessedMessageId',s.last_assessed_message_id,'updatedAt',s.updated_at))
      FROM public.conversation_safety_states s WHERE s.conversation_id=c.id),'[]'::jsonb),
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
    AND p.room_deletion_requested_at IS NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.export_my_conversation(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.export_my_conversation(uuid) TO authenticated;
-- A saver with an unknown commit result leaves its reservation with the durable
-- turn. A later Stop must not remove it from abandoned-worker recovery. Keep
-- the existing eight-minute grace (the worker lifetime is less than seven).
CREATE OR REPLACE FUNCTION public.begin_chat_turn(p_user_id uuid, p_request_id text, p_conversation_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_state text; v_dead record;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('chat_turn:' || p_user_id::text, 0));
  FOR v_dead IN
    UPDATE public.chat_turns SET state = 'failed', finished_at = pg_catalog.now()
    WHERE user_id = p_user_id AND state IN ('answering', 'cancelled')
      AND started_at < pg_catalog.now() - interval '8 minutes'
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
    -- A retry before recovery must not discard an outstanding reservation.
    UPDATE public.chat_turns SET state = 'failed', finished_at = pg_catalog.now()
    WHERE user_id = p_user_id AND request_id = p_request_id
      AND from_pack IS NULL AND pictures = 0 AND file_request IS NULL;
    RETURN 'cancelled';
  END IF;
  INSERT INTO public.chat_turns (user_id, request_id, conversation_id) VALUES (p_user_id, p_request_id, p_conversation_id)
  ON CONFLICT (user_id, request_id) DO UPDATE SET conversation_id = excluded.conversation_id, state = 'answering',
    from_pack = NULL, file_request = NULL, pictures = 0, started_at = pg_catalog.now(), finished_at = NULL;
  RETURN 'new';
END;
$$;
REVOKE ALL ON FUNCTION public.begin_chat_turn(uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.begin_chat_turn(uuid,text,uuid) TO service_role;
NOTIFY pgrst,'reload schema';
