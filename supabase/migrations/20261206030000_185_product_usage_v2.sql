-- Product analytics v2. Aggregate-only; collection/registration/payment flags are unchanged.
-- Recheck number 185 against current main immediately before release.
ALTER TABLE public.product_usage_daily DROP CONSTRAINT product_usage_daily_outcome_check;
ALTER TABLE public.product_usage_daily ADD CONSTRAINT product_usage_daily_outcome_check
 CHECK(outcome IN ('view','click','success','error','cancelled','blocked'));
ALTER TABLE public.product_usage_daily ADD COLUMN quantity numeric NOT NULL DEFAULT 0 CHECK(quantity>=0 AND quantity<1e18);
ALTER TABLE public.product_usage_meta ADD COLUMN v2_started_at timestamptz;

-- Trusted operation context lives on the existing short-lived turn, not an analytics person timeline.
ALTER TABLE public.chat_turns ADD COLUMN analytics_tier text CHECK(analytics_tier IN ('free','basic','premium','unknown'));
CREATE FUNCTION public.product_usage_turn_context() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.state<>'answering' THEN NEW.analytics_tier:=NULL; RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM public.product_usage_meta WHERE id AND enabled) AND
   (TG_OP='INSERT' OR NEW.started_at IS DISTINCT FROM OLD.started_at) THEN
  NEW.analytics_tier:=coalesce(public.product_usage_context(NEW.user_id)->>'tier','unknown');
 END IF;
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END$$;
CREATE TRIGGER product_usage_turn_context BEFORE INSERT OR UPDATE OF started_at,state ON public.chat_turns
 FOR EACH ROW EXECUTE FUNCTION public.product_usage_turn_context();
CREATE INDEX chat_turns_analytics_expiry ON public.chat_turns(started_at) WHERE analytics_tier IS NOT NULL;
-- The required independent minute cleanup timer must be verified before collection activation.
-- Never wait for this account to return; retain the business turn itself unchanged.
CREATE OR REPLACE FUNCTION public.cleanup_product_usage() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 UPDATE public.chat_turns SET analytics_tier=NULL WHERE ctid IN (
  SELECT ctid FROM public.chat_turns WHERE analytics_tier IS NOT NULL
   AND (state<>'answering' OR started_at<=clock_timestamp()-interval '8 minutes') ORDER BY started_at LIMIT 1000);
 DELETE FROM public.product_usage_batches WHERE expires_at<=clock_timestamp();
 DELETE FROM public.product_usage_rate WHERE window_start<clock_timestamp()-interval '9 minutes';
 DELETE FROM public.product_usage_daily WHERE day<=(clock_timestamp() AT TIME ZONE 'Europe/Moscow')::date-365;
$$;

CREATE FUNCTION public.record_product_usage_quantity(p_user uuid,p_action text,p_quantity numeric,p_tier text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c jsonb; t text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.product_usage_meta WHERE id AND enabled) THEN RETURN; END IF;
 IF p_action NOT IN ('server.message.saved','server.voice.dictation.seconds','server.voice.speech.seconds')
   OR p_quantity IS NULL OR p_quantity<0 OR p_quantity>=1e12 THEN RETURN; END IF;
 c:=public.product_usage_context(p_user);
 t:=coalesce(p_tier,'unknown'); -- Missing operation snapshot is not the person's current tier.
 IF t NOT IN ('free','basic','premium','unknown') THEN t:='unknown'; END IF;
 INSERT INTO public.product_usage_daily AS d(day,screen,action,outcome,tier,device,technical,version,amount,quantity)
 VALUES((clock_timestamp() AT TIME ZONE 'Europe/Moscow')::date,'chat',p_action,'success',t,'unknown',coalesce((c->>'technical')::boolean,false),'v2',
  CASE WHEN p_action='server.message.saved' THEN 1 ELSE 0 END,CASE WHEN p_action='server.message.saved' THEN 0 ELSE p_quantity END)
 ON CONFLICT(day,screen,action,outcome,topic,example,tier,device,technical,version)
 DO UPDATE SET amount=d.amount+excluded.amount,quantity=d.quantity+excluded.quantity;
 UPDATE public.product_usage_meta SET last_received_at=clock_timestamp(),v2_started_at=coalesce(v2_started_at,clock_timestamp()) WHERE id;
EXCEPTION WHEN OTHERS THEN RAISE LOG 'product_usage_quantity_write_failed';
END$$;

CREATE FUNCTION public.product_usage_message_quantity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid; t text;
BEGIN
 IF NEW.sender<>'user' OR NOT EXISTS(SELECT 1 FROM public.product_usage_meta WHERE id AND enabled) THEN RETURN NEW; END IF;
 SELECT user_id INTO u FROM public.conversations WHERE id=NEW.conversation_id;
 SELECT coalesce(analytics_tier,'unknown') INTO t FROM public.chat_turns WHERE user_id=u AND conversation_id=NEW.conversation_id AND request_id=NEW.client_message_id;
 PERFORM public.record_product_usage_quantity(u,'server.message.saved',0,t);
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN RAISE LOG 'product_usage_message_quantity_failed'; RETURN NEW;
END$$;
-- AFTER INSERT fires once for a durable row; ON CONFLICT DO NOTHING and HTTP retries do not fire it.
CREATE TRIGGER product_usage_message_quantity AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.product_usage_message_quantity();

REVOKE ALL ON FUNCTION public.product_usage_turn_context(),public.record_product_usage_quantity(uuid,text,numeric,text),public.product_usage_message_quantity() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.product_usage_turn_context(),public.record_product_usage_quantity(uuid,text,numeric,text),public.product_usage_message_quantity() TO service_role;

CREATE FUNCTION public.product_usage_voice_quantity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t text;
BEGIN
 IF NEW.call_kind NOT IN ('voice_dictation','voice_speech') OR NEW.audio_seconds IS NULL OR NEW.audio_seconds<=0
  OR NOT EXISTS(SELECT 1 FROM public.product_usage_meta WHERE id AND enabled) THEN RETURN NEW; END IF;
 t:=nullif(current_setting('staysee.analytics_voice_tier',true),'');
 PERFORM public.record_product_usage_quantity(NEW.user_id,
   CASE NEW.call_kind WHEN 'voice_dictation' THEN 'server.voice.dictation.seconds' ELSE 'server.voice.speech.seconds' END,NEW.audio_seconds,t);
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN RAISE LOG 'product_usage_voice_quantity_failed'; RETURN NEW;
END$$;
-- Cost rows are the settled resource source, including paid partial audio and fallback pieces.
CREATE TRIGGER product_usage_voice_quantity AFTER INSERT ON public.ai_usage_logs FOR EACH ROW EXECUTE FUNCTION public.product_usage_voice_quantity();
CREATE FUNCTION public.record_voice_usage_with_analytics(p_user_id uuid,p_conversation_id uuid,p_call_kind text,p_model text,p_cost numeric,p_seconds numeric,p_latency_ms integer,p_tier text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior text:=current_setting('staysee.analytics_voice_tier',true); result jsonb;
BEGIN
 PERFORM set_config('staysee.analytics_voice_tier',CASE WHEN p_tier IN ('free','basic','premium') THEN p_tier ELSE 'unknown' END,true);
 result:=public.record_voice_usage(p_user_id,p_conversation_id,p_call_kind,p_model,p_cost,p_seconds,p_latency_ms);
 PERFORM set_config('staysee.analytics_voice_tier',coalesce(prior,''),true);
 RETURN result;
EXCEPTION WHEN OTHERS THEN
 PERFORM set_config('staysee.analytics_voice_tier',coalesce(prior,''),true); RAISE;
END$$;
REVOKE ALL ON FUNCTION public.product_usage_voice_quantity(),public.record_voice_usage_with_analytics(uuid,uuid,text,text,numeric,numeric,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.product_usage_voice_quantity(),public.record_voice_usage_with_analytics(uuid,uuid,text,text,numeric,numeric,integer,text) TO service_role;
NOTIFY pgrst,'reload schema';
