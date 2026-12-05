-- 175: sign-in emails over the sending limit wait in a queue instead of failing.
--
-- Why: the mail provider takes about 200 letters a day, and we keep a smaller hourly rule of our own. A letter over
-- the rule used to fail with an error. Now `auth-email` asks `auth_email_try_send` for a slot. With no slot the letter
-- is stored here and a small job on the server (deploy/ru-server/auth-email-drain.py) sends it as soon as a slot opens.
--
-- Rules kept by these functions:
--  * a slot is counted in `auth_email_ledger`; the hourly and daily limits are passed in by the caller;
--  * letters keep their order: while young letters wait, new ones queue behind them (a waiting letter never gets
--    overtaken forever). If the oldest waiting letter is older than 3 hours the job is treated as stuck and new
--    letters may go out directly again;
--  * a queued letter holds an address and a sign-in link, so it is deleted right after sending and in any case after
--    24 hours (the links expire then anyway) or after 8 failed tries;
--  * no one but the service role can read or call any of this.
CREATE TABLE public.auth_email_ledger (
  id bigserial PRIMARY KEY,
  sent_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX auth_email_ledger_sent_at_idx ON public.auth_email_ledger (sent_at);

CREATE TABLE public.auth_email_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  mail jsonb NOT NULL CHECK (jsonb_typeof(mail) = 'object' AND mail ?& ARRAY['to', 'subject', 'text', 'html']),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  claimed_until timestamptz,
  last_error text
);
CREATE INDEX auth_email_queue_created_idx ON public.auth_email_queue (created_at);

ALTER TABLE public.auth_email_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_email_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_email_ledger, public.auth_email_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.auth_email_ledger, public.auth_email_queue TO service_role;
REVOKE ALL ON SEQUENCE public.auth_email_ledger_id_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SEQUENCE public.auth_email_ledger_id_seq TO service_role;

-- A slot for p_count letters (1 or 2) right now? True means the slots are taken and the caller sends at once.
CREATE OR REPLACE FUNCTION public.auth_email_try_send(p_count integer, p_hour_limit integer, p_day_limit integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_hour integer;
  v_day integer;
BEGIN
  IF p_count IS NULL OR p_count < 1 OR p_count > 2 OR p_hour_limit IS NULL OR p_hour_limit < 1
     OR p_day_limit IS NULL OR p_day_limit < 1 THEN
    RAISE EXCEPTION 'auth_email_bad_arguments';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('staysee_auth_email_budget'));
  DELETE FROM public.auth_email_ledger WHERE sent_at < v_now - interval '2 days';
  IF EXISTS (SELECT 1 FROM public.auth_email_queue WHERE created_at > v_now - interval '3 hours') THEN
    RETURN false;
  END IF;
  SELECT count(*) FILTER (WHERE sent_at > v_now - interval '1 hour'),
         count(*) FILTER (WHERE sent_at > v_now - interval '24 hours')
    INTO v_hour, v_day FROM public.auth_email_ledger;
  IF v_hour + p_count > p_hour_limit OR v_day + p_count > p_day_limit THEN
    RETURN false;
  END IF;
  INSERT INTO public.auth_email_ledger (sent_at) SELECT v_now FROM generate_series(1, p_count);
  RETURN true;
END $$;

-- Put one letter in the queue. A full queue (500) is an error: the caller then answers with a failure as before.
CREATE OR REPLACE FUNCTION public.auth_email_enqueue(p_mail jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('staysee_auth_email_budget'));
  IF (SELECT count(*) FROM public.auth_email_queue) >= 500 THEN RAISE EXCEPTION 'auth_email_queue_full'; END IF;
  INSERT INTO public.auth_email_queue (mail) VALUES (p_mail) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- The job takes the oldest due letters while slots are free. A taken letter is held for 5 minutes so a crashed run
-- cannot send it twice at once; the slot is counted when it is taken.
CREATE OR REPLACE FUNCTION public.auth_email_claim(p_hour_limit integer, p_day_limit integer, p_max integer DEFAULT 10)
RETURNS TABLE (queue_id uuid, mail_json jsonb) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_hour integer;
  v_day integer;
  v_taken integer := 0;
  r record;
BEGIN
  IF p_hour_limit IS NULL OR p_hour_limit < 1 OR p_day_limit IS NULL OR p_day_limit < 1
     OR p_max IS NULL OR p_max < 1 OR p_max > 50 THEN
    RAISE EXCEPTION 'auth_email_bad_arguments';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('staysee_auth_email_budget'));
  DELETE FROM public.auth_email_ledger WHERE sent_at < v_now - interval '2 days';
  DELETE FROM public.auth_email_queue WHERE created_at < v_now - interval '24 hours' OR attempts >= 8;
  SELECT count(*) FILTER (WHERE sent_at > v_now - interval '1 hour'),
         count(*) FILTER (WHERE sent_at > v_now - interval '24 hours')
    INTO v_hour, v_day FROM public.auth_email_ledger;
  FOR r IN
    SELECT q.id AS qid, q.mail AS qmail FROM public.auth_email_queue q
     WHERE q.next_attempt_at <= v_now AND (q.claimed_until IS NULL OR q.claimed_until < v_now)
     ORDER BY q.created_at FOR UPDATE SKIP LOCKED
  LOOP
    EXIT WHEN v_taken >= p_max OR v_hour >= p_hour_limit OR v_day >= p_day_limit;
    INSERT INTO public.auth_email_ledger (sent_at) VALUES (v_now);
    UPDATE public.auth_email_queue SET attempts = attempts + 1, claimed_until = v_now + interval '5 minutes'
     WHERE id = r.qid;
    v_hour := v_hour + 1; v_day := v_day + 1; v_taken := v_taken + 1;
    queue_id := r.qid; mail_json := r.qmail;
    RETURN NEXT;
  END LOOP;
END $$;

-- The job reports the result. Sent: the letter is deleted. Failed: it waits 5, 10, 15 ... minutes (at most 30).
CREATE OR REPLACE FUNCTION public.auth_email_done(p_id uuid, p_ok boolean, p_error text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_ok THEN
    DELETE FROM public.auth_email_queue WHERE id = p_id;
  ELSE
    UPDATE public.auth_email_queue
       SET claimed_until = NULL,
           last_error = left(coalesce(p_error, 'failed'), 80),
           next_attempt_at = clock_timestamp() + least(attempts, 6) * interval '5 minutes'
     WHERE id = p_id;
  END IF;
END $$;

-- Read-only picture for the owner's checks: how many wait and how old is the oldest. No addresses.
CREATE OR REPLACE FUNCTION public.auth_email_queue_status()
RETURNS TABLE (waiting integer, oldest_minutes integer, sent_last_hour integer, sent_last_day integer)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT (SELECT count(*)::integer FROM public.auth_email_queue),
         (SELECT coalesce(floor(extract(epoch FROM clock_timestamp() - min(created_at)) / 60), 0)::integer FROM public.auth_email_queue),
         (SELECT count(*)::integer FROM public.auth_email_ledger WHERE sent_at > clock_timestamp() - interval '1 hour'),
         (SELECT count(*)::integer FROM public.auth_email_ledger WHERE sent_at > clock_timestamp() - interval '24 hours');
$$;

REVOKE ALL ON FUNCTION public.auth_email_try_send(integer, integer, integer),
  public.auth_email_enqueue(jsonb), public.auth_email_claim(integer, integer, integer),
  public.auth_email_done(uuid, boolean, text), public.auth_email_queue_status()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_email_try_send(integer, integer, integer),
  public.auth_email_enqueue(jsonb), public.auth_email_claim(integer, integer, integer),
  public.auth_email_done(uuid, boolean, text), public.auth_email_queue_status()
  TO service_role;
