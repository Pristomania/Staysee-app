-- 119: brakes against programs (security check of 29.11.2026). Nothing is deleted or rewritten.

-- ── 1. Places for paid work that runs at the same moment ───────────────────────────────────────────────────
-- A reply, a voice request and the weekly look back write their cost after the money is spent, so requests sent
-- together all passed the limits. A person now holds one of a few places while such work runs.
CREATE TABLE public.paid_work_slots (
  slot_id    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind       text        NOT NULL CHECK (kind IN ('chat', 'voice', 'reflection')),
  expires_at timestamptz NOT NULL
);
CREATE INDEX paid_work_slots_person ON public.paid_work_slots (user_id, kind);
COMMENT ON TABLE public.paid_work_slots IS 'Paid work running right now, so that it cannot be started in a pile. No text.';
ALTER TABLE public.paid_work_slots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.paid_work_slots FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.paid_work_slots TO service_role;

CREATE FUNCTION public.claim_paid_work_slot(p_user_id uuid, p_kind text, p_max integer, p_ttl_seconds integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_slot uuid;
BEGIN
  IF p_user_id IS NULL OR p_max IS NULL OR p_max < 1 OR p_ttl_seconds IS NULL OR p_ttl_seconds < 1 OR p_ttl_seconds > 3600 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_slot_request';
  END IF;
  -- Requests of one person wait for each other here, so that two cannot take the last place.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('paid_work:' || p_user_id::text, 0));
  DELETE FROM public.paid_work_slots WHERE user_id = p_user_id AND expires_at <= pg_catalog.clock_timestamp();
  IF (SELECT count(*) FROM public.paid_work_slots WHERE user_id = p_user_id AND kind = p_kind) >= p_max THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.paid_work_slots (user_id, kind, expires_at)
  VALUES (p_user_id, p_kind, pg_catalog.clock_timestamp() + pg_catalog.make_interval(secs => p_ttl_seconds))
  RETURNING slot_id INTO v_slot;
  RETURN v_slot;
END;
$$;

CREATE FUNCTION public.release_paid_work_slot(p_slot_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM public.paid_work_slots WHERE slot_id = p_slot_id;
$$;

-- ── 2. A person's «Сообщить в поддержку» reaches the owner a limited number of times ───────────────────────
CREATE TABLE public.person_alerts (
  user_id uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind    text        NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind)
);
COMMENT ON TABLE public.person_alerts IS 'When a person last caused a message to the owner. No text.';
ALTER TABLE public.person_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.person_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.person_alerts TO service_role;

CREATE FUNCTION public.claim_person_alert(p_user_id uuid, p_kind text, p_window_seconds integer, p_all_per_hour integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_now timestamptz;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('person_alert:' || p_kind, 0));
  v_now := pg_catalog.clock_timestamp();
  IF EXISTS (SELECT 1 FROM public.person_alerts
             WHERE user_id = p_user_id AND kind = p_kind AND sent_at > v_now - pg_catalog.make_interval(secs => p_window_seconds)) THEN
    RETURN 'already';
  END IF;
  IF (SELECT count(*) FROM public.person_alerts WHERE kind = p_kind AND sent_at > v_now - interval '1 hour') >= p_all_per_hour THEN
    RETURN 'too_many';
  END IF;
  INSERT INTO public.person_alerts (user_id, kind, sent_at) VALUES (p_user_id, p_kind, v_now)
  ON CONFLICT (user_id, kind) DO UPDATE SET sent_at = excluded.sent_at;
  RETURN 'send';
END;
$$;

CREATE FUNCTION public.forget_person_alert(p_user_id uuid, p_kind text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM public.person_alerts WHERE user_id = p_user_id AND kind = p_kind;
$$;

REVOKE ALL ON FUNCTION public.claim_paid_work_slot(uuid, text, integer, integer), public.release_paid_work_slot(uuid),
  public.claim_person_alert(uuid, text, integer, integer), public.forget_person_alert(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_paid_work_slot(uuid, text, integer, integer), public.release_paid_work_slot(uuid),
  public.claim_person_alert(uuid, text, integer, integer), public.forget_person_alert(uuid, text) TO service_role;

-- ── 3. Rights nobody needs ─────────────────────────────────────────────────────────────────────────────────
-- Plans, costs and service records are written by the server only. The row rules already refused a person; without the
-- right itself a rule added by mistake opens nothing.
REVOKE INSERT, UPDATE, DELETE ON public.user_usage_tiers, public.ai_usage_logs, public.protocol_events,
  public.ai_reply_recovery_events, public.message_embeddings FROM authenticated;
-- A visitor who has not signed in writes nothing at all, and nobody empties a table or hangs something on it.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM authenticated;
-- New tables and counters start closed for the visitor.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;

-- A profile: the app only makes it (the number and the address). Its other fields (plan, deletion dates, memory
-- switches) are changed by the database's own functions.
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM authenticated;
-- The address column exists in the live database; a database built from these files alone has only the number.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
             WHERE attrelid = 'public.profiles'::pg_catalog.regclass AND attname = 'email' AND NOT attisdropped) THEN
    GRANT INSERT (id, email) ON public.profiles TO authenticated;
  ELSE
    GRANT INSERT (id) ON public.profiles TO authenticated;
  END IF;
END $$;

-- ── 4. The size of what a person can save ──────────────────────────────────────────────────────────────────
-- Far above anything the app writes (the longest saved message on 29.11.2026 had 7 260 signs). NOT VALID: rows that
-- are already there are not looked at.
ALTER TABLE public.messages ADD CONSTRAINT messages_content_size CHECK (char_length(content) <= 60000) NOT VALID;
ALTER TABLE public.user_memory ADD CONSTRAINT user_memory_content_size CHECK (char_length(content) <= 20000) NOT VALID;
ALTER TABLE public.progress_entries ADD CONSTRAINT progress_entries_content_size CHECK (char_length(content) <= 20000) NOT VALID;
ALTER TABLE public.memory_corrections ADD CONSTRAINT memory_corrections_text_size CHECK (
  char_length(correction_text) <= 5000 AND char_length(display_text) <= 5000 AND char_length(old_text) <= 5000
) NOT VALID;
ALTER TABLE public.conversations ADD CONSTRAINT conversations_text_size CHECK (
  char_length(title) <= 500 AND char_length(summary) <= 100000 AND char_length(conversation_summary) <= 100000
  AND octet_length(metadata::text) <= 100000
) NOT VALID;

-- ── 5. How many rows a person can add in a day ─────────────────────────────────────────────────────────────
-- An ordinary day is a few hundred. The server and the database itself are not counted.
CREATE TABLE public.person_write_days (
  user_id uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day     date    NOT NULL,
  written integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
COMMENT ON TABLE public.person_write_days IS 'How many rows a person added themselves in a day, against filling the disk. No text.';
ALTER TABLE public.person_write_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.person_write_days FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.person_write_days TO service_role;

CREATE FUNCTION public.limit_person_writes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_person uuid := auth.uid();
  v_today  date := (pg_catalog.now() AT TIME ZONE 'UTC')::date;
  v_written integer;
BEGIN
  IF v_person IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.person_write_days AS d (user_id, day, written) VALUES (v_person, v_today, 1)
  ON CONFLICT (user_id, day) DO UPDATE SET written = d.written + 1
  RETURNING d.written INTO v_written;
  IF v_written > 3000 THEN
    RAISE EXCEPTION USING ERRCODE = '54000', MESSAGE = 'daily_write_limit';
  END IF;
  IF v_written = 1 THEN
    DELETE FROM public.person_write_days WHERE user_id = v_person AND day < v_today - 7;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.limit_person_writes() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['messages', 'conversations', 'user_memory', 'progress_entries', 'memory_corrections'] LOOP
    EXECUTE pg_catalog.format('CREATE TRIGGER limit_person_writes BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.limit_person_writes()', t);
  END LOOP;
END $$;
