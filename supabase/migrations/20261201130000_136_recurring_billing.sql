-- 136: prepared recurring backend. NOT an activation migration. Existing orders remain legacy.
-- Apply only after 135/150/153; the numeric suffix is reserved, timestamp determines order.
ALTER TABLE public.billing_live_settings ADD COLUMN recurring_enabled boolean NOT NULL DEFAULT false;
REVOKE UPDATE(recurring_enabled) ON public.billing_live_settings FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE public.billing_terms_versions (
 version text PRIMARY KEY, offer_hash text UNIQUE NOT NULL CHECK(offer_hash ~ '^[a-f0-9]{64}$'),
 effective_at timestamptz NOT NULL, fiscal_text text NOT NULL
);
INSERT INTO public.billing_terms_versions VALUES ('1.8','29d9b30f3a8579adc85c540098e5b1a88d9e371adbe569de2944f920dcc33efe',
 '2026-12-11 00:00:00+03','При получении успешной оплаты сумма учитывается как реализация, и на оплату оформляется один чек «Полный расчёт». Нажимая «Перейти к оплате», вы соглашаетесь с этим порядком. Он не ограничивает право на возврат и нашу обязанность обеспечивать оплаченный доступ.');

CREATE TABLE public.billing_product_prices (
 product_id text PRIMARY KEY CHECK(product_id IN ('basic','premium','pack100','voice60')),
 revision bigint NOT NULL DEFAULT 1,
 amount_kopecks integer NOT NULL CHECK(amount_kopecks>0 AND amount_kopecks<=1000000000 AND amount_kopecks%100=0),
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 70), item_name text NOT NULL CHECK(length(item_name) BETWEEN 1 AND 128)
);
INSERT INTO public.billing_product_prices(product_id,amount_kopecks,label,item_name) VALUES
 ('basic',249000,'Стэйси тебя помнит','StaySee AI: Стэйси тебя помнит, 30 дней'),
 ('premium',490000,'Стэйси тебя знает','StaySee AI: Стэйси тебя знает, 30 дней'),
 ('pack100',99000,'100 сообщений','StaySee AI: 100 сообщений'),
 ('voice60',39000,'60 минут голоса','StaySee AI: 60 минут голоса');

CREATE TABLE public.billing_subscriptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES auth.users ON DELETE SET NULL,
 merchant_login text NOT NULL CHECK(merchant_login='StaySee_AI'), plan_id text NOT NULL CHECK(plan_id IN ('basic','premium')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','cancelled','failed','replaced')),
 auto_renew boolean NOT NULL DEFAULT true, parent_invoice_id text NOT NULL CHECK(parent_invoice_id ~ '^[1-9][0-9]{0,15}$'),
 accepted_amount_kopecks integer NOT NULL CHECK(accepted_amount_kopecks>0),
 last_billed_amount_kopecks integer, last_billed_revision bigint,
 offer_version text NOT NULL, offer_hash text NOT NULL, recurring_text text NOT NULL, fiscal_text text NOT NULL,
 accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 cancelled_at timestamptz, cancel_reason text, paid_until timestamptz, next_charge_at timestamptz,
 last_order_id uuid REFERENCES public.billing_live_orders ON DELETE RESTRICT
);
CREATE UNIQUE INDEX billing_one_active_autorenew ON public.billing_subscriptions(user_id) WHERE status='active' AND auto_renew;
CREATE INDEX billing_subscription_due ON public.billing_subscriptions(next_charge_at) WHERE status='active' AND auto_renew;

CREATE TABLE public.billing_checkout_details (
 order_id uuid PRIMARY KEY REFERENCES public.billing_live_orders ON DELETE RESTRICT,
 subscription_id uuid REFERENCES public.billing_subscriptions ON DELETE RESTRICT,
 phase text NOT NULL CHECK(phase IN ('initial','renewal')), add_voice boolean NOT NULL,
 base_amount_kopecks integer NOT NULL CHECK(base_amount_kopecks>0),
 price_revision bigint NOT NULL DEFAULT 1,
 voice_amount_kopecks integer NOT NULL CHECK(voice_amount_kopecks>=0), receipt_json text NOT NULL CHECK(length(receipt_json)<=4096),
 offer_version text NOT NULL, offer_hash text NOT NULL, recurring_text text NOT NULL, fiscal_text text NOT NULL,
 accepted_at timestamptz NOT NULL, due_at timestamptz,
 dispatch_state text CHECK(dispatch_state IN ('attempted','accepted','unknown','failed','not_sent')),
 dispatch_at timestamptz, provider_state integer,
 reconcile_checked_at timestamptz,
 UNIQUE(subscription_id,due_at), CHECK((phase='initial' AND due_at IS NULL) OR (phase='renewal' AND due_at IS NOT NULL AND NOT add_voice))
);
CREATE TABLE public.billing_notification_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 channel text NOT NULL CHECK(channel IN ('owner_email','owner_telegram','customer_email')),
 event text NOT NULL CHECK(event IN ('paid_unfulfilled','renewal_unknown','renewal_failed','price_change','renewal_reminder')),
 dedupe_key text NOT NULL, user_id uuid REFERENCES auth.users ON DELETE SET NULL,
 subscription_id uuid REFERENCES public.billing_subscriptions ON DELETE RESTRICT,
 order_id uuid REFERENCES public.billing_live_orders ON DELETE RESTRICT, amount_kopecks integer, price_revision bigint, target_due_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 lease_token uuid, leased_until timestamptz, attempts integer NOT NULL DEFAULT 0,
 delivered_at timestamptz, UNIQUE(channel,event,dedupe_key)
);
CREATE TABLE public.billing_price_notices (
 subscription_id uuid REFERENCES public.billing_subscriptions ON DELETE RESTRICT,
 amount_kopecks integer NOT NULL CHECK(amount_kopecks>0), price_revision bigint NOT NULL, delivered_at timestamptz NOT NULL,
 PRIMARY KEY(subscription_id,price_revision)
);
DO $$DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['billing_terms_versions','billing_product_prices','billing_subscriptions','billing_checkout_details','billing_notification_outbox','billing_price_notices'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated,service_role',t);
  EXECUTE format('GRANT SELECT ON public.%I TO service_role',t);
 END LOOP;
END$$;

-- NBSP grouping is part of the accepted text, independent of server locale.
CREATE FUNCTION public.billing_recurring_consent(p_amount integer,p_label text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT 'Даю согласие на автоматические списания: '||replace(to_char(p_amount/100,'FM999,999,999'),',',' ')||' ₽ каждые 30 дней за тариф «'||p_label||'» с банковской карты, которой плачу сейчас, пока не отключу подписку. Принимаю условия оферты.'
$$;
CREATE FUNCTION public.billing_receipt_item(p_name text,p_amount integer) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT jsonb_build_object('name',p_name,'quantity',1,'sum',p_amount::numeric/100,'payment_method','full_payment','payment_object','service','tax','none') $$;

CREATE FUNCTION public.billing_checkout_snapshot(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (to_jsonb(o)-'idempotency_key')||jsonb_build_object('receipt_json',d.receipt_json,'subscription_id',d.subscription_id,
 'phase',d.phase,'add_voice',d.add_voice,'base_amount_kopecks',d.base_amount_kopecks,'voice_amount_kopecks',d.voice_amount_kopecks)
 FROM public.billing_live_orders o JOIN public.billing_checkout_details d ON d.order_id=o.id WHERE o.id=p_id
$$;

CREATE FUNCTION public.create_billing_checkout(p_user_id uuid,p_product_id text,p_idempotency_key uuid,p_merchant_login text,
 p_add_voice boolean,p_offer_hash text,p_recurring_text text,p_fiscal_text text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.billing_live_orders%ROWTYPE; d public.billing_checkout_details%ROWTYPE;
 t public.billing_terms_versions%ROWTYPE; p public.billing_product_prices%ROWTYPE; v public.billing_product_prices%ROWTYPE;
 s uuid; n timestamptz; legacy jsonb; receipt jsonb; expected text;
BEGIN
 IF NOT coalesce((SELECT create_enabled FROM public.billing_live_settings WHERE singleton),false) THEN RAISE EXCEPTION 'live_creation_disabled'; END IF;
 IF p_merchant_login IS DISTINCT FROM 'StaySee_AI' OR p_idempotency_key IS NULL OR p_add_voice IS NULL
  OR p_product_id IS NULL OR (p_add_voice AND p_product_id NOT IN ('basic','premium')) THEN RAISE EXCEPTION 'invalid_order_input'; END IF;
 PERFORM 1 FROM public.user_usage_tiers WHERE user_id=p_user_id AND NOT is_suspended FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_user_id AND room_deletion_requested_at IS NULL) THEN RAISE EXCEPTION 'account_inactive'; END IF;
 SELECT * INTO o FROM public.billing_live_orders WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND idempotency_key=p_idempotency_key;
 IF FOUND THEN
  SELECT * INTO d FROM public.billing_checkout_details WHERE order_id=o.id;
  IF NOT FOUND OR o.product_id IS DISTINCT FROM p_product_id OR d.add_voice IS DISTINCT FROM p_add_voice
   OR d.offer_hash IS DISTINCT FROM p_offer_hash OR d.recurring_text IS DISTINCT FROM p_recurring_text OR d.fiscal_text IS DISTINCT FROM p_fiscal_text
   THEN RAISE EXCEPTION 'idempotency_conflict'; END IF;
  RETURN public.billing_checkout_snapshot(o.id);
 END IF;
 n:=clock_timestamp();
 SELECT * INTO t FROM public.billing_terms_versions WHERE effective_at<=n ORDER BY effective_at DESC,version DESC LIMIT 1;
 IF NOT FOUND OR t.offer_hash IS DISTINCT FROM p_offer_hash THEN RAISE EXCEPTION 'terms_not_effective'; END IF;
 SELECT * INTO p FROM public.billing_product_prices WHERE product_id=p_product_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown_product'; END IF;
 expected:=CASE WHEN p_product_id IN ('basic','premium') THEN public.billing_recurring_consent(p.amount_kopecks,p.label) ELSE '' END;
 IF expected IS DISTINCT FROM p_recurring_text OR t.fiscal_text IS DISTINCT FROM p_fiscal_text THEN RAISE EXCEPTION 'consent_mismatch'; END IF;
 IF p_product_id IN ('basic','premium') AND EXISTS(SELECT 1 FROM public.billing_live_orders old_order
  JOIN public.billing_checkout_details detail ON detail.order_id=old_order.id WHERE old_order.user_id=p_user_id
  AND detail.phase='renewal' AND old_order.status='pending' AND detail.dispatch_state NOT IN ('failed','not_sent')) THEN RAISE EXCEPTION 'renewal_not_resolved'; END IF;
 -- Reuse the proven eligibility, serialization and rate limits. No external call can see the intermediate row.
 legacy:=public.create_billing_live_order(p_user_id,p_product_id,p_idempotency_key,p_merchant_login);
 SELECT * INTO o FROM public.billing_live_orders WHERE id=(legacy->>'id')::uuid;
 receipt:=jsonb_build_array(public.billing_receipt_item(p.item_name,p.amount_kopecks));
 IF p_add_voice THEN
  SELECT * INTO STRICT v FROM public.billing_product_prices WHERE product_id='voice60';
  receipt:=receipt||jsonb_build_array(public.billing_receipt_item(v.item_name,v.amount_kopecks));
 END IF;
 UPDATE public.billing_live_orders SET amount_kopecks=p.amount_kopecks+CASE WHEN p_add_voice THEN v.amount_kopecks ELSE 0 END,
  product_name=p.item_name WHERE id=o.id;
 IF p_product_id IN ('basic','premium') THEN
  INSERT INTO public.billing_subscriptions(user_id,merchant_login,plan_id,parent_invoice_id,accepted_amount_kopecks,
   offer_version,offer_hash,recurring_text,fiscal_text,accepted_at,last_order_id)
  VALUES(p_user_id,p_merchant_login,p_product_id,o.invoice_id::text,p.amount_kopecks,t.version,t.offer_hash,expected,t.fiscal_text,n,o.id) RETURNING id INTO s;
 END IF;
 INSERT INTO public.billing_checkout_details(order_id,subscription_id,phase,add_voice,base_amount_kopecks,voice_amount_kopecks,
  receipt_json,offer_version,offer_hash,recurring_text,fiscal_text,accepted_at,price_revision)
 VALUES(o.id,s,'initial',p_add_voice,p.amount_kopecks,CASE WHEN p_add_voice THEN v.amount_kopecks ELSE 0 END,
  jsonb_build_object('sno','usn_income','items',receipt)::text,t.version,t.offer_hash,expected,t.fiscal_text,n,p.revision);
 RETURN public.billing_checkout_snapshot(o.id);
END$$;

CREATE FUNCTION public.get_my_subscription() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.billing_subscriptions%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 SELECT * INTO s FROM public.billing_subscriptions WHERE user_id=auth.uid()
 ORDER BY (status='active') DESC,(paid_until IS NOT NULL) DESC,created_at DESC,id DESC LIMIT 1;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('id',s.id,'planId',s.plan_id,'autoRenew',s.auto_renew,'accessUntil',s.paid_until,
  'nextChargeAt',CASE WHEN s.auto_renew THEN s.next_charge_at ELSE NULL END,'nextAmountRub',(SELECT amount_kopecks/100 FROM public.billing_product_prices WHERE product_id=s.plan_id),'status',s.status,
  'pendingSubscriptions',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'planId',p.plan_id,'autoRenew',p.auto_renew,'status',p.status) ORDER BY p.created_at)
   FROM public.billing_subscriptions p WHERE p.user_id=auth.uid() AND p.status='pending'),'[]'::jsonb));
END$$;
CREATE FUNCTION public.cancel_my_subscription(p_subscription_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 -- Same key as worker's session lock. Do not acknowledge cancellation ahead of an initiated send.
 PERFORM pg_advisory_xact_lock(hashtextextended('billing-renew:'||auth.uid()::text,0));
 PERFORM 1 FROM public.user_usage_tiers WHERE user_id=auth.uid() FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM public.billing_subscriptions WHERE id=p_subscription_id AND user_id=auth.uid()) THEN RAISE EXCEPTION 'subscription_not_found'; END IF;
 UPDATE public.billing_subscriptions SET auto_renew=false,status=CASE WHEN status='replaced' THEN status ELSE 'cancelled' END,
  cancelled_at=coalesce(cancelled_at,clock_timestamp()),cancel_reason=coalesce(cancel_reason,'user'),next_charge_at=NULL
 WHERE user_id=auth.uid() AND (id=p_subscription_id OR status IN ('active','pending'));
 IF NOT FOUND THEN RAISE EXCEPTION 'subscription_not_found'; END IF;
 RETURN jsonb_build_object('id',p_subscription_id,'autoRenew',false);
END$$;

CREATE FUNCTION public.billing_owner_event(p_event text,p_order uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO public.billing_notification_outbox(channel,event,dedupe_key,order_id)
 SELECT c,p_event,p_order::text,p_order FROM unnest(ARRAY['owner_email','owner_telegram']) c
 ON CONFLICT(channel,event,dedupe_key) DO UPDATE SET available_at=least(billing_notification_outbox.available_at,excluded.available_at);
END$$;

ALTER FUNCTION public.confirm_billing_live_order(uuid,integer) RENAME TO billing_confirm_legacy;
CREATE FUNCTION public.confirm_billing_live_order(p_order_id uuid,p_amount_kopecks integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.billing_live_orders%ROWTYPE; d public.billing_checkout_details%ROWTYPE;
 u public.user_usage_tiers%ROWTYPE; s public.billing_subscriptions%ROWTYPE; result jsonb; grant_result jsonb;
 owner_id uuid; n timestamptz; reason text;
BEGIN
 SELECT user_id INTO owner_id FROM public.billing_live_orders WHERE id=p_order_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found'; END IF;
 SELECT * INTO d FROM public.billing_checkout_details WHERE order_id=p_order_id;
 -- A renewal callback must not wait on the worker's advisory lock while the provider waits for its ACK.
 IF d.phase='initial' AND d.subscription_id IS NOT NULL AND owner_id IS NOT NULL THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('billing-renew:'||owner_id::text,0));
 END IF;
 IF owner_id IS NOT NULL THEN SELECT * INTO u FROM public.user_usage_tiers WHERE user_id=owner_id FOR UPDATE; END IF;
 SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id FOR UPDATE;
 IF p_amount_kopecks IS DISTINCT FROM o.amount_kopecks THEN RAISE EXCEPTION 'amount_mismatch'; END IF;
 IF o.status<>'pending' THEN RETURN jsonb_build_object('status',o.status,'duplicate',true,'reason',o.fulfillment_reason); END IF;
 n:=clock_timestamp();
 IF d.order_id IS NULL THEN
  result:=public.billing_confirm_legacy(p_order_id,p_amount_kopecks);
 ELSE
  IF d.subscription_id IS NOT NULL THEN SELECT * INTO s FROM public.billing_subscriptions WHERE id=d.subscription_id FOR UPDATE; END IF;
  BEGIN
   IF d.phase='initial' THEN
    IF s.status IN ('replaced','failed') THEN
     UPDATE public.user_usage_tiers SET first_real_purchase_at=coalesce(first_real_purchase_at,n) WHERE user_id=owner_id;
     UPDATE public.billing_live_orders SET status='paid_unfulfilled',paid_at=n,fulfillment_reason='active_plan' WHERE id=p_order_id;
     result:=jsonb_build_object('status','paid_unfulfilled','duplicate',false,'reason','active_plan');
    ELSE result:=public.billing_confirm_legacy(p_order_id,p_amount_kopecks); END IF;
    IF result->>'status'='applied' AND d.add_voice THEN
     grant_result:=public.grant_voice_pack(owner_id,'robokassa-live-combo:'||p_order_id::text,3600);
     IF grant_result->>'granted' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'bundle_grant_failed'; END IF;
    END IF;
   ELSE
    IF owner_id IS NULL OR u.user_id IS NULL OR u.is_suspended OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=owner_id AND room_deletion_requested_at IS NULL) THEN reason:='account_inactive';
    ELSIF d.dispatch_state='not_sent' OR s.status IN ('replaced','failed') OR u.access_source<>'purchase' OR u.unlimited_usage OR u.paid_access_until IS DISTINCT FROM d.due_at
      OR (u.tier<>s.plan_id AND NOT(u.tier='free' AND u.paid_access_until<=n)) THEN reason:='renewal_conflict';
    END IF;
    UPDATE public.user_usage_tiers SET first_real_purchase_at=coalesce(first_real_purchase_at,n) WHERE user_id=owner_id;
    IF reason IS NULL THEN
     UPDATE public.user_usage_tiers SET tier=o.product_id,access_source='purchase',paid_access_until=n+interval '30 days',
      period_requests_used=0,period_started_at=n,daily_requests_used=0,day_reset_at=n,
      daily_request_limit=CASE o.product_id WHEN 'basic' THEN 200 ELSE 1000 END,updated_at=n WHERE user_id=owner_id;
    END IF;
    UPDATE public.billing_live_orders SET paid_at=n,status=CASE WHEN reason IS NULL THEN 'applied' ELSE 'paid_unfulfilled' END,
     applied_at=CASE WHEN reason IS NULL THEN n END,fulfillment_reason=reason WHERE id=p_order_id;
    result:=jsonb_build_object('status',CASE WHEN reason IS NULL THEN 'applied' ELSE 'paid_unfulfilled' END,'duplicate',false,'reason',reason);
   END IF;
  EXCEPTION WHEN OTHERS THEN
   IF SQLSTATE IN ('40001','40P01','57014') THEN RAISE; END IF;
   UPDATE public.user_usage_tiers SET first_real_purchase_at=coalesce(first_real_purchase_at,n) WHERE user_id=owner_id;
   UPDATE public.billing_live_orders SET status='paid_unfulfilled',paid_at=n,applied_at=NULL,fulfillment_reason='fulfillment_failed' WHERE id=p_order_id;
   result:=jsonb_build_object('status','paid_unfulfilled','duplicate',false,'reason','fulfillment_failed');
  END;
  IF d.subscription_id IS NOT NULL THEN
   IF result->>'status'='applied' THEN
    -- Replacement of the old chain and activation are committed with the grant.
    UPDATE public.billing_subscriptions SET auto_renew=false,status='replaced',cancelled_at=coalesce(cancelled_at,n),cancel_reason='replaced',next_charge_at=NULL
     WHERE user_id=owner_id AND id<>s.id AND status IN ('active','pending');
    SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id;
    UPDATE public.billing_subscriptions SET status=CASE WHEN auto_renew THEN 'active' ELSE 'cancelled' END,
     last_billed_amount_kopecks=d.base_amount_kopecks,last_billed_revision=d.price_revision,
     paid_until=o.applied_at+interval '30 days',next_charge_at=CASE WHEN auto_renew THEN o.applied_at+interval '30 days' END,
     last_order_id=p_order_id WHERE id=s.id;
   ELSE
    UPDATE public.billing_subscriptions SET auto_renew=false,status='failed',cancel_reason='paid_unfulfilled',next_charge_at=NULL WHERE id=s.id;
   END IF;
  END IF;
 END IF;
 IF result->>'status'='paid_unfulfilled' THEN PERFORM public.billing_owner_event('paid_unfulfilled',p_order_id); END IF;
 RETURN result;
END$$;

CREATE FUNCTION public.billing_stop_on_account_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid;
BEGIN
 IF TG_TABLE_NAME='profiles' THEN
  IF NEW.room_deletion_requested_at IS NULL THEN RETURN NEW; END IF; owner_id:=NEW.id;
 ELSIF TG_TABLE_NAME='user_usage_tiers' THEN
  IF NOT NEW.is_suspended THEN RETURN NEW; END IF; owner_id:=NEW.user_id;
 ELSE owner_id:=OLD.id;
 END IF;
 UPDATE public.billing_subscriptions SET auto_renew=false,status='cancelled',cancelled_at=coalesce(cancelled_at,clock_timestamp()),
  cancel_reason='account_inactive',next_charge_at=NULL WHERE user_id=owner_id AND status IN ('pending','active');
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END$$;
CREATE TRIGGER billing_profile_deletion AFTER UPDATE OF room_deletion_requested_at ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.billing_stop_on_account_change();
CREATE TRIGGER billing_user_suspended AFTER UPDATE OF is_suspended ON public.user_usage_tiers FOR EACH ROW EXECUTE FUNCTION public.billing_stop_on_account_change();
CREATE TRIGGER billing_auth_deletion BEFORE DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION public.billing_stop_on_account_change();

-- Explicit privilege hardening even where ALTER DEFAULT PRIVILEGES previously granted broad access.
REVOKE ALL ON FUNCTION public.billing_recurring_consent(integer,text),public.billing_receipt_item(text,integer),public.billing_checkout_snapshot(uuid),
 public.create_billing_checkout(uuid,text,uuid,text,boolean,text,text,text),public.get_my_subscription(),public.cancel_my_subscription(uuid),
 public.billing_owner_event(text,uuid),public.billing_confirm_legacy(uuid,integer),public.confirm_billing_live_order(uuid,integer),public.billing_stop_on_account_change()
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.create_billing_checkout(uuid,text,uuid,text,boolean,text,text,text),public.confirm_billing_live_order(uuid,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_my_subscription(),public.cancel_my_subscription(uuid) TO authenticated;

-- For a verified request to support. Never expose this service-only RPC in a browser.
CREATE FUNCTION public.admin_cancel_billing_subscription(p_user_id uuid,p_subscription_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_user_id IS NULL THEN RAISE EXCEPTION 'user_required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('billing-renew:'||p_user_id::text,0));
 PERFORM 1 FROM public.user_usage_tiers WHERE user_id=p_user_id FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM public.billing_subscriptions WHERE id=p_subscription_id AND user_id=p_user_id) THEN RAISE EXCEPTION 'subscription_not_found'; END IF;
 UPDATE public.billing_subscriptions SET auto_renew=false,status=CASE WHEN status='replaced' THEN status ELSE 'cancelled' END,
  cancelled_at=coalesce(cancelled_at,clock_timestamp()),cancel_reason=coalesce(cancel_reason,'support'),next_charge_at=NULL
 WHERE user_id=p_user_id AND (id=p_subscription_id OR status IN ('active','pending'));
 IF NOT FOUND THEN RAISE EXCEPTION 'subscription_not_found'; END IF;
 RETURN jsonb_build_object('id',p_subscription_id,'autoRenew',false);
END$$;
REVOKE ALL ON FUNCTION public.admin_cancel_billing_subscription(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_cancel_billing_subscription(uuid,uuid) TO service_role;

CREATE FUNCTION public.billing_price_revision() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN NEW.revision:=OLD.revision+1; RETURN NEW; END$$;
CREATE TRIGGER billing_price_changed BEFORE UPDATE ON public.billing_product_prices FOR EACH ROW EXECUTE FUNCTION public.billing_price_revision();

CREATE FUNCTION public.queue_billing_notices() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO public.billing_notification_outbox(channel,event,dedupe_key,user_id,subscription_id,amount_kopecks,price_revision)
 SELECT 'customer_email','price_change',s.id::text||':'||p.revision::text,s.user_id,s.id,p.amount_kopecks,p.revision
 FROM public.billing_subscriptions s JOIN public.billing_product_prices p ON p.product_id=s.plan_id
 WHERE s.status='active' AND s.auto_renew AND s.user_id IS NOT NULL AND p.amount_kopecks<>coalesce(s.last_billed_amount_kopecks,s.accepted_amount_kopecks)
 ON CONFLICT DO NOTHING;
 INSERT INTO public.billing_notification_outbox(channel,event,dedupe_key,user_id,subscription_id,amount_kopecks,target_due_at,price_revision)
 SELECT 'customer_email','renewal_reminder',s.id::text||':'||s.next_charge_at::text,s.user_id,s.id,p.amount_kopecks,s.next_charge_at,p.revision
 FROM public.billing_subscriptions s JOIN public.billing_product_prices p ON p.product_id=s.plan_id
 WHERE s.status='active' AND s.auto_renew AND s.user_id IS NOT NULL AND s.next_charge_at>clock_timestamp()
 AND s.next_charge_at<=clock_timestamp()+interval '2 days' ON CONFLICT DO NOTHING;
END$$;

CREATE FUNCTION public.prepare_billing_renewal(p_subscription_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.billing_subscriptions%ROWTYPE; u public.user_usage_tiers%ROWTYPE; p public.billing_product_prices%ROWTYPE;
 o public.billing_live_orders%ROWTYPE; owner_id uuid; n timestamptz;
BEGIN
 IF NOT coalesce((SELECT create_enabled AND recurring_enabled FROM public.billing_live_settings WHERE singleton),false) THEN RETURN NULL; END IF;
 SELECT user_id INTO owner_id FROM public.billing_subscriptions WHERE id=p_subscription_id;
 IF owner_id IS NULL THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('billing-renew:'||owner_id::text,0));
 SELECT * INTO u FROM public.user_usage_tiers WHERE user_id=owner_id FOR UPDATE;
 SELECT * INTO s FROM public.billing_subscriptions WHERE id=p_subscription_id FOR UPDATE;
 n:=clock_timestamp();
 IF NOT s.auto_renew OR s.status<>'active' OR s.next_charge_at IS NULL OR s.next_charge_at>n THEN RETURN NULL; END IF;
 IF u.user_id IS NULL OR u.is_suspended OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=owner_id AND room_deletion_requested_at IS NULL)
  OR u.access_source<>'purchase' OR u.unlimited_usage OR u.paid_access_until IS DISTINCT FROM s.paid_until
  OR (u.tier<>s.plan_id AND NOT(u.tier='free' AND u.paid_access_until<=n)) THEN
  UPDATE public.billing_subscriptions SET auto_renew=false,status='cancelled',cancel_reason='account_inactive',next_charge_at=NULL WHERE id=s.id; RETURN NULL;
 END IF;
 IF EXISTS(SELECT 1 FROM public.billing_checkout_details WHERE subscription_id=s.id AND due_at=s.next_charge_at) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.billing_live_orders other_order JOIN public.billing_checkout_details detail ON detail.order_id=other_order.id
  WHERE other_order.user_id=owner_id AND other_order.status='pending' AND other_order.product_id IN ('basic','premium')
  AND detail.phase='initial' AND detail.dispatch_state IS DISTINCT FROM 'failed') THEN RETURN NULL; END IF;
 SELECT * INTO STRICT p FROM public.billing_product_prices WHERE product_id=s.plan_id;
 IF p.amount_kopecks<>coalesce(s.last_billed_amount_kopecks,s.accepted_amount_kopecks) AND NOT EXISTS(SELECT 1 FROM public.billing_price_notices
  WHERE subscription_id=s.id AND price_revision=p.revision AND amount_kopecks=p.amount_kopecks AND delivered_at<=n-interval '10 days') THEN
  PERFORM public.queue_billing_notices(); RETURN NULL;
 END IF;
 INSERT INTO public.billing_live_orders(user_id,merchant_login,product_id,amount_kopecks,product_name,idempotency_key,created_at,expires_at,purchase_kind)
 VALUES(owner_id,s.merchant_login,s.plan_id,p.amount_kopecks,p.item_name,gen_random_uuid(),n,n+interval '1 hour','new_period') RETURNING * INTO o;
 INSERT INTO public.billing_checkout_details(order_id,subscription_id,phase,add_voice,base_amount_kopecks,voice_amount_kopecks,receipt_json,
  offer_version,offer_hash,recurring_text,fiscal_text,accepted_at,due_at,dispatch_state,dispatch_at,price_revision)
 VALUES(o.id,s.id,'renewal',false,p.amount_kopecks,0,jsonb_build_object('sno','usn_income','items',jsonb_build_array(public.billing_receipt_item(p.item_name,p.amount_kopecks)))::text,
  s.offer_version,s.offer_hash,s.recurring_text,s.fiscal_text,s.accepted_at,s.next_charge_at,'attempted',n,p.revision);
 -- If the process dies after commit, the uncertain attempt still has durable owner notifications.
 INSERT INTO public.billing_notification_outbox(channel,event,dedupe_key,order_id,available_at)
 SELECT c,'renewal_unknown',o.id::text,o.id,n+interval '10 minutes' FROM unnest(ARRAY['owner_email','owner_telegram']) c ON CONFLICT DO NOTHING;
 RETURN public.billing_checkout_snapshot(o.id)||jsonb_build_object('parent_invoice_id',s.parent_invoice_id,'user_id',s.user_id);
END$$;

CREATE FUNCTION public.mark_billing_dispatch(p_order_id uuid,p_state text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d public.billing_checkout_details%ROWTYPE; o public.billing_live_orders%ROWTYPE;
BEGIN
 IF p_state NOT IN ('accepted','unknown','failed','not_sent') OR p_state IS NULL THEN RAISE EXCEPTION 'invalid_dispatch_state'; END IF;
 SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id FOR UPDATE;
 SELECT * INTO d FROM public.billing_checkout_details WHERE order_id=p_order_id FOR UPDATE;
 IF o.status<>'pending' OR d.order_id IS NULL THEN RETURN; END IF;
 IF d.phase='initial' AND p_state<>'failed' THEN RETURN; END IF;
 IF d.dispatch_state IN ('failed','not_sent') THEN RETURN; END IF;
 IF p_state='not_sent' AND d.dispatch_state<>'attempted' THEN RAISE EXCEPTION 'cannot_discard_uncertain_payment'; END IF;
 UPDATE public.billing_checkout_details SET dispatch_state=p_state WHERE order_id=p_order_id;
 IF p_state='unknown' THEN PERFORM public.billing_owner_event('renewal_unknown',p_order_id); END IF;
 IF p_state IN ('failed','not_sent') THEN
  UPDATE public.billing_subscriptions SET auto_renew=false,status='failed',cancel_reason=p_state,next_charge_at=NULL WHERE id=d.subscription_id;
  UPDATE public.billing_live_orders SET expires_at=least(expires_at,clock_timestamp()) WHERE id=p_order_id;
  IF d.phase='initial' THEN RETURN; END IF;
  PERFORM public.billing_owner_event('renewal_failed',p_order_id);
  INSERT INTO public.billing_notification_outbox(channel,event,dedupe_key,user_id,subscription_id,order_id)
   VALUES('customer_email','renewal_failed',p_order_id::text,o.user_id,d.subscription_id,p_order_id) ON CONFLICT DO NOTHING;
 END IF;
END$$;

CREATE FUNCTION public.record_billing_provider_state(p_order_id uuid,p_state integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_state IS NOT NULL AND p_state NOT IN (-3,5,10,20,50,60,80,100) THEN RAISE EXCEPTION 'invalid_provider_state'; END IF;
 PERFORM 1 FROM public.billing_live_orders WHERE id=p_order_id FOR UPDATE;
 UPDATE public.billing_checkout_details SET provider_state=p_state,reconcile_checked_at=clock_timestamp() WHERE order_id=p_order_id;
 IF p_state=-3 AND EXISTS(SELECT 1 FROM public.billing_live_orders o JOIN public.billing_checkout_details d ON d.order_id=o.id
   WHERE o.id=p_order_id AND d.phase='initial' AND o.expires_at<clock_timestamp()-interval '15 minutes') THEN
  PERFORM public.mark_billing_dispatch(p_order_id,'failed'); RETURN;
 END IF;
 IF p_state IN (10,60) THEN PERFORM public.mark_billing_dispatch(p_order_id,'failed');
 ELSIF p_state=100 AND EXISTS(SELECT 1 FROM public.billing_live_orders WHERE id=p_order_id AND status='pending') THEN
  -- XML OutSum is merchant net settlement, NOT trusted original order amount. Request signed callback replay.
  PERFORM public.billing_owner_event('renewal_unknown',p_order_id);
 END IF;
END$$;

CREATE FUNCTION public.claim_billing_notification() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n public.billing_notification_outbox%ROWTYPE;
BEGIN
 SELECT * INTO n FROM public.billing_notification_outbox b WHERE delivered_at IS NULL AND attempts<20 AND available_at<=clock_timestamp()
 AND (leased_until IS NULL OR leased_until<clock_timestamp())
 AND (event<>'renewal_unknown' OR EXISTS(SELECT 1 FROM public.billing_live_orders o JOIN public.billing_checkout_details d ON d.order_id=o.id WHERE o.id=b.order_id AND o.status='pending' AND d.dispatch_state IS DISTINCT FROM 'failed' AND d.dispatch_state IS DISTINCT FROM 'not_sent'))
 AND (channel<>'customer_email' OR (user_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=b.user_id AND p.room_deletion_requested_at IS NULL)))
 AND (event NOT IN ('price_change','renewal_reminder') OR EXISTS(SELECT 1 FROM public.billing_subscriptions s WHERE s.id=b.subscription_id AND s.auto_renew AND s.status='active'))
 AND (event<>'price_change' OR EXISTS(SELECT 1 FROM public.billing_subscriptions s JOIN public.billing_product_prices p ON p.product_id=s.plan_id WHERE s.id=b.subscription_id AND p.revision=b.price_revision AND p.amount_kopecks=b.amount_kopecks AND p.amount_kopecks<>coalesce(s.last_billed_amount_kopecks,s.accepted_amount_kopecks)))
 AND (event<>'renewal_reminder' OR EXISTS(SELECT 1 FROM public.billing_subscriptions s JOIN public.billing_product_prices p ON p.product_id=s.plan_id WHERE s.id=b.subscription_id AND s.next_charge_at=b.target_due_at AND s.next_charge_at>clock_timestamp() AND p.revision=b.price_revision))
 ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.billing_notification_outbox SET lease_token=gen_random_uuid(),leased_until=clock_timestamp()+interval '1 minute',attempts=attempts+1 WHERE id=n.id RETURNING * INTO n;
 RETURN to_jsonb(n);
END$$;
CREATE FUNCTION public.finish_billing_notification(p_id uuid,p_token uuid,p_delivered boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n public.billing_notification_outbox%ROWTYPE; delivered timestamptz:=clock_timestamp();
BEGIN
 SELECT * INTO n FROM public.billing_notification_outbox WHERE id=p_id AND lease_token=p_token AND delivered_at IS NULL AND leased_until>delivered FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 IF p_delivered THEN
  UPDATE public.billing_notification_outbox SET delivered_at=delivered,lease_token=NULL,leased_until=NULL WHERE id=n.id;
  IF n.event='price_change' AND n.channel='customer_email' THEN
   INSERT INTO public.billing_price_notices(subscription_id,amount_kopecks,price_revision,delivered_at)
   VALUES(n.subscription_id,n.amount_kopecks,n.price_revision,delivered) ON CONFLICT DO NOTHING;
  END IF;
 ELSE
  UPDATE public.billing_notification_outbox SET available_at=delivered+interval '5 minutes',lease_token=NULL,leased_until=NULL WHERE id=n.id;
 END IF;
END$$;

REVOKE ALL ON FUNCTION public.billing_price_revision(),public.queue_billing_notices(),public.prepare_billing_renewal(uuid),
 public.mark_billing_dispatch(uuid,text),public.record_billing_provider_state(uuid,integer),public.claim_billing_notification(),public.finish_billing_notification(uuid,uuid,boolean)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.queue_billing_notices(),public.prepare_billing_renewal(uuid),public.mark_billing_dispatch(uuid,text),
 public.record_billing_provider_state(uuid,integer),public.claim_billing_notification(),public.finish_billing_notification(uuid,uuid,boolean) TO service_role;

-- Direct worker login is provisioned later by the operator, with membership ONLY in this non-login role.
-- Never give the scheduler the application database owner or service_role membership.
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='staysee_billing_worker') THEN CREATE ROLE staysee_billing_worker NOLOGIN; END IF; END$$;
-- The worker connects as the database's own user and switches to this role (SET ROLE). On the server (PostgreSQL 17) that user is not a
-- superuser and a role it creates is not switchable by it until it is granted (checked 02.12.2026: "permission denied to set role").
DO $$BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres') THEN GRANT staysee_billing_worker TO postgres; END IF; END$$;
GRANT USAGE ON SCHEMA public,auth TO staysee_billing_worker;
GRANT SELECT ON public.billing_subscriptions,public.billing_checkout_details,public.billing_live_orders,public.billing_notification_outbox,public.billing_product_prices,public.billing_price_notices TO staysee_billing_worker;
GRANT SELECT(id,email) ON auth.users TO staysee_billing_worker;
GRANT SELECT(user_id,is_suspended) ON public.user_usage_tiers TO staysee_billing_worker;
GRANT SELECT(id,room_deletion_requested_at) ON public.profiles TO staysee_billing_worker;
-- No direct worker table writes, no arbitrary grants or confirmation, no access to messages/memory.
CREATE POLICY billing_worker_read_subscriptions ON public.billing_subscriptions FOR SELECT TO staysee_billing_worker USING(true);
CREATE POLICY billing_worker_read_details ON public.billing_checkout_details FOR SELECT TO staysee_billing_worker USING(true);
CREATE POLICY billing_worker_read_orders ON public.billing_live_orders FOR SELECT TO staysee_billing_worker USING(true);
CREATE POLICY billing_worker_read_outbox ON public.billing_notification_outbox FOR SELECT TO staysee_billing_worker USING(true);
CREATE POLICY billing_worker_read_prices ON public.billing_product_prices FOR SELECT TO staysee_billing_worker USING(true);
CREATE POLICY billing_worker_read_price_notices ON public.billing_price_notices FOR SELECT TO staysee_billing_worker USING(true);
CREATE POLICY billing_worker_read_profile ON public.profiles FOR SELECT TO staysee_billing_worker USING(true);
CREATE POLICY billing_worker_read_usage ON public.user_usage_tiers FOR SELECT TO staysee_billing_worker USING(true);
GRANT EXECUTE ON FUNCTION public.queue_billing_notices(),public.prepare_billing_renewal(uuid),public.mark_billing_dispatch(uuid,text),
 public.record_billing_provider_state(uuid,integer),public.claim_billing_notification(),public.finish_billing_notification(uuid,uuid,boolean) TO staysee_billing_worker;

CREATE FUNCTION public.authorize_billing_dispatch(p_order_id uuid,p_backend_pid integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.billing_live_orders%ROWTYPE; d public.billing_checkout_details%ROWTYPE;
 s public.billing_subscriptions%ROWTYPE; u public.user_usage_tiers%ROWTYPE; owner_id uuid; ready boolean;
BEGIN
 IF pg_backend_pid() IS DISTINCT FROM p_backend_pid THEN RETURN false; END IF;
 SELECT user_id INTO owner_id FROM public.billing_live_orders WHERE id=p_order_id;
 IF owner_id IS NOT NULL THEN SELECT * INTO u FROM public.user_usage_tiers WHERE user_id=owner_id FOR UPDATE; END IF;
 SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id FOR UPDATE;
 SELECT * INTO d FROM public.billing_checkout_details WHERE order_id=p_order_id;
 SELECT * INTO s FROM public.billing_subscriptions WHERE id=d.subscription_id FOR UPDATE;
 ready:=o.status='pending' AND d.phase='renewal' AND d.dispatch_state='attempted' AND s.auto_renew AND s.status='active'
  AND u.user_id IS NOT NULL AND NOT u.is_suspended AND NOT u.unlimited_usage AND u.access_source='purchase'
  AND u.paid_access_until=d.due_at AND (u.tier=s.plan_id OR (u.tier='free' AND u.paid_access_until<=clock_timestamp()))
  AND EXISTS(SELECT 1 FROM public.profiles WHERE id=owner_id AND room_deletion_requested_at IS NULL)
  AND coalesce((SELECT create_enabled AND recurring_enabled FROM public.billing_live_settings WHERE singleton),false);
 IF ready IS NOT TRUE THEN PERFORM public.mark_billing_dispatch(p_order_id,'not_sent'); END IF;
 RETURN ready IS TRUE;
END$$;
REVOKE ALL ON FUNCTION public.authorize_billing_dispatch(uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorize_billing_dispatch(uuid,integer) TO staysee_billing_worker;
