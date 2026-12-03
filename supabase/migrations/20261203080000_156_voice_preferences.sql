-- 156: the voice of Stacy a person chose (03.12.2026). The premium plan chooses among a few voices; the choice is kept here, one row a person.
-- Closed to people: only the function «voice» (service key) reads and writes it, and it checks the plan and the list of voices first
-- (the voices change in code, so the table holds a plain name and not a list). The row goes with the account.

CREATE TABLE public.voice_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  voice text NOT NULL CHECK (voice ~ '^[a-z_]{1,24}$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.voice_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.voice_preferences FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.voice_preferences TO service_role;
