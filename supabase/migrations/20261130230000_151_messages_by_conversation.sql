-- 151: messages are found by their conversation, conversations by their owner (30.11.2026).
-- Migrations 002 and 003 made indexes for this, but the live database has none of them (the dump of the move had none
-- either), so every look into one conversation read all messages, asking the access rule for each: the list's previews
-- took half a second with under three thousand messages. The two large tables also called the access rule for every
-- row; they now ask for the readable conversations once.

CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON public.messages (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_conversations_user_active ON public.conversations (user_id, is_active);

-- The previews of the list: the access rule is asked once for a conversation, not once for each of its messages, and the
-- newest line is taken from the index. What is shown and to whom is as in migration 103.
CREATE OR REPLACE FUNCTION public.load_conversation_last_messages(p_conversation_ids uuid[]) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(pg_catalog.jsonb_object_agg(readable.id, newest.content), '{}'::jsonb)
 FROM (
   SELECT asked.id FROM (SELECT DISTINCT unnest(p_conversation_ids) AS id) asked
   WHERE public.can_read_my_conversation(asked.id)
 ) readable
 CROSS JOIN LATERAL (
   SELECT m.content FROM public.messages m WHERE m.conversation_id = readable.id ORDER BY m.created_at DESC LIMIT 1
 ) newest;
$$;

REVOKE ALL ON FUNCTION public.load_conversation_last_messages(uuid[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.load_conversation_last_messages(uuid[]) TO authenticated;

-- The readable conversations of the signed-in person, to be asked once for a whole query. The rule itself is the one of
-- migration 103 (conversation_allowed_for).
CREATE OR REPLACE FUNCTION public.my_readable_conversation_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT c.id FROM public.conversations c WHERE c.user_id = auth.uid() AND public.conversation_allowed_for(auth.uid(), c.id);
$$;
REVOKE ALL ON FUNCTION public.my_readable_conversation_ids() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_readable_conversation_ids() TO authenticated;

-- The two large tables ask that list instead of calling the rule for every row. What a new row must satisfy stays.
ALTER POLICY archive_messages_access ON public.messages
 USING (conversation_id IN (SELECT public.my_readable_conversation_ids()))
 WITH CHECK (public.can_read_my_conversation(conversation_id));
ALTER POLICY archive_embedding_read ON public.message_embeddings
 USING (conversation_id IN (SELECT public.my_readable_conversation_ids()));
