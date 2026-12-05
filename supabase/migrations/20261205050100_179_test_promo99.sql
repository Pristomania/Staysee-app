-- Closed, owner-provisioned 99% acceptance discount. No grants are seeded here.
-- Public catalog prices, ordinary checkout and ordinary renewal remain unchanged.
CREATE TABLE public.billing_test_promo_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid UNIQUE REFERENCES auth.users ON DELETE SET NULL,
 code_hash text NOT NULL CHECK(code_hash ~ '^[a-f0-9]{64}$'),
 enabled boolean NOT NULL DEFAULT false,
 expires_at timestamptz NOT NULL,
 max_orders integer NOT NULL DEFAULT 12 CHECK(max_orders BETWEEN 1 AND 20),
 renewal_order_id uuid REFERENCES public.billing_live_orders ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.referral_quotes ADD COLUMN test_promo_grant_id uuid REFERENCES public.billing_test_promo_grants ON DELETE RESTRICT,
 ADD COLUMN promo_kopecks integer NOT NULL DEFAULT 0 CHECK(promo_kopecks>=0),
 ADD COLUMN test_renewal_minutes integer NOT NULL DEFAULT 0 CHECK(test_renewal_minutes IN (0,10)),
 ADD COLUMN test_recurring_text text;
CREATE TABLE public.billing_test_promo_orders (
 order_id uuid PRIMARY KEY REFERENCES public.billing_live_orders ON DELETE RESTRICT,
 grant_id uuid NOT NULL REFERENCES public.billing_test_promo_grants ON DELETE RESTRICT,
 quote_id uuid UNIQUE REFERENCES public.referral_quotes ON DELETE RESTRICT,
 gross_kopecks integer NOT NULL CHECK(gross_kopecks>0),
 promo_kopecks integer NOT NULL CHECK(promo_kopecks>0),
 payable_kopecks integer NOT NULL CHECK(payable_kopecks>0),
 CHECK(gross_kopecks-promo_kopecks=payable_kopecks),
 CHECK(promo_kopecks=gross_kopecks::bigint*99/100)
);
CREATE TABLE public.billing_test_promo_subscriptions (
 subscription_id uuid PRIMARY KEY REFERENCES public.billing_subscriptions ON DELETE RESTRICT,
 grant_id uuid NOT NULL REFERENCES public.billing_test_promo_grants ON DELETE RESTRICT,
 initial_order_id uuid NOT NULL UNIQUE REFERENCES public.billing_live_orders ON DELETE RESTRICT,
 renewal_order_id uuid UNIQUE REFERENCES public.billing_live_orders ON DELETE RESTRICT,
 amount_kopecks integer NOT NULL CHECK(amount_kopecks>0),
 renewal_minutes integer NOT NULL CHECK(renewal_minutes IN (0,10)),
 dispatch_authorized_at timestamptz,
 initial_paid_until timestamptz,renewal_paid_until timestamptz,usage_before_renewal jsonb
);
DO $$DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['billing_test_promo_grants','billing_test_promo_orders','billing_test_promo_subscriptions'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker',t);
 END LOOP;
END$$;

CREATE FUNCTION public.prevent_test_promo_bonus() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.subscription_id IS NOT NULL AND NEW.status='reserved' AND EXISTS(SELECT 1 FROM public.billing_test_promo_subscriptions WHERE subscription_id=NEW.subscription_id) THEN RAISE EXCEPTION 'discounts_cannot_stack'; END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER prevent_test_promo_bonus BEFORE INSERT OR UPDATE ON public.referral_reservations FOR EACH ROW EXECUTE FUNCTION public.prevent_test_promo_bonus();
CREATE FUNCTION public.suppress_test_promo_price_notice() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.event IN ('price_change','renewal_reminder') AND EXISTS(SELECT 1 FROM public.billing_test_promo_subscriptions WHERE subscription_id=NEW.subscription_id) THEN RETURN NULL; END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER suppress_test_promo_price_notice BEFORE INSERT OR UPDATE ON public.billing_notification_outbox FOR EACH ROW EXECUTE FUNCTION public.suppress_test_promo_price_notice();
REVOKE ALL ON FUNCTION public.prevent_test_promo_bonus(),public.suppress_test_promo_price_notice() FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

CREATE FUNCTION public.stop_revoked_test_promo() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT NEW.enabled OR NEW.expires_at<=clock_timestamp() THEN
  UPDATE public.billing_subscriptions s SET auto_renew=false,next_charge_at=NULL,
   status=CASE WHEN s.status='active' THEN 'cancelled' ELSE s.status END,cancel_reason='test_promo_unavailable'
  WHERE s.auto_renew AND s.id IN (SELECT t.subscription_id FROM public.billing_test_promo_subscriptions t WHERE t.grant_id=NEW.id);
 END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER stop_revoked_test_promo AFTER UPDATE OF enabled,expires_at ON public.billing_test_promo_grants FOR EACH ROW EXECUTE FUNCTION public.stop_revoked_test_promo();
REVOKE ALL ON FUNCTION public.stop_revoked_test_promo() FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

CREATE FUNCTION public.test_promo_recurring_consent(p_amount integer,p_label text,p_minutes integer) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT 'Тестовая подписка «'||p_label||'»: первый платёж '||replace(to_char(p_amount::numeric/100,'FM999999990.00'),'.',',')||' ₽. '||
 CASE WHEN p_minutes=10 THEN 'Разрешаю одно автоматическое списание '||replace(to_char(p_amount::numeric/100,'FM999999990.00'),'.',',')||' ₽ не раньше чем через 10 минут после успешной первой оплаты. После единственной попытки автопродление отключается. '
 ELSE 'Автоматических продлений не будет. ' END||'Списаний полной стоимости не будет. Принимаю условия оферты.'
$$;

ALTER FUNCTION public.referral_quote_json(uuid) RENAME TO billing_quote_json_pre_test_promo;
CREATE FUNCTION public.referral_quote_json(p_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.referral_quotes%ROWTYPE; result jsonb;
BEGIN
 result:=public.billing_quote_json_pre_test_promo(p_id);
 SELECT * INTO q FROM public.referral_quotes WHERE id=p_id;
 IF q.test_promo_grant_id IS NULL THEN RETURN result; END IF;
 RETURN result||jsonb_build_object('promoDiscountKopecks',q.promo_kopecks,'testRenewalMinutes',q.test_renewal_minutes,
  'testRecurringText',q.test_recurring_text,'renewalPriceKopecks',CASE WHEN q.product_id IN ('basic','premium') THEN q.payable_kopecks ELSE NULL END);
END$$;

CREATE FUNCTION public.quote_test_promo_checkout(p_user_id uuid,p_product_id text,p_add_voice boolean,p_use_bonuses boolean,p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g public.billing_test_promo_grants%ROWTYPE; q public.referral_quotes%ROWTYPE; quoted jsonb; mins integer; label text;
BEGIN
 IF p_add_voice IS DISTINCT FROM false OR p_use_bonuses IS DISTINCT FROM false THEN RAISE EXCEPTION 'discounts_cannot_stack'; END IF;
 SELECT * INTO g FROM public.billing_test_promo_grants WHERE user_id=p_user_id;
 IF NOT FOUND OR NOT g.enabled OR g.expires_at<=clock_timestamp() OR p_code IS NULL OR length(p_code)>64
  OR upper(btrim(p_code))!~'^[A-Z0-9-]{8,64}$'
  OR g.code_hash<>encode(sha256(convert_to(upper(btrim(p_code)),'UTF8')),'hex')
  OR (SELECT count(*) FROM public.billing_test_promo_orders WHERE grant_id=g.id)>=g.max_orders
  OR EXISTS(SELECT 1 FROM public.referral_links WHERE user_id=p_user_id AND inviter_id IS NOT NULL)
 THEN RAISE EXCEPTION 'test_promo_unavailable'; END IF;
 quoted:=public.quote_referral_checkout(p_user_id,p_product_id,false,false);
 SELECT * INTO STRICT q FROM public.referral_quotes WHERE id=(quoted->>'id')::uuid;
 mins:=CASE WHEN p_product_id IN ('basic','premium') AND g.renewal_order_id IS NULL THEN 10 ELSE 0 END;
 SELECT p.label INTO label FROM public.billing_product_prices p WHERE p.product_id=p_product_id;
 UPDATE public.referral_quotes SET test_promo_grant_id=g.id,promo_kopecks=gross_kopecks::bigint*99/100,
  welcome_kopecks=0,bonus_kopecks=0,payable_kopecks=gross_kopecks-(gross_kopecks::bigint*99/100)::integer,
  test_renewal_minutes=mins,test_recurring_text=CASE WHEN p_product_id IN ('basic','premium') THEN public.test_promo_recurring_consent(q.gross_kopecks-(q.gross_kopecks::bigint*99/100)::integer,label,mins) ELSE '' END
 WHERE id=q.id;
 RETURN public.referral_quote_json(q.id);
END$$;

ALTER FUNCTION public.create_referral_billing_checkout(uuid,text,uuid,text,boolean,text,text,text,uuid,boolean,boolean) RENAME TO billing_create_pre_test_promo;
CREATE FUNCTION public.create_referral_billing_checkout(p_user_id uuid,p_product_id text,p_idempotency_key uuid,p_merchant_login text,p_add_voice boolean,p_offer_hash text,p_recurring_text text,p_fiscal_text text,p_quote_id uuid,p_use_bonuses boolean,p_admissions_enabled boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.referral_quotes%ROWTYPE; g public.billing_test_promo_grants%ROWTYPE; old public.billing_live_orders%ROWTYPE;
 detail public.billing_checkout_details%ROWTYPE; saved public.billing_test_promo_orders%ROWTYPE; price public.billing_product_prices%ROWTYPE; result jsonb; ordinary_consent text;
BEGIN
 SELECT * INTO q FROM public.referral_quotes WHERE id=p_quote_id AND user_id=p_user_id;
 IF q.test_promo_grant_id IS NULL THEN
  RETURN public.billing_create_pre_test_promo(p_user_id,p_product_id,p_idempotency_key,p_merchant_login,p_add_voice,p_offer_hash,p_recurring_text,p_fiscal_text,p_quote_id,p_use_bonuses,p_admissions_enabled);
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||p_user_id::text,0));
 PERFORM 1 FROM public.user_usage_tiers WHERE user_id=p_user_id FOR UPDATE;
 IF NOT coalesce((SELECT create_enabled FROM public.billing_live_settings WHERE singleton),false) THEN RAISE EXCEPTION 'live_creation_disabled'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_usage_tiers u JOIN public.profiles p ON p.id=u.user_id WHERE u.user_id=p_user_id AND NOT u.is_suspended AND p.room_deletion_requested_at IS NULL) THEN RAISE EXCEPTION 'account_inactive'; END IF;
 SELECT * INTO old FROM public.billing_live_orders WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND idempotency_key=p_idempotency_key;
 IF FOUND THEN
  SELECT * INTO saved FROM public.billing_test_promo_orders WHERE order_id=old.id;
  SELECT * INTO detail FROM public.billing_checkout_details WHERE order_id=old.id;
  IF saved.quote_id IS DISTINCT FROM q.id OR old.product_id IS DISTINCT FROM p_product_id OR p_add_voice IS DISTINCT FROM false OR p_use_bonuses IS DISTINCT FROM false
   OR detail.offer_hash IS DISTINCT FROM p_offer_hash OR detail.recurring_text IS DISTINCT FROM p_recurring_text OR detail.fiscal_text IS DISTINCT FROM p_fiscal_text THEN RAISE EXCEPTION 'idempotency_conflict'; END IF;
  RETURN public.billing_checkout_snapshot(old.id)||jsonb_build_object('referral_pricing',public.referral_quote_json(q.id));
 END IF;
 IF p_admissions_enabled IS DISTINCT FROM true OR NOT coalesce((SELECT enabled FROM public.referral_settings WHERE singleton),false) THEN RAISE EXCEPTION 'referrals_disabled'; END IF;
 SELECT * INTO g FROM public.billing_test_promo_grants WHERE id=q.test_promo_grant_id FOR UPDATE;
 IF NOT FOUND OR g.user_id IS DISTINCT FROM p_user_id OR NOT g.enabled OR g.expires_at<=clock_timestamp()
  OR (SELECT count(*) FROM public.billing_test_promo_orders WHERE grant_id=g.id)>=g.max_orders
  OR EXISTS(SELECT 1 FROM public.referral_links WHERE user_id=p_user_id AND inviter_id IS NOT NULL) THEN RAISE EXCEPTION 'test_promo_unavailable'; END IF;
 IF q.expires_at<=clock_timestamp() OR q.product_id IS DISTINCT FROM p_product_id OR p_add_voice IS DISTINCT FROM false OR p_use_bonuses IS DISTINCT FROM false
  OR q.test_recurring_text IS DISTINCT FROM p_recurring_text OR (q.test_renewal_minutes=10 AND g.renewal_order_id IS NOT NULL) THEN RAISE EXCEPTION 'referral_quote_changed'; END IF;
 SELECT * INTO price FROM public.billing_product_prices WHERE product_id=p_product_id;
 IF price.revision IS DISTINCT FROM q.price_revision OR price.amount_kopecks IS DISTINCT FROM q.gross_kopecks THEN RAISE EXCEPTION 'referral_quote_changed'; END IF;
 ordinary_consent:=CASE WHEN p_product_id IN ('basic','premium') THEN public.billing_recurring_consent(price.amount_kopecks,price.label) ELSE '' END;
 -- Reuse eligibility, rate limiting, terms and serialization. Only final test consent/receipt are persisted at commit.
 result:=public.billing_create_pre_referral(p_user_id,p_product_id,p_idempotency_key,p_merchant_login,false,p_offer_hash,ordinary_consent,p_fiscal_text);
 INSERT INTO public.billing_test_promo_orders(order_id,grant_id,quote_id,gross_kopecks,promo_kopecks,payable_kopecks)
 VALUES((result->>'id')::uuid,g.id,q.id,q.gross_kopecks,q.promo_kopecks,q.payable_kopecks);
 UPDATE public.billing_live_orders SET amount_kopecks=q.payable_kopecks WHERE id=(result->>'id')::uuid;
 UPDATE public.billing_checkout_details SET base_amount_kopecks=q.payable_kopecks,recurring_text=p_recurring_text,
  receipt_json=jsonb_build_object('sno','usn_income','items',jsonb_build_array(public.billing_receipt_item(price.item_name,q.payable_kopecks)))::text WHERE order_id=(result->>'id')::uuid RETURNING * INTO detail;
 IF detail.subscription_id IS NOT NULL THEN
  UPDATE public.billing_subscriptions SET accepted_amount_kopecks=q.payable_kopecks,recurring_text=p_recurring_text,auto_renew=(q.test_renewal_minutes=10) WHERE id=detail.subscription_id;
  INSERT INTO public.billing_test_promo_subscriptions(subscription_id,grant_id,initial_order_id,amount_kopecks,renewal_minutes)
  VALUES(detail.subscription_id,g.id,detail.order_id,q.payable_kopecks,q.test_renewal_minutes);
 END IF;
 RETURN public.billing_checkout_snapshot(detail.order_id)||jsonb_build_object('referral_pricing',public.referral_quote_json(q.id));
END$$;

ALTER FUNCTION public.confirm_billing_live_order(uuid,integer) RENAME TO billing_confirm_pre_test_promo;
CREATE FUNCTION public.confirm_billing_live_order(p_order_id uuid,p_amount_kopecks integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; t public.billing_test_promo_subscriptions%ROWTYPE; g public.billing_test_promo_grants%ROWTYPE; d public.billing_checkout_details%ROWTYPE; enabled boolean; owner_id uuid; before_usage jsonb; extended_until timestamptz;
BEGIN
 SELECT * INTO d FROM public.billing_checkout_details WHERE order_id=p_order_id;
 SELECT * INTO t FROM public.billing_test_promo_subscriptions WHERE subscription_id=d.subscription_id;
 IF NOT FOUND THEN RETURN public.billing_confirm_pre_test_promo(p_order_id,p_amount_kopecks); END IF;
 SELECT user_id INTO owner_id FROM public.billing_live_orders WHERE id=p_order_id;
 -- All test paths take usage -> grant -> subscription. A child callback never waits on the worker's session advisory lock.
 IF d.phase='initial' AND owner_id IS NOT NULL THEN PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||owner_id::text,0)); END IF;
 SELECT to_jsonb(u) INTO before_usage FROM public.user_usage_tiers u WHERE u.user_id=owner_id FOR UPDATE;
 SELECT * INTO g FROM public.billing_test_promo_grants WHERE id=t.grant_id FOR UPDATE;
 result:=public.billing_confirm_pre_test_promo(p_order_id,p_amount_kopecks);
 IF result->>'status'<>'applied' OR coalesce((result->>'duplicate')::boolean,false) THEN RETURN result; END IF;
 IF d.phase='renewal' THEN
  extended_until:=greatest((before_usage->>'paid_access_until')::timestamptz,(SELECT applied_at FROM public.billing_live_orders WHERE id=p_order_id))+interval '30 days';
  UPDATE public.user_usage_tiers SET paid_access_until=extended_until WHERE user_id=owner_id;
  UPDATE public.billing_subscriptions SET paid_until=extended_until WHERE id=t.subscription_id;
  UPDATE public.billing_test_promo_subscriptions SET usage_before_renewal=before_usage,renewal_paid_until=extended_until WHERE subscription_id=t.subscription_id;
 ELSE
  UPDATE public.billing_test_promo_subscriptions SET initial_paid_until=(SELECT paid_until FROM public.billing_subscriptions WHERE id=t.subscription_id) WHERE subscription_id=t.subscription_id;
 END IF;
 enabled:=d.phase='initial' AND t.renewal_minutes=10 AND g.enabled AND g.expires_at>clock_timestamp() AND g.renewal_order_id IS NULL;
 UPDATE public.billing_subscriptions s SET
  -- Catalog baseline is only the existing price-change fence, never the test debit amount.
  last_billed_amount_kopecks=(SELECT p.amount_kopecks FROM public.billing_product_prices p WHERE p.product_id=s.plan_id),
  auto_renew=s.auto_renew AND enabled,status=CASE WHEN s.auto_renew AND enabled THEN 'active' ELSE 'cancelled' END,
  next_charge_at=CASE WHEN s.auto_renew AND enabled THEN clock_timestamp()+interval '10 minutes' ELSE NULL END,
  cancel_reason=CASE WHEN s.auto_renew AND enabled THEN s.cancel_reason ELSE coalesce(s.cancel_reason,'test_complete') END
 WHERE s.id=t.subscription_id;
 RETURN result;
END$$;

ALTER FUNCTION public.prepare_billing_renewal(uuid) RENAME TO billing_prepare_pre_test_promo;
CREATE FUNCTION public.prepare_billing_renewal(p_subscription_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.billing_test_promo_subscriptions%ROWTYPE; g public.billing_test_promo_grants%ROWTYPE; s public.billing_subscriptions%ROWTYPE; result jsonb; gross integer;
BEGIN
 SELECT * INTO t FROM public.billing_test_promo_subscriptions WHERE subscription_id=p_subscription_id;
 IF NOT FOUND THEN RETURN public.billing_prepare_pre_test_promo(p_subscription_id); END IF;
 SELECT * INTO s FROM public.billing_subscriptions WHERE id=p_subscription_id;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||s.user_id::text,0));
 PERFORM 1 FROM public.user_usage_tiers WHERE user_id=s.user_id FOR UPDATE;
 SELECT * INTO g FROM public.billing_test_promo_grants WHERE id=t.grant_id FOR UPDATE;
 SELECT * INTO s FROM public.billing_subscriptions WHERE id=p_subscription_id FOR UPDATE;
 SELECT * INTO t FROM public.billing_test_promo_subscriptions WHERE subscription_id=p_subscription_id FOR UPDATE;
 IF t.renewal_order_id IS NOT NULL THEN RETURN NULL; END IF;
 IF NOT g.enabled OR g.expires_at<=clock_timestamp() OR g.user_id IS DISTINCT FROM s.user_id OR t.renewal_minutes<>10 OR g.renewal_order_id IS NOT NULL
  OR (SELECT count(*) FROM public.billing_test_promo_orders WHERE grant_id=g.id)>=g.max_orders
  OR EXISTS(SELECT 1 FROM public.referral_reservations WHERE subscription_id=s.id AND status='reserved')
  OR s.next_charge_at<clock_timestamp()-interval '30 minutes' THEN
  UPDATE public.billing_subscriptions SET auto_renew=false,status=CASE WHEN status='active' THEN 'cancelled' ELSE status END,next_charge_at=NULL,cancel_reason='test_promo_unavailable' WHERE id=s.id; RETURN NULL;
 END IF;
 result:=public.billing_prepare_pre_test_promo(p_subscription_id);
 IF result IS NULL THEN RETURN NULL; END IF;
 SELECT amount_kopecks INTO gross FROM public.billing_product_prices WHERE product_id=s.plan_id;
 IF gross-(gross::bigint*99/100)::integer<>t.amount_kopecks THEN RAISE EXCEPTION 'test_promo_unavailable'; END IF;
 UPDATE public.billing_live_orders SET amount_kopecks=t.amount_kopecks WHERE id=(result->>'id')::uuid;
 -- Preserve the real paid entitlement boundary; do not shorten access for the early acceptance test.
 UPDATE public.billing_checkout_details SET due_at=s.paid_until,base_amount_kopecks=t.amount_kopecks,
  receipt_json=jsonb_build_object('sno','usn_income','items',jsonb_build_array(public.billing_receipt_item(result->>'product_name',t.amount_kopecks)))::text WHERE order_id=(result->>'id')::uuid;
 INSERT INTO public.billing_test_promo_orders(order_id,grant_id,gross_kopecks,promo_kopecks,payable_kopecks) VALUES((result->>'id')::uuid,g.id,gross,gross-t.amount_kopecks,t.amount_kopecks);
 UPDATE public.billing_test_promo_subscriptions SET renewal_order_id=(result->>'id')::uuid WHERE subscription_id=s.id;
 UPDATE public.billing_test_promo_grants SET renewal_order_id=(result->>'id')::uuid WHERE id=g.id;
 RETURN public.billing_checkout_snapshot((result->>'id')::uuid)||jsonb_build_object('parent_invoice_id',s.parent_invoice_id,'user_id',s.user_id);
END$$;

ALTER FUNCTION public.authorize_billing_dispatch(uuid,integer) RENAME TO billing_authorize_pre_test_promo;
CREATE FUNCTION public.authorize_billing_dispatch(p_order_id uuid,p_backend_pid integer) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.billing_test_promo_subscriptions%ROWTYPE; g public.billing_test_promo_grants%ROWTYPE; o public.billing_live_orders%ROWTYPE; ready boolean;
BEGIN
 SELECT * INTO t FROM public.billing_test_promo_subscriptions WHERE renewal_order_id=p_order_id;
 IF NOT FOUND THEN RETURN public.billing_authorize_pre_test_promo(p_order_id,p_backend_pid); END IF;
 SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id;
 PERFORM 1 FROM public.user_usage_tiers WHERE user_id=o.user_id FOR UPDATE;
 SELECT * INTO g FROM public.billing_test_promo_grants WHERE id=t.grant_id FOR UPDATE;
 SELECT * INTO t FROM public.billing_test_promo_subscriptions WHERE renewal_order_id=p_order_id FOR UPDATE;
 SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id;
 IF t.dispatch_authorized_at IS NOT NULL THEN RETURN false; END IF;
 IF NOT g.enabled OR g.expires_at<=clock_timestamp() OR g.user_id IS DISTINCT FROM o.user_id OR g.renewal_order_id IS DISTINCT FROM o.id OR o.amount_kopecks<>t.amount_kopecks
  OR NOT EXISTS(SELECT 1 FROM public.billing_subscriptions WHERE id=t.subscription_id AND next_charge_at<=clock_timestamp() AND next_charge_at>=clock_timestamp()-interval '30 minutes') THEN
  PERFORM public.mark_billing_dispatch(p_order_id,'not_sent'); RETURN false;
 END IF;
 ready:=public.billing_authorize_pre_test_promo(p_order_id,p_backend_pid);
 IF ready THEN
  UPDATE public.billing_test_promo_subscriptions SET dispatch_authorized_at=clock_timestamp() WHERE subscription_id=t.subscription_id;
  UPDATE public.billing_subscriptions SET auto_renew=false,next_charge_at=NULL,cancel_reason='test_attempt_consumed',cancelled_at=coalesce(cancelled_at,clock_timestamp()) WHERE id=t.subscription_id;
 END IF;
 RETURN ready;
END$$;

CREATE FUNCTION public.pause_stale_test_promos(p_user_id uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE candidate record; s public.billing_subscriptions%ROWTYPE; t public.billing_test_promo_subscriptions%ROWTYPE; g public.billing_test_promo_grants%ROWTYPE; gross integer;
BEGIN
 FOR candidate IN SELECT bs.id,bs.user_id FROM public.billing_subscriptions bs JOIN public.billing_test_promo_subscriptions ts ON ts.subscription_id=bs.id WHERE bs.auto_renew AND (p_user_id IS NULL OR bs.user_id=p_user_id) LOOP
  IF candidate.user_id IS NULL OR NOT pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||candidate.user_id::text,0)) THEN CONTINUE; END IF;
  PERFORM 1 FROM public.user_usage_tiers WHERE user_id=candidate.user_id FOR UPDATE;
  SELECT * INTO t FROM public.billing_test_promo_subscriptions WHERE subscription_id=candidate.id;
  SELECT * INTO g FROM public.billing_test_promo_grants WHERE id=t.grant_id FOR UPDATE;
  SELECT * INTO s FROM public.billing_subscriptions WHERE id=candidate.id FOR UPDATE;
  SELECT amount_kopecks INTO gross FROM public.billing_product_prices WHERE product_id=s.plan_id;
  IF NOT g.enabled OR g.expires_at<=clock_timestamp() OR g.user_id IS DISTINCT FROM s.user_id OR gross-(gross::bigint*99/100)::integer<>t.amount_kopecks
   OR (SELECT count(*) FROM public.billing_test_promo_orders WHERE grant_id=g.id)>=g.max_orders
   OR t.renewal_order_id IS NOT NULL OR (s.status='active' AND s.next_charge_at<clock_timestamp()-interval '30 minutes') THEN
   UPDATE public.billing_subscriptions SET auto_renew=false,next_charge_at=NULL,status=CASE WHEN status='active' THEN 'cancelled' ELSE status END,cancel_reason='test_promo_paused' WHERE id=s.id;
  END IF;
 END LOOP;
END$$;
REVOKE ALL ON FUNCTION public.pause_stale_test_promos(uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.pause_stale_test_promos(uuid) TO staysee_billing_worker;

-- 174 deliberately exposes auth email only for leased mail. Do not broaden that
-- policy or grant SELECT to other accounts just to exercise this closed test.
CREATE FUNCTION public.test_promo_dispatch_email(p_subscription_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT a.email FROM public.billing_test_promo_subscriptions t
 JOIN public.billing_test_promo_grants g ON g.id=t.grant_id
 JOIN public.billing_subscriptions s ON s.id=t.subscription_id
 JOIN auth.users a ON a.id=s.user_id
 JOIN public.user_usage_tiers u ON u.user_id=s.user_id
 JOIN public.profiles p ON p.id=s.user_id
 JOIN public.billing_live_orders initial_order ON initial_order.id=t.initial_order_id
 WHERE s.id=p_subscription_id AND g.user_id=s.user_id AND g.enabled AND g.expires_at>clock_timestamp()
  AND g.renewal_order_id IS NULL AND t.renewal_order_id IS NULL AND t.renewal_minutes=10
  AND s.status='active' AND s.auto_renew AND s.next_charge_at<=clock_timestamp() AND s.next_charge_at>=clock_timestamp()-interval '30 minutes'
  AND NOT u.is_suspended AND NOT u.unlimited_usage AND u.access_source='purchase' AND u.tier=s.plan_id AND u.paid_access_until=s.paid_until
  AND p.room_deletion_requested_at IS NULL AND initial_order.status='applied' AND initial_order.paid_at IS NOT NULL
  AND initial_order.user_id=s.user_id AND initial_order.invoice_id::text=s.parent_invoice_id
 LIMIT 1
$$;
CREATE FUNCTION public.list_due_test_promo_renewals() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(x.id),'[]'::jsonb) FROM (
  SELECT s.id FROM public.billing_subscriptions s JOIN public.billing_test_promo_subscriptions t ON t.subscription_id=s.id
  WHERE public.test_promo_dispatch_email(s.id) IS NOT NULL ORDER BY s.next_charge_at LIMIT 1
 ) x
$$;
REVOKE ALL ON FUNCTION public.test_promo_dispatch_email(uuid),public.list_due_test_promo_renewals() FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.test_promo_dispatch_email(uuid),public.list_due_test_promo_renewals() TO staysee_billing_worker;

ALTER FUNCTION public.record_full_manual_billing_refund(uuid,uuid,text,integer,text) RENAME TO billing_refund_pre_test_promo;
CREATE FUNCTION public.record_full_manual_billing_refund(p_order_id uuid,p_expected_user uuid,p_expected_invoice text,p_amount_kopecks integer,p_operator_reference text) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE t public.billing_test_promo_subscriptions%ROWTYPE; s public.billing_subscriptions%ROWTYPE; u public.user_usage_tiers%ROWTYPE; result jsonb;
 owned boolean; initial_refunded boolean; child_refunded boolean; remaining_until timestamptz; remaining_order uuid; previous jsonb; used integer; started timestamptz;
BEGIN
 SELECT ts.* INTO t FROM public.billing_test_promo_subscriptions ts JOIN public.billing_checkout_details d ON d.subscription_id=ts.subscription_id WHERE d.order_id=p_order_id;
 IF NOT FOUND THEN RETURN public.billing_refund_pre_test_promo(p_order_id,p_expected_user,p_expected_invoice,p_amount_kopecks,p_operator_reference); END IF;
 SELECT * INTO s FROM public.billing_subscriptions WHERE id=t.subscription_id;
 IF s.user_id IS NOT NULL THEN PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||s.user_id::text,0)); END IF;
 SELECT * INTO u FROM public.user_usage_tiers WHERE user_id=s.user_id FOR UPDATE;
 SELECT * INTO s FROM public.billing_subscriptions WHERE id=t.subscription_id FOR UPDATE;
 owned:=s.status IN ('active','cancelled') AND u.user_id IS NOT NULL AND NOT u.unlimited_usage AND u.access_source='purchase' AND u.tier IN (s.plan_id,'free') AND u.paid_access_until IS NOT DISTINCT FROM s.paid_until;
 result:=public.billing_refund_pre_test_promo(p_order_id,p_expected_user,p_expected_invoice,p_amount_kopecks,p_operator_reference);
 IF coalesce((result->>'duplicate')::boolean,false) OR NOT owned THEN RETURN result; END IF;
 initial_refunded:=EXISTS(SELECT 1 FROM public.billing_manual_refunds WHERE order_id=t.initial_order_id);
 child_refunded:=EXISTS(SELECT 1 FROM public.billing_manual_refunds WHERE order_id=t.renewal_order_id);
 IF t.renewal_paid_until IS NOT NULL AND NOT child_refunded THEN
  remaining_until:=CASE WHEN initial_refunded THEN (SELECT applied_at+interval '30 days' FROM public.billing_live_orders WHERE id=t.renewal_order_id) ELSE t.renewal_paid_until END;
  remaining_order:=t.renewal_order_id;used:=u.period_requests_used;started:=u.period_started_at;
 ELSIF NOT initial_refunded THEN
  remaining_until:=t.initial_paid_until;remaining_order:=t.initial_order_id;previous:=t.usage_before_renewal;
  used:=CASE WHEN previous IS NULL THEN u.period_requests_used ELSE coalesce((previous->>'period_requests_used')::integer,0)+u.period_requests_used END;
  started:=coalesce((previous->>'period_started_at')::timestamptz,u.period_started_at);
 END IF;
 IF remaining_until>clock_timestamp() THEN
  UPDATE public.user_usage_tiers SET tier=s.plan_id,access_source='purchase',paid_access_until=remaining_until,period_requests_used=used,period_started_at=started,
   daily_request_limit=CASE s.plan_id WHEN 'basic' THEN 200 ELSE 1000 END,updated_at=clock_timestamp() WHERE user_id=s.user_id;
  UPDATE public.billing_subscriptions SET paid_until=remaining_until,last_order_id=remaining_order,auto_renew=false,next_charge_at=NULL,status='cancelled' WHERE id=s.id;
 ELSE
  UPDATE public.user_usage_tiers SET paid_access_until=least(paid_access_until,clock_timestamp()),updated_at=clock_timestamp() WHERE user_id=s.user_id;
  PERFORM public.expire_purchased_access_at(s.user_id,clock_timestamp());
  UPDATE public.billing_subscriptions SET paid_until=least(paid_until,clock_timestamp()),auto_renew=false,next_charge_at=NULL,status='cancelled' WHERE id=s.id;
 END IF;
 RETURN result;
END$$;
REVOKE ALL ON FUNCTION public.record_full_manual_billing_refund(uuid,uuid,text,integer,text),public.billing_refund_pre_test_promo(uuid,uuid,text,integer,text) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

ALTER FUNCTION public.get_my_subscription() RENAME TO billing_subscription_pre_test_promo;
CREATE FUNCTION public.get_my_subscription() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; t public.billing_test_promo_subscriptions%ROWTYPE;
BEGIN
 IF auth.uid() IS NOT NULL THEN PERFORM public.pause_stale_test_promos(auth.uid()); END IF;
 result:=public.billing_subscription_pre_test_promo();
 IF result IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO t FROM public.billing_test_promo_subscriptions WHERE subscription_id=(result->>'id')::uuid;
 IF NOT FOUND THEN RETURN result; END IF;
 RETURN result||jsonb_build_object('nextAmountRub',t.amount_kopecks::numeric/100,'testRenewalMinutes',t.renewal_minutes);
END$$;
ALTER FUNCTION public.get_my_referral_wallet() RENAME TO billing_wallet_pre_test_promo;
CREATE FUNCTION public.get_my_referral_wallet() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 result:=public.billing_wallet_pre_test_promo();
 IF EXISTS(SELECT 1 FROM public.billing_test_promo_grants WHERE user_id=auth.uid() AND enabled AND expires_at>clock_timestamp()) THEN
  RETURN result||jsonb_build_object('testPromoAvailable',true);
 END IF;
 RETURN result;
END$$;

REVOKE ALL ON FUNCTION public.test_promo_recurring_consent(integer,text,integer),public.referral_quote_json(uuid),public.billing_quote_json_pre_test_promo(uuid),
 public.quote_test_promo_checkout(uuid,text,boolean,boolean,text),public.create_referral_billing_checkout(uuid,text,uuid,text,boolean,text,text,text,uuid,boolean,boolean),
 public.billing_create_pre_test_promo(uuid,text,uuid,text,boolean,text,text,text,uuid,boolean,boolean),public.confirm_billing_live_order(uuid,integer),public.billing_confirm_pre_test_promo(uuid,integer),
 public.prepare_billing_renewal(uuid),public.billing_prepare_pre_test_promo(uuid),public.authorize_billing_dispatch(uuid,integer),public.billing_authorize_pre_test_promo(uuid,integer),
 public.get_my_subscription(),public.billing_subscription_pre_test_promo(),public.get_my_referral_wallet(),public.billing_wallet_pre_test_promo()
 FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.quote_test_promo_checkout(uuid,text,boolean,boolean,text),public.create_referral_billing_checkout(uuid,text,uuid,text,boolean,text,text,text,uuid,boolean,boolean),public.confirm_billing_live_order(uuid,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.prepare_billing_renewal(uuid),public.authorize_billing_dispatch(uuid,integer) TO staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.get_my_subscription(),public.get_my_referral_wallet() TO authenticated;
