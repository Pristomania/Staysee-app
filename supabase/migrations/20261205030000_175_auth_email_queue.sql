-- 175: sign-in emails over the sending limit wait in a queue instead of failing.
--
-- Why: the mail provider takes about 200 letters a day, and we keep a smaller hourly rule of our own. A letter over
-- the rule used to fail with an error. Now `auth-email` asks `auth_email_try_send` for a slot. With no slot the letter
-- is stored here and a small job on the server (deploy/ru-server/auth-email-drain.py) sends it as soon as a slot opens.
--
-- Rules kept by these functions:
--  * the limits live in ONE place, `auth_email_settings` (the function and the server job both read it);
--  * a slot is counted in `auth_email_ledger`;
--  * letters keep their order: while young letters wait, new ones queue behind them (a waiting letter never gets
--    overtaken forever). If the oldest waiting letter is older than 3 hours the job is treated as stuck and new
--    letters may go out directly again;
--  * a queued letter holds an address and a sign-in link, so it is deleted right after sending and in any case after
--    24 hours (the links expire then anyway) or after 8 failed tries;
--  * a sign-in letter that never went out (24 hours or 8 failed tries) leaves a service notice: only the address and
--    the kind of letter are kept, the link is gone. The job sends "this letter did not go, please try again" and
--    deletes the notice (also after 24 hours or 3 failed tries). Notices have their own cap per hour;
--  * `auth_email_delay_hint` is the only thing the browser may call: it answers with minutes only, never with
--    addresses or counts, so the screen can say "the letter is delayed by about N minutes";
--  * no one but the service role can read the tables or call the other functions.
CREATE TABLE public.auth_email_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  hourly_limit integer NOT NULL DEFAULT 30 CHECK (hourly_limit BETWEEN 1 AND 100000),
  daily_limit integer NOT NULL DEFAULT 150 CHECK (daily_limit BETWEEN 1 AND 100000),
  notice_hourly_limit integer NOT NULL DEFAULT 20 CHECK (notice_hourly_limit BETWEEN 1 AND 100000)
);
INSERT INTO public.auth_email_settings DEFAULT VALUES;

CREATE TABLE public.auth_email_ledger (
  id bigserial PRIMARY KEY,
  sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  is_notice boolean NOT NULL DEFAULT false
);
CREATE INDEX auth_email_ledger_sent_at_idx ON public.auth_email_ledger (sent_at);

CREATE TABLE public.auth_email_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  mail jsonb NOT NULL CHECK (jsonb_typeof(mail) = 'object' AND mail ?& ARRAY['to', 'subject', 'text', 'html']),
  kind text NOT NULL DEFAULT 'other'
    CHECK (kind IN ('signup', 'recovery', 'magiclink', 'email_change', 'reauthentication', 'security', 'room_deleted', 'other')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  claimed_until timestamptz,
  last_error text
);
CREATE INDEX auth_email_queue_created_idx ON public.auth_email_queue (created_at);

CREATE TABLE public.auth_email_notice (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  address text NOT NULL CHECK (length(address) BETWEEN 3 AND 254),
  kind text NOT NULL CHECK (kind IN ('signup', 'recovery', 'magiclink', 'email_change', 'reauthentication')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  claimed_until timestamptz
);
CREATE INDEX auth_email_notice_created_idx ON public.auth_email_notice (created_at);

ALTER TABLE public.auth_email_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_email_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_email_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_email_notice ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_email_settings, public.auth_email_ledger, public.auth_email_queue, public.auth_email_notice
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON TABLE public.auth_email_settings TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.auth_email_ledger, public.auth_email_queue, public.auth_email_notice TO service_role;
REVOKE ALL ON SEQUENCE public.auth_email_ledger_id_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SEQUENCE public.auth_email_ledger_id_seq TO service_role;

-- Inside only (not granted to anyone): the limits, with a safe fallback if the row is ever missing.
CREATE OR REPLACE FUNCTION public.auth_email_limits(OUT hourly_limit integer, OUT daily_limit integer, OUT notice_hourly_limit integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  SELECT s.hourly_limit, s.daily_limit, s.notice_hourly_limit INTO hourly_limit, daily_limit, notice_hourly_limit
    FROM public.auth_email_settings s;
  IF NOT FOUND THEN hourly_limit := 30; daily_limit := 150; notice_hourly_limit := 20; END IF;
END $$;

-- Inside only: minutes until the p_waiting-th waiting letter gets a slot in this window (0 = a slot is free now).
CREATE OR REPLACE FUNCTION public.auth_email_eta(p_window interval, p_limit integer, p_waiting integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_used integer;
  v_free integer;
  v_beyond integer;
  v_at timestamptz;
BEGIN
  SELECT count(*) INTO v_used FROM public.auth_email_ledger WHERE sent_at > v_now - p_window;
  v_free := greatest(p_limit - v_used, 0);
  IF p_waiting <= v_free THEN RETURN 0; END IF;
  v_beyond := p_waiting - v_free;
  IF v_beyond <= v_used THEN
    -- The slot of the v_beyond-th oldest counted letter opens when that letter leaves the window.
    SELECT sent_at INTO v_at FROM public.auth_email_ledger WHERE sent_at > v_now - p_window
      ORDER BY sent_at OFFSET v_beyond - 1 LIMIT 1;
    RETURN greatest(ceil(extract(epoch FROM v_at + p_window - v_now) / 60)::integer, 0);
  END IF;
  -- A flood: the whole window must pass, then the rest goes out `limit` letters per window.
  RETURN (ceil(extract(epoch FROM p_window) / 60)::integer) * (1 + ceil((v_beyond - v_used)::numeric / p_limit)::integer);
END $$;

-- A slot for p_count letters (1 or 2) right now? True means the slots are taken and the caller sends at once.
CREATE OR REPLACE FUNCTION public.auth_email_try_send(p_count integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_limits record;
  v_hour integer;
  v_day integer;
BEGIN
  IF p_count IS NULL OR p_count < 1 OR p_count > 2 THEN
    RAISE EXCEPTION 'auth_email_bad_arguments';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('staysee_auth_email_budget'));
  SELECT * INTO v_limits FROM public.auth_email_limits();
  DELETE FROM public.auth_email_ledger WHERE sent_at < v_now - interval '2 days';
  IF EXISTS (SELECT 1 FROM public.auth_email_queue WHERE created_at > v_now - interval '3 hours') THEN
    RETURN false;
  END IF;
  SELECT count(*) FILTER (WHERE sent_at > v_now - interval '1 hour'),
         count(*) FILTER (WHERE sent_at > v_now - interval '24 hours')
    INTO v_hour, v_day FROM public.auth_email_ledger;
  IF v_hour + p_count > v_limits.hourly_limit OR v_day + p_count > v_limits.daily_limit THEN
    RETURN false;
  END IF;
  INSERT INTO public.auth_email_ledger (sent_at) SELECT v_now FROM generate_series(1, p_count);
  RETURN true;
END $$;

-- Put one letter in the queue. A full queue (500) is an error: the caller then answers with a failure as before.
-- p_kind says what the letter is (for the service notice if it never goes out); anything unknown is 'other'.
CREATE OR REPLACE FUNCTION public.auth_email_enqueue(p_mail jsonb, p_kind text DEFAULT 'other')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_id uuid;
  v_kind text := CASE WHEN p_kind IN ('signup', 'recovery', 'magiclink', 'email_change', 'reauthentication', 'security', 'room_deleted')
                      THEN p_kind ELSE 'other' END;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('staysee_auth_email_budget'));
  IF (SELECT count(*) FROM public.auth_email_queue) >= 500 THEN RAISE EXCEPTION 'auth_email_queue_full'; END IF;
  INSERT INTO public.auth_email_queue (mail, kind) VALUES (p_mail, v_kind) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- The job takes the oldest due letters while slots are free. A taken letter is held for 5 minutes so a crashed run
-- cannot send it twice at once; the slot is counted when it is taken. Letters that ran out of time or tries are
-- removed here and, for sign-in letters, turned into a service notice (address and kind only).
CREATE OR REPLACE FUNCTION public.auth_email_claim(p_max integer DEFAULT 10)
RETURNS TABLE (queue_id uuid, mail_json jsonb) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_limits record;
  v_hour integer;
  v_day integer;
  v_taken integer := 0;
  r record;
BEGIN
  IF p_max IS NULL OR p_max < 1 OR p_max > 50 THEN
    RAISE EXCEPTION 'auth_email_bad_arguments';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('staysee_auth_email_budget'));
  SELECT * INTO v_limits FROM public.auth_email_limits();
  DELETE FROM public.auth_email_ledger WHERE sent_at < v_now - interval '2 days';
  WITH gone AS (
    DELETE FROM public.auth_email_queue
     WHERE (created_at < v_now - interval '24 hours' OR attempts >= 8)
       AND (claimed_until IS NULL OR claimed_until < v_now)
    RETURNING mail ->> 'to' AS addr, kind
  )
  INSERT INTO public.auth_email_notice (address, kind)
  SELECT DISTINCT g.addr, g.kind FROM gone g
   WHERE g.kind IN ('signup', 'recovery', 'magiclink', 'email_change', 'reauthentication')
     AND g.addr IS NOT NULL AND length(g.addr) BETWEEN 3 AND 254
     AND NOT EXISTS (SELECT 1 FROM public.auth_email_notice n WHERE n.address = g.addr AND n.kind = g.kind);
  SELECT count(*) FILTER (WHERE sent_at > v_now - interval '1 hour'),
         count(*) FILTER (WHERE sent_at > v_now - interval '24 hours')
    INTO v_hour, v_day FROM public.auth_email_ledger;
  FOR r IN
    SELECT q.id AS qid, q.mail AS qmail FROM public.auth_email_queue q
     WHERE q.next_attempt_at <= v_now AND (q.claimed_until IS NULL OR q.claimed_until < v_now)
     ORDER BY q.created_at FOR UPDATE SKIP LOCKED
  LOOP
    EXIT WHEN v_taken >= p_max OR v_hour >= v_limits.hourly_limit OR v_day >= v_limits.daily_limit;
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

-- Service notices ("that letter did not go, please try again"). They have their own cap per hour so a flood of failed
-- letters cannot flood the mail provider, and they are counted in the same ledger.
CREATE OR REPLACE FUNCTION public.auth_email_claim_notices(p_max integer DEFAULT 5)
RETURNS TABLE (notice_id uuid, address text, kind text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_limits record;
  v_notices integer;
  v_taken integer := 0;
  r record;
BEGIN
  IF p_max IS NULL OR p_max < 1 OR p_max > 20 THEN
    RAISE EXCEPTION 'auth_email_bad_arguments';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('staysee_auth_email_budget'));
  SELECT * INTO v_limits FROM public.auth_email_limits();
  DELETE FROM public.auth_email_notice
   WHERE (created_at < v_now - interval '24 hours' OR attempts >= 3) AND (claimed_until IS NULL OR claimed_until < v_now);
  SELECT count(*) INTO v_notices FROM public.auth_email_ledger WHERE is_notice AND sent_at > v_now - interval '1 hour';
  FOR r IN
    SELECT n.id AS nid, n.address AS naddr, n.kind AS nkind FROM public.auth_email_notice n
     WHERE n.next_attempt_at <= v_now AND (n.claimed_until IS NULL OR n.claimed_until < v_now)
     ORDER BY n.created_at FOR UPDATE SKIP LOCKED
  LOOP
    EXIT WHEN v_taken >= p_max OR v_notices >= v_limits.notice_hourly_limit;
    INSERT INTO public.auth_email_ledger (sent_at, is_notice) VALUES (v_now, true);
    UPDATE public.auth_email_notice SET attempts = attempts + 1, claimed_until = v_now + interval '5 minutes' WHERE id = r.nid;
    v_notices := v_notices + 1; v_taken := v_taken + 1;
    notice_id := r.nid; address := r.naddr; kind := r.nkind;
    RETURN NEXT;
  END LOOP;
END $$;

-- Sent: the notice (and with it the address) is deleted. Failed: it waits 10, 20 minutes, then it is given up.
CREATE OR REPLACE FUNCTION public.auth_email_notice_done(p_id uuid, p_ok boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_ok THEN
    DELETE FROM public.auth_email_notice WHERE id = p_id;
  ELSE
    UPDATE public.auth_email_notice
       SET claimed_until = NULL, next_attempt_at = clock_timestamp() + least(attempts, 6) * interval '10 minutes'
     WHERE id = p_id;
  END IF;
END $$;

-- Read-only picture for the owner's checks: how many wait and how old is the oldest. No addresses.
CREATE OR REPLACE FUNCTION public.auth_email_queue_status()
RETURNS TABLE (waiting integer, oldest_minutes integer, sent_last_hour integer, sent_last_day integer, notices_waiting integer)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT (SELECT count(*)::integer FROM public.auth_email_queue),
         (SELECT coalesce(floor(extract(epoch FROM clock_timestamp() - min(created_at)) / 60), 0)::integer FROM public.auth_email_queue),
         (SELECT count(*)::integer FROM public.auth_email_ledger WHERE sent_at > clock_timestamp() - interval '1 hour'),
         (SELECT count(*)::integer FROM public.auth_email_ledger WHERE sent_at > clock_timestamp() - interval '24 hours'),
         (SELECT count(*)::integer FROM public.auth_email_notice);
$$;

-- For the screen after "register" / "forgot password": 0 = no delay; otherwise about how many minutes the last waiting
-- letter will wait. The answer is the same for everyone and holds no address, no count and no sign of any account.
CREATE OR REPLACE FUNCTION public.auth_email_delay_hint()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_waiting integer;
  v_limits record;
  v_minutes integer;
BEGIN
  SELECT count(*) INTO v_waiting FROM public.auth_email_queue WHERE created_at > clock_timestamp() - interval '24 hours';
  IF v_waiting = 0 THEN RETURN 0; END IF;
  SELECT * INTO v_limits FROM public.auth_email_limits();
  v_minutes := greatest(public.auth_email_eta(interval '1 hour', v_limits.hourly_limit, v_waiting),
                        public.auth_email_eta(interval '24 hours', v_limits.daily_limit, v_waiting));
  -- The job runs once a minute: a letter never goes out sooner than the next minute.
  RETURN least(greatest(v_minutes, 0) + 1, 1440);
END $$;

REVOKE ALL ON FUNCTION public.auth_email_limits(), public.auth_email_eta(interval, integer, integer),
  public.auth_email_try_send(integer), public.auth_email_enqueue(jsonb, text), public.auth_email_claim(integer),
  public.auth_email_done(uuid, boolean, text), public.auth_email_claim_notices(integer), public.auth_email_notice_done(uuid, boolean),
  public.auth_email_queue_status(), public.auth_email_delay_hint()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_email_try_send(integer), public.auth_email_enqueue(jsonb, text), public.auth_email_claim(integer),
  public.auth_email_done(uuid, boolean, text), public.auth_email_claim_notices(integer), public.auth_email_notice_done(uuid, boolean),
  public.auth_email_queue_status(), public.auth_email_delay_hint()
  TO service_role;
GRANT EXECUTE ON FUNCTION public.auth_email_delay_hint() TO anon, authenticated;
