-- 116: a person takes a conversation away as a file before deleting it (owner's decision of 29.11.2026), also when the
-- plan keeps it closed for reading. The file holds the messages, the memory facts of this conversation, and the facts
-- "about me" that were taken from it and go away together with it (the delete triggers of 034, 039 and 076).
-- Reading in the app stays closed: only this function passes the lock, and only for the owner.
CREATE FUNCTION public.export_my_conversation(p_conversation_id uuid) RETURNS jsonb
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
        WHERE e.user_id = i.user_id AND e.memory_key = i.memory_key AND e.conversation_id = c.id)), '[]'::jsonb)
  )
  FROM public.conversations c JOIN public.profiles p ON p.id = c.user_id
  WHERE c.id = p_conversation_id AND c.user_id = auth.uid() AND c.is_active IS TRUE
    AND p.room_deletion_requested_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.export_my_conversation(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.export_my_conversation(uuid) TO authenticated;
