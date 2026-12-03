-- 157: the voice of Stacy belongs to a conversation, not to a person (owner, 03.12.2026: every conversation can have its own voice).
-- The premium plan is asked at the first «Слушать» in a conversation; «Отложить» keeps the main voice. A row appears only after that.
-- Closed to people: only the function «voice» (service key) reads and writes it, after checking the plan, the list of voices and that the
-- conversation is the person's own. The row goes with the conversation (and with the account). It replaces the per-person table of 156,
-- which no real choice was ever kept in.

CREATE TABLE public.conversation_voices (
  conversation_id uuid PRIMARY KEY REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  voice text NOT NULL CHECK (voice ~ '^[a-z_]{1,24}$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX conversation_voices_user_id_idx ON public.conversation_voices (user_id);

ALTER TABLE public.conversation_voices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conversation_voices FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.conversation_voices TO service_role;

DROP TABLE public.voice_preferences;
