ALTER FUNCTION public.prepare_billing_renewal(uuid) RENAME TO billing_prepare_pre_referral;
REVOKE ALL ON FUNCTION public.billing_prepare_pre_referral(uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
CREATE FUNCTION public.prepare_billing_renewal(p_subscription_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid; s public.billing_subscriptions%ROWTYPE; r public.referral_reservations%ROWTYPE; p public.billing_product_prices%ROWTYPE; o jsonb; net integer;
BEGIN
 SELECT user_id INTO owner_id FROM public.billing_subscriptions WHERE id=p_subscription_id;
 IF owner_id IS NULL THEN RETURN NULL; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||owner_id::text,0));
 PERFORM 1 FROM public.user_usage_tiers WHERE user_id=owner_id FOR UPDATE;
 SELECT * INTO s FROM public.billing_subscriptions WHERE id=p_subscription_id FOR UPDATE;
 SELECT * INTO r FROM public.referral_reservations WHERE subscription_id=s.id AND order_id IS NULL AND status='reserved' FOR UPDATE;
 IF r.id IS NOT NULL THEN
  SELECT * INTO STRICT p FROM public.billing_product_prices WHERE product_id=s.plan_id;
  IF r.due_at IS DISTINCT FROM s.next_charge_at OR r.price_revision<>p.revision OR r.amount_kopecks>p.amount_kopecks::bigint*30/100 THEN RAISE EXCEPTION 'referral_renewal_quote_changed'; END IF;
 END IF;
 o:=public.billing_prepare_pre_referral(p_subscription_id);
 IF o IS NULL OR r.id IS NULL THEN RETURN o; END IF;
 net:=p.amount_kopecks-r.amount_kopecks;
 INSERT INTO public.billing_order_discounts(order_id,gross_kopecks,bonus_kopecks,payable_kopecks,base_gross_kopecks,voice_gross_kopecks)
 VALUES((o->>'id')::uuid,p.amount_kopecks,r.amount_kopecks,net,p.amount_kopecks,0);
 UPDATE public.referral_reservations SET order_id=(o->>'id')::uuid WHERE id=r.id;
 UPDATE public.billing_live_orders SET amount_kopecks=net WHERE id=(o->>'id')::uuid;
 UPDATE public.billing_checkout_details SET base_amount_kopecks=net,
  receipt_json=jsonb_build_object('sno','usn_income','items',jsonb_build_array(public.billing_receipt_item(p.item_name,net)))::text WHERE order_id=(o->>'id')::uuid;
 RETURN public.billing_checkout_snapshot((o->>'id')::uuid)||jsonb_build_object('parent_invoice_id',s.parent_invoice_id,'user_id',s.user_id);
END$$;
REVOKE ALL ON FUNCTION public.prepare_billing_renewal(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_billing_renewal(uuid) TO staysee_billing_worker;

CREATE OR REPLACE FUNCTION public.referral_release(p_reservation uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.referral_reservations%ROWTYPE;
BEGIN
 SELECT * INTO r FROM public.referral_reservations WHERE id=p_reservation FOR UPDATE;
 IF NOT FOUND OR r.status<>'reserved' THEN RETURN; END IF;
 IF r.order_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.billing_live_orders o LEFT JOIN public.billing_checkout_details d ON d.order_id=o.id WHERE o.id=r.order_id AND (o.paid_at IS NOT NULL OR o.status='pending' AND (d.phase='initial' AND d.dispatch_state IS DISTINCT FROM 'failed' OR d.phase='renewal' AND d.dispatch_state NOT IN ('failed','not_sent')))) THEN RAISE EXCEPTION 'referral_order_unresolved'; END IF;
 IF r.user_id IS NOT NULL THEN PERFORM public.referral_write(r.user_id,'release:'||r.id::text,r.amount_kopecks,0,-r.amount_kopecks,'release',r.order_id); END IF;
 UPDATE public.referral_reservations SET status='released' WHERE id=r.id;
END$$;
CREATE FUNCTION public.referral_subscription_stopped() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r uuid;
BEGIN
 IF NEW.status='active' AND NEW.auto_renew THEN RETURN NEW; END IF;
 FOR r IN SELECT id FROM public.referral_reservations WHERE subscription_id=NEW.id AND order_id IS NULL AND status='reserved' ORDER BY id LOOP
  PERFORM public.referral_release(r);
 END LOOP;
 RETURN NEW;
END$$;
CREATE TRIGGER referral_subscription_stopped AFTER UPDATE OF status,auto_renew ON public.billing_subscriptions FOR EACH ROW EXECUTE FUNCTION public.referral_subscription_stopped();
CREATE FUNCTION public.referral_dispatch_closed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r uuid;
BEGIN
 IF NEW.dispatch_state NOT IN ('failed','not_sent') OR NEW.dispatch_state IS NOT DISTINCT FROM OLD.dispatch_state THEN RETURN NEW; END IF;
 FOR r IN SELECT id FROM public.referral_reservations WHERE order_id=NEW.order_id AND status='reserved' ORDER BY id LOOP PERFORM public.referral_release(r); END LOOP;
 -- Only a definitive provider failure (not timeout/expiry) may release an unpaid first-purchase claim.
 UPDATE public.referral_links SET first_order_id=NULL WHERE first_order_id=NEW.order_id
  AND NOT EXISTS(SELECT 1 FROM public.billing_live_orders WHERE id=NEW.order_id AND paid_at IS NOT NULL);
 RETURN NEW;
END$$;
CREATE TRIGGER referral_dispatch_closed AFTER UPDATE OF dispatch_state ON public.billing_checkout_details FOR EACH ROW EXECUTE FUNCTION public.referral_dispatch_closed();

CREATE FUNCTION public.get_my_referral_renewal(p_subscription_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.billing_subscriptions%ROWTYPE; r public.referral_reservations%ROWTYPE; price integer;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 SELECT * INTO s FROM public.billing_subscriptions WHERE id=p_subscription_id AND user_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'subscription_not_found'; END IF;
 SELECT amount_kopecks INTO price FROM public.billing_product_prices WHERE product_id=s.plan_id;
 SELECT * INTO r FROM public.referral_reservations WHERE subscription_id=s.id AND status='reserved' AND due_at=s.next_charge_at ORDER BY created_at DESC LIMIT 1;
 RETURN jsonb_build_object('subscriptionId',s.id,'priceKopecks',price,'reservedKopecks',coalesce(r.amount_kopecks,0),'payableKopecks',price-coalesce(r.amount_kopecks,0),'selected',r.id IS NOT NULL,'nextChargeAt',s.next_charge_at);
END$$;
REVOKE ALL ON FUNCTION public.get_my_referral_renewal(uuid),public.referral_subscription_stopped(),public.referral_dispatch_closed() FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.get_my_referral_renewal(uuid) TO authenticated;

-- Keep the undiscounted value for the existing price-notice validity fence.
ALTER TABLE public.billing_notification_outbox ADD COLUMN referral_bonus_kopecks integer NOT NULL DEFAULT 0 CHECK(referral_bonus_kopecks>=0);
CREATE FUNCTION public.referral_notice_discount() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.event='renewal_reminder' THEN
  NEW.referral_bonus_kopecks:=coalesce((SELECT r.amount_kopecks FROM public.referral_reservations r WHERE r.subscription_id=NEW.subscription_id AND r.due_at=NEW.target_due_at AND r.price_revision=NEW.price_revision AND r.status='reserved' LIMIT 1),0);
 END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER referral_notice_discount BEFORE INSERT OR UPDATE ON public.billing_notification_outbox FOR EACH ROW EXECUTE FUNCTION public.referral_notice_discount();
REVOKE ALL ON FUNCTION public.referral_notice_discount() FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
