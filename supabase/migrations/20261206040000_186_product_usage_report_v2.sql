-- Bounded, privacy-reduced aggregate report. Never returns topic/example or daily raw rows.
-- Release coverage is explicitly confirmed after matching backend/client publication, never inferred from traffic.
ALTER TABLE public.product_usage_meta ADD COLUMN client_v2_enabled_at timestamptz,ADD COLUMN server_v2_enabled_at timestamptz;
CREATE AGGREGATE public.product_usage_union(jsonb) (SFUNC=public.product_usage_merge,STYPE=jsonb,INITCOND='{}');
CREATE FUNCTION public.product_usage_report_budget(p_rows bigint,p_bytes bigint) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(p_rows BETWEEN 0 AND 10000 AND p_bytes BETWEEN 0 AND 8388608,false);
$$;
REVOKE ALL ON FUNCTION public.product_usage_report_budget(bigint,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.product_usage_report_budget(bigint,bigint) TO service_role;
CREATE FUNCTION public.admin_product_usage_v2(p_since date,p_until date,p_filters jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET statement_timeout='5s' AS $$
DECLARE result jsonb; f jsonb:=coalesce(p_filters,'{}'); span integer; first_day date;
BEGIN
 span:=p_until-p_since+1; first_day:=p_since-span;
 IF span IS NULL OR span<1 OR span>90 OR p_until>(clock_timestamp() AT TIME ZONE 'Europe/Moscow')::date THEN RAISE EXCEPTION 'invalid_usage_range'; END IF;
 IF jsonb_typeof(f)<>'object' OR EXISTS(SELECT 1 FROM jsonb_each(f) e WHERE
   key NOT IN ('screen','action','tier','device','include_technical','granularity','view') OR
   (key='include_technical' AND jsonb_typeof(value)<>'boolean') OR
   (key<>'include_technical' AND (jsonb_typeof(value)<>'string' OR length(value#>>'{}')>100)))
   OR coalesce(f->>'tier','') NOT IN ('','visitor','free','basic','premium','unknown')
   OR coalesce(f->>'device','') NOT IN ('','phone','computer','unknown')
   OR coalesce(f->>'granularity','day') NOT IN ('day','week','month')
   OR coalesce(f->>'view','overview') NOT IN ('overview','actions','tiers','purchase','quality') THEN RAISE EXCEPTION 'invalid_usage_filters'; END IF;
 WITH filtered AS (
  SELECT d.*,CASE WHEN d.day>=p_since THEN 'current' ELSE 'previous' END window_key,
   CASE coalesce(f->>'granularity','day') WHEN 'week' THEN to_char(date_trunc('week',d.day),'YYYY-MM-DD') WHEN 'month' THEN to_char(d.day,'YYYY-MM') ELSE to_char(d.day,'YYYY-MM-DD') END period_key
  FROM public.product_usage_daily d WHERE d.day BETWEEN first_day AND p_until
   AND (coalesce((f->>'include_technical')::boolean,false) OR NOT d.technical)
   AND (coalesce(f->>'screen','')='' OR d.screen=f->>'screen')
   AND (coalesce(f->>'action','')='' OR d.action=f->>'action')
   AND (coalesce(f->>'tier','')='' OR d.tier=f->>'tier')
   AND (coalesce(f->>'device','')='' OR d.device=f->>'device')
 ), expanded AS (
  SELECT d.*,v.axis,v.screen_key,v.action_key,v.tier_key,v.period FROM filtered d
  CROSS JOIN LATERAL (VALUES
   (d.window_key,d.screen,d.action,''::text,''::text),
   (CASE d.window_key WHEN 'current' THEN 'tiers' ELSE 'previousTiers' END,d.screen,d.action,d.tier,''),
   (CASE d.window_key WHEN 'current' THEN 'timeline' ELSE 'previousTimeline' END,''::text,coalesce(f->>'action',''),'',d.period_key),
   (CASE d.window_key WHEN 'current' THEN 'total' ELSE 'previousTotal' END,''::text,''::text,''::text,''::text)
  ) v(axis,screen_key,action_key,tier_key,period)
 ), grouped AS MATERIALIZED (
  SELECT axis,screen_key AS screen,action_key AS action,tier_key AS tier,period,
   sum(CASE outcome WHEN 'view' THEN amount ELSE 0 END) views,
   sum(CASE outcome WHEN 'click' THEN amount ELSE 0 END) clicks,
   sum(CASE outcome WHEN 'success' THEN amount ELSE 0 END) successes,
   sum(CASE outcome WHEN 'error' THEN amount ELSE 0 END) errors,
   sum(CASE outcome WHEN 'cancelled' THEN amount ELSE 0 END) cancelled,
   sum(CASE outcome WHEN 'blocked' THEN amount ELSE 0 END) blocked,
   sum(quantity) quantity,
   count(DISTINCT version) FILTER(WHERE users<>'{}'::jsonb) sketch_versions,
   CASE WHEN count(DISTINCT version) FILTER(WHERE users<>'{}'::jsonb)=1 THEN public.product_usage_union(users) ELSE NULL END users
  FROM expanded GROUP BY axis,screen_key,action_key,tier_key,period
  ORDER BY axis,screen_key,action_key,tier_key,period LIMIT 10001
 ) SELECT CASE WHEN public.product_usage_report_budget(b.n,b.bytes) THEN
    (SELECT coalesce(jsonb_agg(to_jsonb(g)),'[]'::jsonb) FROM grouped g) ELSE NULL END
   INTO result FROM (SELECT count(*) n,coalesce(sum(octet_length(to_jsonb(g)::text)),0)::bigint+count(*)*2+4096 bytes FROM grouped g) b;
 -- Count bytes one grouped row at a time; CASE skips the final JSON allocation on overflow.
 IF result IS NULL THEN RAISE EXCEPTION 'usage_report_too_large'; END IF;
 RETURN jsonb_build_object('rows',result,'meta',
  (SELECT to_jsonb(m) || jsonb_build_object('complete',true,'device_supported',coalesce(f->>'device','') NOT IN ('phone','computer'),'sensitive_details',false) FROM public.product_usage_meta m WHERE id));
END$$;
REVOKE ALL ON FUNCTION public.admin_product_usage_v2(date,date,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_product_usage_v2(date,date,jsonb) TO service_role;
NOTIFY pgrst,'reload schema';
