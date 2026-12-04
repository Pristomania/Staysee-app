-- 167: versioned checkout integration; program remains OFF after installation.
ALTER TABLE public.billing_order_discounts ADD COLUMN quote_id uuid UNIQUE,
 ADD COLUMN base_gross_kopecks integer NOT NULL,
 ADD COLUMN voice_gross_kopecks integer NOT NULL;
CREATE TABLE public.referral_quotes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid REFERENCES auth.users ON DELETE CASCADE,
 product_id text NOT NULL REFERENCES public.billing_product_prices,add_voice boolean NOT NULL,use_bonuses boolean NOT NULL,
 gross_kopecks integer NOT NULL,welcome_kopecks integer NOT NULL,bonus_kopecks integer NOT NULL,payable_kopecks integer NOT NULL,
 base_gross_kopecks integer NOT NULL,voice_gross_kopecks integer NOT NULL,price_revision bigint NOT NULL,voice_revision bigint,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '10 minutes'
);
ALTER TABLE public.referral_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_quotes FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
CREATE TABLE public.referral_refund_totals(
 order_id uuid PRIMARY KEY REFERENCES public.billing_live_orders ON DELETE RESTRICT,
 cumulative_kopecks integer NOT NULL CHECK(cumulative_kopecks>=0),restored_kopecks integer NOT NULL DEFAULT 0,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.referral_refund_audit(
 reference text PRIMARY KEY,order_id uuid NOT NULL REFERENCES public.billing_live_orders ON DELETE RESTRICT,
 cumulative_kopecks integer NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.referral_refund_totals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_refund_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_refund_totals,public.referral_refund_audit FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

CREATE FUNCTION public.referral_quote_json(p_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('id',q.id,'productId',q.product_id,'addVoice',q.add_voice,'grossKopecks',q.gross_kopecks,
  'welcomeDiscountKopecks',q.welcome_kopecks,'bonusDiscountKopecks',q.bonus_kopecks,'payableKopecks',q.payable_kopecks,
  'expiresAt',q.expires_at,'renewalPriceKopecks',CASE WHEN q.product_id IN ('basic','premium') THEN q.base_gross_kopecks ELSE NULL END)
 FROM public.referral_quotes q WHERE q.id=p_id
$$;
CREATE FUNCTION public.quote_referral_checkout(p_user_id uuid,p_product_id text,p_add_voice boolean,p_use_bonuses boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.billing_product_prices%ROWTYPE; v public.billing_product_prices%ROWTYPE; gross bigint; welcome integer:=0; bonus integer:=0; free bigint; q uuid;
BEGIN
 IF NOT coalesce((SELECT enabled FROM public.referral_settings WHERE singleton),false) THEN RAISE EXCEPTION 'referrals_disabled'; END IF;
 IF p_add_voice IS NULL OR p_use_bonuses IS NULL OR p_user_id IS NULL OR (p_add_voice AND p_product_id NOT IN ('basic','premium')) THEN RAISE EXCEPTION 'invalid_order_input'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_usage_tiers u JOIN public.profiles x ON x.id=u.user_id WHERE u.user_id=p_user_id AND NOT u.is_suspended AND x.room_deletion_requested_at IS NULL) THEN RAISE EXCEPTION 'account_inactive'; END IF;
 SELECT * INTO STRICT p FROM public.billing_product_prices WHERE product_id=p_product_id;
 IF p_add_voice THEN SELECT * INTO STRICT v FROM public.billing_product_prices WHERE product_id='voice60'; END IF;
 gross:=p.amount_kopecks::bigint+CASE WHEN p_add_voice THEN v.amount_kopecks ELSE 0 END;
 IF gross>1000000000 THEN RAISE EXCEPTION 'invalid_money'; END IF;
 IF EXISTS(SELECT 1 FROM public.referral_links WHERE user_id=p_user_id AND inviter_id IS NOT NULL AND first_order_id IS NULL)
  AND NOT EXISTS(SELECT 1 FROM public.user_usage_tiers WHERE user_id=p_user_id AND first_real_purchase_at IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM public.billing_live_orders WHERE user_id=p_user_id AND paid_at IS NOT NULL) THEN welcome:=gross*5/100; END IF;
 IF welcome>0 AND p_use_bonuses THEN RAISE EXCEPTION 'discounts_cannot_stack'; END IF;
 IF p_use_bonuses THEN
  SELECT free_kopecks INTO free FROM public.referral_wallets WHERE user_id=p_user_id;
  bonus:=least(greatest(coalesce(free,0),0),gross*30/100);
 END IF;
 IF (SELECT count(*) FROM public.referral_quotes WHERE user_id=p_user_id AND created_at>clock_timestamp()-interval '1 minute')>=20 THEN RAISE EXCEPTION 'too_many_quotes'; END IF;
 INSERT INTO public.referral_quotes(user_id,product_id,add_voice,use_bonuses,gross_kopecks,welcome_kopecks,bonus_kopecks,payable_kopecks,base_gross_kopecks,voice_gross_kopecks,price_revision,voice_revision)
 VALUES(p_user_id,p_product_id,p_add_voice,p_use_bonuses,gross,welcome,bonus,gross-welcome-bonus,p.amount_kopecks,CASE WHEN p_add_voice THEN v.amount_kopecks ELSE 0 END,p.revision,v.revision) RETURNING id INTO q;
 RETURN public.referral_quote_json(q);
END$$;

ALTER FUNCTION public.create_billing_checkout(uuid,text,uuid,text,boolean,text,text,text) RENAME TO billing_create_pre_referral;
REVOKE ALL ON FUNCTION public.billing_create_pre_referral(uuid,text,uuid,text,boolean,text,text,text) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
CREATE FUNCTION public.create_billing_checkout(p_user_id uuid,p_product_id text,p_idempotency_key uuid,p_merchant_login text,p_add_voice boolean,p_offer_hash text,p_recurring_text text,p_fiscal_text text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||p_user_id::text,0));
 IF coalesce((SELECT enabled FROM public.referral_settings WHERE singleton),false)
  AND EXISTS(SELECT 1 FROM public.referral_links WHERE user_id=p_user_id AND inviter_id IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM public.user_usage_tiers WHERE user_id=p_user_id AND first_real_purchase_at IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM public.billing_live_orders WHERE user_id=p_user_id AND idempotency_key=p_idempotency_key) THEN RAISE EXCEPTION 'referral_client_update_required'; END IF;
 RETURN public.billing_create_pre_referral(p_user_id,p_product_id,p_idempotency_key,p_merchant_login,p_add_voice,p_offer_hash,p_recurring_text,p_fiscal_text);
END$$;
GRANT EXECUTE ON FUNCTION public.create_billing_checkout(uuid,text,uuid,text,boolean,text,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.create_billing_checkout(uuid,text,uuid,text,boolean,text,text,text) FROM PUBLIC,anon,authenticated,staysee_billing_worker;

CREATE FUNCTION public.create_referral_billing_checkout(p_user_id uuid,p_product_id text,p_idempotency_key uuid,p_merchant_login text,p_add_voice boolean,p_offer_hash text,p_recurring_text text,p_fiscal_text text,p_quote_id uuid,p_use_bonuses boolean,p_admissions_enabled boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.referral_quotes%ROWTYPE; old public.billing_live_orders%ROWTYPE; d public.billing_order_discounts%ROWTYPE; o jsonb; first_id uuid; r uuid; discount integer; base_net integer; voice_net integer; free bigint;
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||p_user_id::text,0));
 PERFORM 1 FROM public.user_usage_tiers WHERE user_id=p_user_id FOR UPDATE;
 SELECT * INTO old FROM public.billing_live_orders WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND idempotency_key=p_idempotency_key;
 IF FOUND THEN
  SELECT * INTO d FROM public.billing_order_discounts WHERE order_id=old.id;
  SELECT * INTO q FROM public.referral_quotes WHERE id=d.quote_id;
  IF d.order_id IS NULL OR d.quote_id IS DISTINCT FROM p_quote_id OR q.use_bonuses IS DISTINCT FROM p_use_bonuses THEN RAISE EXCEPTION 'idempotency_conflict'; END IF;
  -- Existing frozen checkout still validates its original consent and input.
  o:=public.billing_create_pre_referral(p_user_id,p_product_id,p_idempotency_key,p_merchant_login,p_add_voice,p_offer_hash,p_recurring_text,p_fiscal_text);
  RETURN o||jsonb_build_object('referral_pricing',public.referral_quote_json(q.id));
 END IF;
 IF p_admissions_enabled IS DISTINCT FROM true OR NOT coalesce((SELECT enabled FROM public.referral_settings WHERE singleton),false) THEN RAISE EXCEPTION 'referrals_disabled'; END IF;
 SELECT * INTO q FROM public.referral_quotes WHERE id=p_quote_id AND user_id=p_user_id FOR UPDATE;
 IF NOT FOUND OR q.expires_at<=clock_timestamp() OR q.product_id IS DISTINCT FROM p_product_id OR q.add_voice IS DISTINCT FROM p_add_voice OR q.use_bonuses IS DISTINCT FROM p_use_bonuses THEN RAISE EXCEPTION 'referral_quote_invalid'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.billing_product_prices WHERE product_id=q.product_id AND revision=q.price_revision AND amount_kopecks=q.base_gross_kopecks)
  OR q.add_voice AND NOT EXISTS(SELECT 1 FROM public.billing_product_prices WHERE product_id='voice60' AND revision=q.voice_revision AND amount_kopecks=q.voice_gross_kopecks) THEN RAISE EXCEPTION 'referral_quote_changed'; END IF;
 SELECT first_order_id INTO first_id FROM public.referral_links WHERE user_id=p_user_id FOR UPDATE;
 IF first_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.billing_live_orders WHERE id=first_id AND paid_at IS NOT NULL) THEN RAISE EXCEPTION 'referral_first_order_pending'; END IF;
 IF (q.welcome_kopecks>0) IS DISTINCT FROM (EXISTS(SELECT 1 FROM public.referral_links WHERE user_id=p_user_id AND inviter_id IS NOT NULL AND first_order_id IS NULL)
  AND NOT EXISTS(SELECT 1 FROM public.user_usage_tiers WHERE user_id=p_user_id AND first_real_purchase_at IS NOT NULL)) THEN RAISE EXCEPTION 'referral_quote_changed'; END IF;
 INSERT INTO public.referral_wallets(user_id) VALUES(p_user_id) ON CONFLICT DO NOTHING;
 SELECT free_kopecks INTO free FROM public.referral_wallets WHERE user_id=p_user_id FOR UPDATE;
 IF q.bonus_kopecks>greatest(free,0) THEN RAISE EXCEPTION 'referral_quote_changed'; END IF;
 o:=public.billing_create_pre_referral(p_user_id,p_product_id,p_idempotency_key,p_merchant_login,p_add_voice,p_offer_hash,p_recurring_text,p_fiscal_text);
 discount:=q.welcome_kopecks+q.bonus_kopecks;
 base_net:=q.base_gross_kopecks-(discount::bigint*q.base_gross_kopecks/q.gross_kopecks)::integer;
 voice_net:=q.payable_kopecks-base_net;
 INSERT INTO public.billing_order_discounts(order_id,quote_id,gross_kopecks,welcome_kopecks,bonus_kopecks,payable_kopecks,base_gross_kopecks,voice_gross_kopecks)
 VALUES((o->>'id')::uuid,q.id,q.gross_kopecks,q.welcome_kopecks,q.bonus_kopecks,q.payable_kopecks,q.base_gross_kopecks,q.voice_gross_kopecks);
 UPDATE public.billing_live_orders SET amount_kopecks=q.payable_kopecks WHERE id=(o->>'id')::uuid;
 UPDATE public.billing_checkout_details SET base_amount_kopecks=base_net,voice_amount_kopecks=voice_net,
  receipt_json=jsonb_build_object('sno','usn_income','items',jsonb_build_array(public.billing_receipt_item(o->>'product_name',base_net))||CASE WHEN q.add_voice THEN jsonb_build_array(public.billing_receipt_item((SELECT item_name FROM public.billing_product_prices WHERE product_id='voice60'),voice_net)) ELSE '[]'::jsonb END)::text WHERE order_id=(o->>'id')::uuid;
 IF q.bonus_kopecks>0 THEN
  INSERT INTO public.referral_reservations(user_id,order_id,amount_kopecks) VALUES(p_user_id,(o->>'id')::uuid,q.bonus_kopecks) RETURNING id INTO r;
  PERFORM public.referral_write(p_user_id,'reserve:'||r::text,-q.bonus_kopecks,0,q.bonus_kopecks,'reserve',(o->>'id')::uuid);
 END IF;
 UPDATE public.referral_links SET first_order_id=(o->>'id')::uuid WHERE user_id=p_user_id AND first_order_id IS NULL;
 RETURN public.billing_checkout_snapshot((o->>'id')::uuid)||jsonb_build_object('referral_pricing',public.referral_quote_json(q.id));
END$$;

-- Preserve the proven confirmation machinery, then atomically settle its referral side effects.
ALTER FUNCTION public.confirm_billing_live_order(uuid,integer) RENAME TO billing_confirm_pre_referral;
REVOKE ALL ON FUNCTION public.billing_confirm_pre_referral(uuid,integer) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
CREATE FUNCTION public.confirm_billing_live_order(p_order_id uuid,p_amount_kopecks integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; o public.billing_live_orders%ROWTYPE; d public.billing_order_discounts%ROWTYPE; r public.referral_reservations%ROWTYPE; detail public.billing_checkout_details%ROWTYPE; inviter uuid; reward uuid; amount integer; terminal boolean;
BEGIN
 SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id;
 SELECT * INTO detail FROM public.billing_checkout_details WHERE order_id=p_order_id;
 -- Preserve lock order of normal confirmation. A child callback never waits on the worker's session advisory lock.
 IF detail.phase='initial' AND o.user_id IS NOT NULL THEN PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||o.user_id::text,0)); END IF;
 IF o.user_id IS NOT NULL THEN PERFORM 1 FROM public.user_usage_tiers WHERE user_id=o.user_id FOR UPDATE; END IF;
 SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id FOR UPDATE;
 SELECT * INTO detail FROM public.billing_checkout_details WHERE order_id=p_order_id;
 SELECT * INTO d FROM public.billing_order_discounts WHERE order_id=p_order_id;
 terminal:=d.order_id IS NOT NULL AND detail.dispatch_state IN ('failed','not_sent');
 IF terminal AND o.status='pending' THEN
  IF p_amount_kopecks IS DISTINCT FROM o.amount_kopecks THEN RAISE EXCEPTION 'amount_mismatch'; END IF;
  UPDATE public.billing_live_orders SET paid_at=clock_timestamp(),status='paid_unfulfilled',fulfillment_reason='terminal_payment_conflict' WHERE id=o.id;
  IF o.user_id IS NOT NULL THEN UPDATE public.user_usage_tiers SET first_real_purchase_at=coalesce(first_real_purchase_at,clock_timestamp()) WHERE user_id=o.user_id; END IF;
  PERFORM public.billing_owner_event('paid_unfulfilled',o.id);
  RETURN jsonb_build_object('status','paid_unfulfilled','duplicate',false,'reason','terminal_payment_conflict');
 END IF;
 result:=public.billing_confirm_pre_referral(p_order_id,p_amount_kopecks);
 IF result->>'status' NOT IN ('applied','paid_unfulfilled') OR coalesce((result->>'duplicate')::boolean,false) THEN RETURN result; END IF;
 SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id;
 SELECT * INTO d FROM public.billing_order_discounts WHERE order_id=o.id;
 IF d.order_id IS NULL THEN RETURN result; END IF;
 SELECT * INTO r FROM public.referral_reservations WHERE order_id=o.id AND status='reserved' FOR UPDATE;
 IF FOUND AND r.user_id IS NOT NULL THEN
  PERFORM public.referral_write(r.user_id,'spend:'||r.id::text,0,0,-r.amount_kopecks,'spend',o.id);
  UPDATE public.referral_reservations SET status='spent' WHERE id=r.id;
 END IF;
 IF result->>'status'<>'applied' THEN RETURN result; END IF;
 -- This is the ordinary underlying price accepted for renewal, not first-purchase debit.
 UPDATE public.billing_subscriptions SET last_billed_amount_kopecks=d.base_gross_kopecks WHERE last_order_id=o.id;
 SELECT inviter_id INTO inviter FROM public.referral_links WHERE user_id=o.user_id AND first_order_id=o.id;
 IF inviter IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.billing_live_orders WHERE user_id=o.user_id AND paid_at IS NOT NULL AND id<>o.id) THEN
  amount:=o.amount_kopecks::bigint*5/100;
  INSERT INTO public.referral_rewards(order_id,beneficiary_id,amount_kopecks,available_at) VALUES(o.id,inviter,amount,o.paid_at+interval '72 hours') RETURNING id INTO reward;
  PERFORM public.referral_write(inviter,'pending:'||reward::text,0,amount,0,'pending',o.id);
 END IF;
 RETURN result;
END$$;
REVOKE ALL ON FUNCTION public.confirm_billing_live_order(uuid,integer) FROM PUBLIC,anon,authenticated,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.confirm_billing_live_order(uuid,integer) TO service_role;

CREATE FUNCTION public.apply_referral_refund(p_order_id uuid,p_cumulative_refunded_kopecks bigint,p_operator_reference text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.billing_live_orders%ROWTYPE; reward public.referral_rewards%ROWTYPE; prior public.referral_refund_totals%ROWTYPE; audit public.referral_refund_audit%ROWTYPE; d public.billing_order_discounts%ROWTYPE; target bigint; delta bigint; restore bigint;
BEGIN
 SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND OR o.paid_at IS NULL THEN RAISE EXCEPTION 'refund_order_not_paid'; END IF;
 IF p_cumulative_refunded_kopecks IS NULL OR p_cumulative_refunded_kopecks<0 OR p_cumulative_refunded_kopecks>o.amount_kopecks OR p_operator_reference IS NULL OR p_operator_reference!~'^[A-Za-z0-9][A-Za-z0-9:_.-]{7,164}$' THEN RAISE EXCEPTION 'invalid_referral_refund'; END IF;
 SELECT * INTO audit FROM public.referral_refund_audit WHERE reference=p_operator_reference;
 IF FOUND THEN
  IF audit.order_id<>o.id OR audit.cumulative_kopecks<>p_cumulative_refunded_kopecks THEN RAISE EXCEPTION 'referral_idempotency_conflict'; END IF;
  RETURN jsonb_build_object('recorded',true,'duplicate',true);
 END IF;
 SELECT * INTO prior FROM public.referral_refund_totals WHERE order_id=o.id;
 IF p_cumulative_refunded_kopecks<coalesce(prior.cumulative_kopecks,0) THEN RAISE EXCEPTION 'refund_total_cannot_decrease'; END IF;
 SELECT * INTO reward FROM public.referral_rewards WHERE order_id=o.id FOR UPDATE;
 IF FOUND AND reward.beneficiary_id IS NOT NULL THEN
  target:=(o.amount_kopecks-p_cumulative_refunded_kopecks)*5/100;
  delta:=reward.amount_kopecks-target;
  IF delta<>0 THEN
   PERFORM public.referral_write(reward.beneficiary_id,'reward-refund:'||p_operator_reference,CASE WHEN reward.matured THEN -delta ELSE 0 END,CASE WHEN reward.matured THEN 0 ELSE -delta END,0,'refund',o.id);
   UPDATE public.referral_rewards SET amount_kopecks=target,refunded_kopecks=p_cumulative_refunded_kopecks WHERE id=reward.id;
  END IF;
 END IF;
 SELECT * INTO d FROM public.billing_order_discounts WHERE order_id=o.id;
 IF d.bonus_kopecks>0 AND o.user_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.referral_reservations WHERE order_id=o.id AND status='spent') THEN
  restore:=CASE WHEN p_cumulative_refunded_kopecks=o.amount_kopecks THEN d.bonus_kopecks ELSE d.bonus_kopecks::bigint*p_cumulative_refunded_kopecks/o.amount_kopecks END;
  delta:=restore-coalesce(prior.restored_kopecks,0);
  IF delta>0 THEN PERFORM public.referral_write(o.user_id,'bonus-refund:'||p_operator_reference,delta,0,0,'refund',o.id); END IF;
 END IF;
 INSERT INTO public.referral_refund_totals(order_id,cumulative_kopecks,restored_kopecks) VALUES(o.id,p_cumulative_refunded_kopecks,coalesce(restore,0)) ON CONFLICT(order_id) DO UPDATE SET cumulative_kopecks=excluded.cumulative_kopecks,restored_kopecks=excluded.restored_kopecks,updated_at=clock_timestamp();
 INSERT INTO public.referral_refund_audit(reference,order_id,cumulative_kopecks) VALUES(p_operator_reference,o.id,p_cumulative_refunded_kopecks);
 RETURN jsonb_build_object('recorded',true,'duplicate',false);
END$$;
-- Root and existing verified admin full-refund path both receive atomic bonus correction.
ALTER FUNCTION public.record_full_manual_billing_refund(uuid,uuid,text,integer,text) RENAME TO billing_refund_pre_referral;
CREATE FUNCTION public.record_full_manual_billing_refund(p_order_id uuid,p_expected_user uuid,p_expected_invoice text,p_amount_kopecks integer,p_operator_reference text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 result:=public.billing_refund_pre_referral(p_order_id,p_expected_user,p_expected_invoice,p_amount_kopecks,p_operator_reference);
 PERFORM public.apply_referral_refund(p_order_id,p_amount_kopecks,'full:'||p_operator_reference);
 RETURN result;
END$$;
REVOKE ALL ON FUNCTION public.record_full_manual_billing_refund(uuid,uuid,text,integer,text),public.billing_refund_pre_referral(uuid,uuid,text,integer,text),public.apply_referral_refund(uuid,bigint,text),public.referral_quote_json(uuid),public.quote_referral_checkout(uuid,text,boolean,boolean),public.create_referral_billing_checkout(uuid,text,uuid,text,boolean,text,text,text,uuid,boolean,boolean) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.quote_referral_checkout(uuid,text,boolean,boolean),public.create_referral_billing_checkout(uuid,text,uuid,text,boolean,text,text,text,uuid,boolean,boolean) TO service_role;
