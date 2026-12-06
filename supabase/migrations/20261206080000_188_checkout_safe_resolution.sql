-- Prospective only: never extend a signed old invoice or change renewal deadlines.
CREATE OR REPLACE FUNCTION public.set_initial_checkout_deadline() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.phase='initial' THEN
  UPDATE public.billing_live_orders SET expires_at=least(expires_at,created_at+interval '60 minutes')
   WHERE id=NEW.order_id AND mode='live' AND merchant_login='StaySee_AI';
 END IF;
 RETURN NEW;
END$$;

-- Missing callback is not evidence of no payment. Grace uses the actual saved
-- deadline, including historical58minute invoices. A fresh lookup is required.
CREATE OR REPLACE FUNCTION public.record_billing_provider_state(p_order_id uuid,p_state integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.billing_live_orders%ROWTYPE; d public.billing_checkout_details%ROWTYPE;
BEGIN
 IF p_state IS NOT NULL AND p_state NOT IN (-3,5,10,20,50,60,80,100) THEN RAISE EXCEPTION 'invalid_provider_state'; END IF;
 SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id FOR UPDATE;
 SELECT * INTO d FROM public.billing_checkout_details WHERE order_id=p_order_id FOR UPDATE;
 IF (d.provider_state IN (50,80,100) AND (p_state IS NULL OR p_state IN (-3,5,10,20,60)))
  OR (d.provider_state=20 AND (p_state IS NULL OR p_state IN (-3,5))) THEN
  UPDATE public.billing_checkout_details SET reconcile_checked_at=clock_timestamp() WHERE order_id=p_order_id;
  RETURN;
 END IF;
 IF d.phase IS DISTINCT FROM 'initial' THEN
  PERFORM public.billing_record_state_pre_deadline(p_order_id,p_state); RETURN;
 END IF;
 UPDATE public.billing_checkout_details SET provider_state=p_state,reconcile_checked_at=clock_timestamp() WHERE order_id=p_order_id;
 IF o.status<>'pending' OR o.paid_at IS NOT NULL OR d.dispatch_state='failed' THEN RETURN; END IF;
 IF o.expires_at+interval '2 minutes'<=clock_timestamp() THEN
  IF p_state IN (-3,10,60) THEN PERFORM public.mark_billing_dispatch(p_order_id,'failed');
  ELSE PERFORM public.billing_owner_event('renewal_unknown',p_order_id); END IF;
 ELSIF p_state=100 THEN PERFORM public.billing_owner_event('renewal_unknown',p_order_id);
 END IF;
END$$;

CREATE OR REPLACE FUNCTION public.claim_expired_checkout_check(p_user_id uuid,p_order_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE candidate uuid; leased public.billing_checkout_details%ROWTYPE; invoice text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.user_usage_tiers u JOIN public.profiles p ON p.id=u.user_id
  WHERE u.user_id=p_user_id AND NOT u.is_suspended AND p.room_deletion_requested_at IS NULL) THEN RETURN NULL; END IF;
 SELECT d.order_id INTO candidate FROM public.billing_checkout_details d JOIN public.billing_live_orders o ON o.id=d.order_id
 WHERE o.user_id=p_user_id AND o.merchant_login='StaySee_AI' AND o.mode='live' AND o.status='pending' AND o.paid_at IS NULL
  AND d.phase='initial' AND d.dispatch_state IS DISTINCT FROM 'failed' AND o.expires_at+interval '2 minutes'<=clock_timestamp()
  AND (d.checkout_reconcile_until IS NULL OR d.checkout_reconcile_until<=clock_timestamp())
  AND (d.reconcile_checked_at IS NULL OR d.reconcile_checked_at<o.expires_at+interval '2 minutes' OR d.reconcile_checked_at<=clock_timestamp()-interval '1 minute')
 -- Fairness first: a pinned processing invoice must not consume every read
 -- while another owned purpose has never been checked.
 ORDER BY d.reconcile_checked_at NULLS FIRST,(o.id=p_order_id) DESC NULLS LAST,o.expires_at
 LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
 IF candidate IS NULL THEN RETURN NULL; END IF;
 UPDATE public.billing_checkout_details SET checkout_reconcile_token=gen_random_uuid(),checkout_reconcile_seen_at=reconcile_checked_at,checkout_reconcile_until=clock_timestamp()+interval '1 minute'
  WHERE order_id=candidate RETURNING * INTO leased;
 SELECT invoice_id::text INTO invoice FROM public.billing_live_orders WHERE id=candidate;
 RETURN jsonb_build_object('orderId',candidate,'invoiceId',invoice,'token',leased.checkout_reconcile_token);
END$$;

-- Keep the existing price/eligibility/rate/idempotency implementation unchanged,
-- but never admit another same-purpose order while earlier money is unresolved.
ALTER FUNCTION public.create_billing_live_order(uuid,text,uuid,text) RENAME TO billing_create_before_safe_resolution;
REVOKE ALL ON FUNCTION public.billing_create_before_safe_resolution(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
CREATE FUNCTION public.create_billing_live_order(p_user_id uuid,p_product_id text,p_idempotency_key uuid,p_merchant_login text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||p_user_id::text,0));
 PERFORM 1 FROM public.user_usage_tiers WHERE user_id=p_user_id FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM public.billing_live_orders WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND idempotency_key=p_idempotency_key)
  AND EXISTS(SELECT 1 FROM public.billing_live_orders o
   JOIN public.billing_checkout_details d ON d.order_id=o.id
   LEFT JOIN public.billing_order_discounts discount ON discount.order_id=o.id
   WHERE o.user_id=p_user_id AND o.merchant_login=p_merchant_login AND o.mode='live' AND o.status='pending' AND o.paid_at IS NULL
    AND d.phase='initial' AND coalesce(d.dispatch_state,'prepared') NOT IN ('failed','not_sent')
    AND (o.product_id=p_product_id OR (o.product_id IN ('basic','premium') AND p_product_id IN ('basic','premium')) OR discount.welcome_kopecks>0)) THEN
  RAISE EXCEPTION 'checkout_pending' USING ERRCODE='22023';
 END IF;
 RETURN public.billing_create_before_safe_resolution(p_user_id,p_product_id,p_idempotency_key,p_merchant_login);
END$$;
REVOKE ALL ON FUNCTION public.create_billing_live_order(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
-- Preserve the existing legacy backend/service contract, never a browser RPC.
GRANT EXECUTE ON FUNCTION public.create_billing_live_order(uuid,text,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.referral_first_order_lapsed(p_order uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.billing_live_orders o JOIN public.billing_checkout_details d ON d.order_id=o.id
  WHERE o.id=p_order AND o.status='pending' AND o.paid_at IS NULL AND d.phase='initial' AND d.dispatch_state IN ('failed','not_sent'))
$$;
NOTIFY pgrst,'reload schema';
