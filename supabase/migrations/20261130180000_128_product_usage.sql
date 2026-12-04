-- Aggregate product usage only. No user ids, messages, IP addresses or event timeline.
-- Number 128 follows the parallel agent's chat-turn migration 127; recheck current main before release.
CREATE TABLE public.product_usage_daily (
  day date NOT NULL,
  screen text NOT NULL CHECK (length(screen) BETWEEN 1 AND 50),
  action text NOT NULL CHECK (length(action) BETWEEN 1 AND 100),
  outcome text NOT NULL CHECK (outcome IN ('view','click','success','error')),
  topic text NOT NULL DEFAULT '' CHECK (length(topic)<=40),
  example text NOT NULL DEFAULT '' CHECK (length(example)<=40),
  tier text NOT NULL CHECK (tier IN ('visitor','free','basic','premium','unknown')),
  device text NOT NULL CHECK (device IN ('phone','computer','unknown')),
  technical boolean NOT NULL,
  version text NOT NULL DEFAULT 'v1',
  amount bigint NOT NULL DEFAULT 0 CHECK (amount>=0),
  users jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(users)='object' AND octet_length(users::text)<=65536),
  PRIMARY KEY(day,screen,action,outcome,topic,example,tier,device,technical,version)
);
CREATE TABLE public.product_usage_batches (batch_id uuid PRIMARY KEY, expires_at timestamptz NOT NULL);
CREATE INDEX product_usage_batches_expiry ON public.product_usage_batches(expires_at);
CREATE TABLE public.product_usage_rate (key text NOT NULL, window_start timestamptz NOT NULL, amount integer NOT NULL, PRIMARY KEY(key,window_start));
CREATE INDEX product_usage_rate_expiry ON public.product_usage_rate(window_start);
CREATE TABLE public.product_usage_meta (id boolean PRIMARY KEY DEFAULT true CHECK(id), started_at timestamptz, continuous_since timestamptz, last_received_at timestamptz, enabled boolean NOT NULL DEFAULT false);
INSERT INTO public.product_usage_meta(id) VALUES(true);

ALTER TABLE public.product_usage_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_usage_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_usage_rate ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_usage_meta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_usage_daily,public.product_usage_batches,public.product_usage_rate,public.product_usage_meta FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.product_usage_daily,public.product_usage_batches,public.product_usage_rate,public.product_usage_meta TO service_role;

CREATE FUNCTION public.product_usage_merge(p_left jsonb,p_right jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_object_agg(k,v),'{}'::jsonb) FROM (
   SELECT key AS k,max(value::integer) AS v FROM (
     SELECT * FROM jsonb_each_text(p_left) UNION ALL SELECT * FROM jsonb_each_text(p_right)
   ) x WHERE key ~ '^[0-9]{1,4}$' AND key::integer<4096 AND value ~ '^[0-9]{1,2}$' AND value::integer BETWEEN 1 AND 53 GROUP BY key
 ) y;
$$;

CREATE FUNCTION public.product_usage_context(p_user_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('tier',CASE WHEN t.access_source='purchase' AND t.paid_access_until<=clock_timestamp() THEN 'free' ELSE coalesce(t.tier,'free') END,'technical',coalesce(l.cost_class='technical',false))
 FROM auth.users u LEFT JOIN public.user_usage_tiers t ON t.user_id=u.id
 LEFT JOIN public.account_label_assignments a ON a.user_id=u.id LEFT JOIN public.account_labels l ON l.key=a.label_key
 WHERE u.id=p_user_id;
$$;

CREATE FUNCTION public.record_product_usage(p_batch uuid,p_rate_key text,p_limit integer,p_device text,p_tier text,p_technical boolean,p_users jsonb,p_events jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_now timestamptz:=clock_timestamp(); v_window timestamptz:=date_trunc('minute',v_now); v_day date:=(v_now AT TIME ZONE 'Europe/Moscow')::date;
 v_n integer; e jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.product_usage_meta WHERE id AND enabled) THEN RETURN false; END IF;
 IF p_batch IS NULL OR length(p_rate_key)>100 OR p_rate_key IS NULL OR p_limit NOT BETWEEN 1 AND 120
    OR jsonb_typeof(p_events)<>'array' OR jsonb_array_length(p_events) NOT BETWEEN 1 AND 20 OR jsonb_typeof(p_users)<>'object' THEN
   RAISE EXCEPTION 'bad_usage_batch';
 END IF;
 -- Serialise identical deliveries. No user identifier is retained in this lock or table.
 PERFORM pg_advisory_xact_lock(hashtextextended('usage-batch:'||p_batch::text,0));
 IF EXISTS(SELECT 1 FROM public.product_usage_batches WHERE batch_id=p_batch AND expires_at>v_now) THEN RETURN true; END IF;
 INSERT INTO public.product_usage_rate AS r VALUES(p_rate_key,v_window,1) ON CONFLICT(key,window_start) DO UPDATE SET amount=r.amount+1 RETURNING amount INTO v_n;
 IF v_n>p_limit THEN RETURN false; END IF;
 INSERT INTO public.product_usage_rate AS r VALUES('global',v_window,1) ON CONFLICT(key,window_start) DO UPDATE SET amount=r.amount+1 RETURNING amount INTO v_n;
 IF v_n>1000 THEN RETURN false; END IF;
 INSERT INTO public.product_usage_batches VALUES(p_batch,v_now+interval '9 minutes') ON CONFLICT(batch_id) DO UPDATE SET expires_at=excluded.expires_at;
 -- Group the batch first: duplicate dimensions in one INSERT must not affect a row twice.
 FOR e IN SELECT jsonb_build_object('screen',x->>'screen','action',x->>'action','outcome',x->>'outcome','topic',coalesce(x->>'topic',''),'example',coalesce(x->>'example',''),'amount',count(*))
   FROM jsonb_array_elements(p_events) x GROUP BY x->>'screen',x->>'action',x->>'outcome',coalesce(x->>'topic',''),coalesce(x->>'example','')
 LOOP
   INSERT INTO public.product_usage_daily AS d(day,screen,action,outcome,topic,example,tier,device,technical,amount,users)
   VALUES(v_day,e->>'screen',e->>'action',e->>'outcome',e->>'topic',e->>'example',p_tier,p_device,p_technical,(e->>'amount')::bigint,public.product_usage_merge('{}',p_users))
   ON CONFLICT(day,screen,action,outcome,topic,example,tier,device,technical,version) DO UPDATE SET amount=d.amount+excluded.amount,users=public.product_usage_merge(d.users,excluded.users);
 END LOOP;
 UPDATE public.product_usage_meta SET last_received_at=v_now WHERE id;
 -- Also schedule this cleanup daily: traffic is not required for retention expiry.
 DELETE FROM public.product_usage_batches WHERE expires_at<=v_now;
 DELETE FROM public.product_usage_rate WHERE window_start<v_now-interval '9 minutes';
 DELETE FROM public.product_usage_daily WHERE day<=v_day-365;
 RETURN true;
END;
$$;

CREATE FUNCTION public.admin_product_usage(p_since date,p_until date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_since IS NULL OR p_until IS NULL OR p_until<p_since OR p_until-p_since>179 THEN RAISE EXCEPTION 'bad_usage_range'; END IF;
 RETURN jsonb_build_object('meta',(SELECT to_jsonb(m) FROM public.product_usage_meta m WHERE id),
  'rows',(SELECT coalesce(jsonb_agg(to_jsonb(d)),'[]'::jsonb) FROM public.product_usage_daily d WHERE day>=p_since AND day<=p_until));
END;
$$;

CREATE FUNCTION public.cleanup_product_usage() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 DELETE FROM public.product_usage_batches WHERE expires_at<=clock_timestamp();
 DELETE FROM public.product_usage_rate WHERE window_start<clock_timestamp()-interval '9 minutes';
 DELETE FROM public.product_usage_daily WHERE day<=(clock_timestamp() AT TIME ZONE 'Europe/Moscow')::date-365;
$$;

REVOKE ALL ON FUNCTION public.product_usage_merge(jsonb,jsonb),public.product_usage_context(uuid),
 public.record_product_usage(uuid,text,integer,text,text,boolean,jsonb,jsonb),public.admin_product_usage(date,date),public.cleanup_product_usage() FROM PUBLIC,anon,authenticated;
-- Explicit individual revoke also keeps the existing admin-functions static guard readable.
REVOKE ALL ON FUNCTION public.admin_product_usage(date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.product_usage_merge(jsonb,jsonb),public.product_usage_context(uuid),
 public.record_product_usage(uuid,text,integer,text,text,boolean,jsonb,jsonb),public.admin_product_usage(date,date),public.cleanup_product_usage() TO service_role;

-- Business outcomes are emitted only from successful database writes, not from browser-supplied events.
-- Existing profiles are marked already-seen: deleted historical conversations cannot establish a first-ever action.
ALTER TABLE public.profiles ADD COLUMN usage_had_conversation boolean NOT NULL DEFAULT true,
 ADD COLUMN usage_had_message boolean NOT NULL DEFAULT true;
ALTER TABLE public.profiles ALTER COLUMN usage_had_conversation SET DEFAULT false,
 ALTER COLUMN usage_had_message SET DEFAULT false;
ALTER TABLE public.billing_live_orders ADD COLUMN usage_recorded boolean NOT NULL DEFAULT false;

-- Disabled means no analytics state is updated by business writes. Only an
-- explicit operator activation starts an epoch; the off interval is unmeasured.
CREATE FUNCTION public.product_usage_activation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.enabled AND NOT OLD.enabled THEN
  NEW.started_at:=coalesce(OLD.started_at,clock_timestamp());
  NEW.continuous_since:=clock_timestamp();
  UPDATE public.profiles SET usage_had_conversation=true,usage_had_message=true;
  UPDATE public.billing_live_orders SET usage_recorded=true WHERE status='applied';
 ELSIF NOT NEW.enabled THEN NEW.continuous_since:=NULL;
 ELSE NEW.started_at:=OLD.started_at; NEW.continuous_since:=OLD.continuous_since;
 END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER product_usage_activation BEFORE UPDATE ON public.product_usage_meta FOR EACH ROW EXECUTE FUNCTION public.product_usage_activation();
REVOKE ALL ON FUNCTION public.product_usage_activation() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.product_usage_activation() TO service_role;

CREATE FUNCTION public.record_product_usage_business(p_user_id uuid,p_action text,p_screen text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c jsonb; v_day date:=(clock_timestamp() AT TIME ZONE 'Europe/Moscow')::date;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.product_usage_meta WHERE id AND enabled) THEN RETURN; END IF;
 IF p_action NOT IN ('server.registration','server.first_conversation','server.first_message','server.payment') THEN RAISE EXCEPTION 'bad_usage_action'; END IF;
 c:=public.product_usage_context(p_user_id);
 INSERT INTO public.product_usage_daily AS d(day,screen,action,outcome,tier,device,technical,version,amount)
 VALUES(v_day,p_screen,p_action,'success',coalesce(c->>'tier','unknown'),'unknown',coalesce((c->>'technical')::boolean,false),'server-counts',1)
 ON CONFLICT(day,screen,action,outcome,topic,example,tier,device,technical,version) DO UPDATE SET amount=d.amount+1;
 UPDATE public.product_usage_meta SET last_received_at=clock_timestamp() WHERE id;
EXCEPTION WHEN OTHERS THEN
 -- Analytics must never abort account creation, a message or payment fulfilment. No content/identity in the log.
 RAISE LOG 'product_usage_business_write_failed';
END;
$$;

CREATE FUNCTION public.product_usage_business_trigger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user uuid; v_marked uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.product_usage_meta WHERE id AND enabled) THEN RETURN NEW; END IF;
 IF TG_TABLE_SCHEMA='auth' AND TG_TABLE_NAME='users' THEN
   PERFORM public.record_product_usage_business(NEW.id,'server.registration','register');
 ELSIF TG_TABLE_NAME='conversations' THEN
   UPDATE public.profiles SET usage_had_conversation=true WHERE id=NEW.user_id AND NOT usage_had_conversation RETURNING id INTO v_marked;
   IF v_marked IS NOT NULL THEN PERFORM public.record_product_usage_business(v_marked,'server.first_conversation','main'); END IF;
 ELSIF TG_TABLE_NAME='messages' THEN
   IF NEW.sender='user' THEN
     SELECT user_id INTO v_user FROM public.conversations WHERE id=NEW.conversation_id;
     UPDATE public.profiles SET usage_had_message=true WHERE id=v_user AND NOT usage_had_message RETURNING id INTO v_marked;
     IF v_marked IS NOT NULL THEN PERFORM public.record_product_usage_business(v_marked,'server.first_message','chat'); END IF;
   END IF;
 ELSIF TG_TABLE_NAME='billing_live_orders' THEN
   IF NEW.status='applied' AND OLD.status IS DISTINCT FROM 'applied' AND NOT OLD.usage_recorded THEN
     PERFORM public.record_product_usage_business(NEW.user_id,'server.payment','tariffs');
     NEW.usage_recorded:=true;
   ELSE NEW.usage_recorded:=OLD.usage_recorded; END IF;
 END IF;
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN
 RAISE LOG 'product_usage_business_trigger_failed';
 RETURN NEW;
END;
$$;
CREATE TRIGGER product_usage_registration AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.product_usage_business_trigger();
CREATE TRIGGER product_usage_first_conversation AFTER INSERT ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.product_usage_business_trigger();
CREATE TRIGGER product_usage_first_message AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.product_usage_business_trigger();
CREATE TRIGGER product_usage_payment BEFORE UPDATE ON public.billing_live_orders FOR EACH ROW EXECUTE FUNCTION public.product_usage_business_trigger();
REVOKE ALL ON FUNCTION public.record_product_usage_business(uuid,text,text),public.product_usage_business_trigger() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_product_usage_business(uuid,text,text),public.product_usage_business_trigger() TO service_role;

-- Repairing a profile for an account that predates collection is not a new account/first-ever action.
CREATE FUNCTION public.product_usage_profile_defaults() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM auth.users u,public.product_usage_meta m WHERE u.id=NEW.id AND u.created_at>=m.continuous_since AND m.id AND m.enabled) THEN
   NEW.usage_had_conversation:=true; NEW.usage_had_message:=true;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER product_usage_profile_defaults BEFORE INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.product_usage_profile_defaults();
REVOKE ALL ON FUNCTION public.product_usage_profile_defaults() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.product_usage_profile_defaults() TO service_role;
