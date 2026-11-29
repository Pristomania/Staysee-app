-- 123: «Записки» belong to the person and to nothing else (owner's decision of 29.11.2026). They are tied to no
-- conversation: a conversation's lock or deletion does not touch them, and every plan reads them. The dynamics of a
-- conversation (weekly, monthly) stay with their conversation as before.

CREATE OR REPLACE FUNCTION public.preserve_progress_conversation_origin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Also for an older app that still names a conversation.
  IF NEW.entry_type IN ('note', 'shift', 'step', 'insight', 'tension') THEN
    NEW.conversation_id := NULL;
    NEW.origin_conversation_id := NULL;
    RETURN NEW;
  END IF;
  NEW.origin_conversation_id := CASE WHEN TG_OP = 'INSERT' THEN NEW.conversation_id
    ELSE coalesce(OLD.origin_conversation_id, OLD.conversation_id, NEW.conversation_id) END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.preserve_progress_conversation_origin() FROM PUBLIC, anon, authenticated, service_role;

-- The notes written so far (the trigger above clears both columns).
UPDATE public.progress_entries SET conversation_id = NULL, origin_conversation_id = NULL
WHERE entry_type IN ('note', 'shift', 'step', 'insight', 'tension')
  AND (conversation_id IS NOT NULL OR origin_conversation_id IS NOT NULL);

DROP POLICY archive_progress_read ON public.progress_entries;
CREATE POLICY archive_progress_read ON public.progress_entries AS RESTRICTIVE FOR SELECT TO authenticated
  USING (entry_type NOT IN ('weekly', 'monthly') OR public.has_my_paid_features());
