-- 155: how much the reserve on Yandex spent today on the background work (03.12.2026).
-- When Cloud.ru does not answer, the memory and the short version of long messages go to the reserve on Yandex, which is dearer (about 0.5 roubles
-- a reply instead of 0.05). Nobody knows how long an outage lasts, so the reserve has a cap for a day (the owner, 03.12.2026): this table counts
-- what it has spent (in dollars, the unit of the cost log) for every day by Moscow time, and the function that asks Yandex stops when the cap is
-- reached. The memory then waits and catches up (the cursor of the last succeeded run stays). Closed to people: only the service key reads and writes.

CREATE TABLE public.reserve_spend (
  day date NOT NULL,
  kind text NOT NULL CHECK (kind ~ '^[a-z_]{1,24}$'),
  usd numeric(14, 8) NOT NULL DEFAULT 0 CHECK (usd >= 0),
  calls integer NOT NULL DEFAULT 0 CHECK (calls >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, kind)
);

ALTER TABLE public.reserve_spend ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reserve_spend FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.reserve_spend TO service_role;

-- Adds one paid call to today's sum of the kind and returns the sum.
CREATE OR REPLACE FUNCTION public.record_reserve_spend(p_kind text, p_usd numeric)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_day date := (now() AT TIME ZONE 'Europe/Moscow')::date;
  v_total numeric;
BEGIN
  IF p_kind IS NULL OR p_kind !~ '^[a-z_]{1,24}$' THEN
    RAISE EXCEPTION 'record_reserve_spend: bad kind' USING ERRCODE = '22023';
  END IF;
  -- One call never costs more than 50 dollars: anything else is a mistake of the caller, not money.
  IF p_usd IS NULL OR p_usd < 0 OR p_usd > 50 THEN
    RAISE EXCEPTION 'record_reserve_spend: bad amount' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.reserve_spend AS s (day, kind, usd, calls)
  VALUES (v_day, p_kind, p_usd, 1)
  ON CONFLICT (day, kind) DO UPDATE
    SET usd = s.usd + EXCLUDED.usd, calls = s.calls + 1, updated_at = now()
  RETURNING s.usd INTO v_total;
  RETURN v_total;
END;
$function$;

-- What the kind has spent today (0 when nothing).
CREATE OR REPLACE FUNCTION public.reserve_spend_today(p_kind text)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT coalesce(
    (SELECT s.usd FROM public.reserve_spend s
      WHERE s.day = (now() AT TIME ZONE 'Europe/Moscow')::date AND s.kind = p_kind),
    0);
$function$;

REVOKE ALL ON FUNCTION public.record_reserve_spend(text, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_spend_today(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_reserve_spend(text, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_spend_today(text) TO service_role;
