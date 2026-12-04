-- 172: an abandoned first purchase must not block an invited friend for good.
-- Normal path is unchanged: the billing worker asks the provider after the deadline and closes the order (dispatch 'failed'),
-- which releases the first-order claim. This migration only adds a bound for the case where the provider never answers
-- definitively: 3 hours after the order's own payment deadline an unpaid initial order stops blocking a new first purchase.
-- The provider refuses payment after that deadline, so 3 hours is far beyond any payment in flight. Paid orders are never replaced,
-- and the inviter's reward is still tied to exactly one order (referral_links.first_order_id), so it cannot be earned twice.
CREATE FUNCTION public.referral_first_order_lapsed(p_order uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.billing_live_orders o JOIN public.billing_checkout_details d ON d.order_id=o.id
  WHERE o.id=p_order AND o.status='pending' AND o.paid_at IS NULL AND d.phase='initial' AND o.expires_at<clock_timestamp()-interval '3 hours')
$$;
REVOKE ALL ON FUNCTION public.referral_first_order_lapsed(uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

-- Wallet: the friend is shown as eligible for the welcome discount again once the abandoned order has lapsed.
CREATE OR REPLACE FUNCTION public.get_my_referral_wallet() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid:=auth.uid(); w public.referral_wallets%ROWTYPE; active boolean; own_code text;
BEGIN
 IF owner_id IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_usage_tiers u JOIN public.profiles p ON p.id=u.user_id WHERE u.user_id=owner_id AND NOT u.is_suspended AND p.room_deletion_requested_at IS NULL) THEN RAISE EXCEPTION 'account_inactive'; END IF;
 SELECT enabled INTO active FROM public.referral_settings WHERE singleton;
 IF active THEN
  INSERT INTO public.referral_codes(user_id,code) VALUES(owner_id,replace(gen_random_uuid()::text,'-','')) ON CONFLICT(user_id) DO NOTHING;
 END IF;
 SELECT code INTO own_code FROM public.referral_codes WHERE user_id=owner_id;
 SELECT * INTO w FROM public.referral_wallets WHERE user_id=owner_id;
 RETURN jsonb_build_object('enabled',active,'code',own_code,'availableKopecks',coalesce(w.free_kopecks,0),'pendingKopecks',coalesce(w.pending_kopecks,0),
  'reservedKopecks',coalesce(w.reserved_kopecks,0),'invitationCount',(SELECT count(*) FROM public.referral_links WHERE inviter_id=owner_id),
  'welcomeEligible',active AND EXISTS(SELECT 1 FROM public.referral_links WHERE user_id=owner_id AND inviter_id IS NOT NULL AND (first_order_id IS NULL OR public.referral_first_order_lapsed(first_order_id)))
   AND NOT EXISTS(SELECT 1 FROM public.user_usage_tiers WHERE user_id=owner_id AND first_real_purchase_at IS NOT NULL));
END$$;

-- Quote: the welcome discount is offered again for a lapsed first order.
CREATE OR REPLACE FUNCTION public.quote_referral_checkout(p_user_id uuid,p_product_id text,p_add_voice boolean,p_use_bonuses boolean)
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
 IF EXISTS(SELECT 1 FROM public.referral_links WHERE user_id=p_user_id AND inviter_id IS NOT NULL AND (first_order_id IS NULL OR public.referral_first_order_lapsed(first_order_id)))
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

-- Checkout: a lapsed unpaid first order no longer blocks, and the new order takes over the first-order claim.
CREATE OR REPLACE FUNCTION public.create_referral_billing_checkout(p_user_id uuid,p_product_id text,p_idempotency_key uuid,p_merchant_login text,p_add_voice boolean,p_offer_hash text,p_recurring_text text,p_fiscal_text text,p_quote_id uuid,p_use_bonuses boolean,p_admissions_enabled boolean DEFAULT true)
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
 IF first_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.billing_live_orders WHERE id=first_id AND paid_at IS NOT NULL) AND NOT public.referral_first_order_lapsed(first_id) THEN RAISE EXCEPTION 'referral_first_order_pending'; END IF;
 IF (q.welcome_kopecks>0) IS DISTINCT FROM (EXISTS(SELECT 1 FROM public.referral_links WHERE user_id=p_user_id AND inviter_id IS NOT NULL AND (first_order_id IS NULL OR public.referral_first_order_lapsed(first_order_id)))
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
 UPDATE public.referral_links SET first_order_id=(o->>'id')::uuid WHERE user_id=p_user_id AND (first_order_id IS NULL OR public.referral_first_order_lapsed(first_order_id));
 RETURN public.billing_checkout_snapshot((o->>'id')::uuid)||jsonb_build_object('referral_pricing',public.referral_quote_json(q.id));
END$$;
