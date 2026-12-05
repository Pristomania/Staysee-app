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
 INSERT INTO public.conversation_safety_states(conversation_id,status,revision,signal_message_id,last_clarify_message_id,last_assessed_message_id,last_request_id)
 VALUES(t.conversation_id,status_value,expected+1,signal_id,clarify_id,assessed_id,p_request_id)
 ON CONFLICT(conversation_id) DO UPDATE SET status=EXCLUDED.status,revision=EXCLUDED.revision,
  signal_message_id=EXCLUDED.signal_message_id,last_clarify_message_id=EXCLUDED.last_clarify_message_id,
  last_assessed_message_id=EXCLUDED.last_assessed_message_id,last_request_id=EXCLUDED.last_request_id,updated_at=clock_timestamp();
 RETURN jsonb_build_object('turn','saved','safetyApplied',true);
END$$;
REVOKE ALL ON FUNCTION public.complete_chat_turn_with_safety(uuid,text,text,text,timestamptz,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.complete_chat_turn_with_safety(uuid,text,text,text,timestamptz,jsonb) TO service_role;

CREATE FUNCTION public.export_my_conversation_safety() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('conversationId',s.conversation_id,'status',s.status,'revision',s.revision,
  'signalMessageId',s.signal_message_id,'lastClarifyMessageId',s.last_clarify_message_id,'lastAssessedMessageId',s.last_assessed_message_id,'updatedAt',s.updated_at)
  ORDER BY s.conversation_id),'[]'::jsonb)
 FROM public.conversation_safety_states s JOIN public.conversations c ON c.id=s.conversation_id JOIN public.profiles p ON p.id=c.user_id
 WHERE c.user_id=auth.uid() AND c.is_active AND p.room_deletion_requested_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.export_my_conversation_safety() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.export_my_conversation_safety() TO authenticated;
NOTIFY pgrst,'reload schema';
