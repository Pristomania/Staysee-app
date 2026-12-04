-- Money is returned manually in Robokassa. This operator-only operation records a
-- verified FULL refund and revokes only resources granted by that exact order.
-- Historical applied orders stay immutable; callback idempotency is preserved.
CREATE TABLE public.billing_manual_refunds (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 order_id uuid NOT NULL UNIQUE REFERENCES public.billing_live_orders(id) ON DELETE RESTRICT,
 user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 invoice_id bigint NOT NULL,
 amount_kopecks integer NOT NULL CHECK(amount_kopecks>0),
 operator_reference text NOT NULL UNIQUE CHECK(operator_reference ~ '^[A-Za-z0-9][A-Za-z0-9:_.-]{7,159}$'),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 access_revoked boolean NOT NULL,
 before_state jsonb NOT NULL,
 result jsonb NOT NULL
);
ALTER TABLE public.billing_manual_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.billing_manual_refunds FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

CREATE FUNCTION public.record_full_manual_billing_refund(
 p_order_id uuid,p_expected_user uuid,p_expected_invoice text,p_amount_kopecks integer,p_operator_reference text
) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE o public.billing_live_orders%ROWTYPE; u public.user_usage_tiers%ROWTYPE;
 d public.billing_checkout_details%ROWTYPE; s public.billing_subscriptions%ROWTYPE;
 prior public.billing_manual_refunds%ROWTYPE; n timestamptz:=clock_timestamp();
 owner_id uuid; revoked boolean:=false; before_state jsonb; result jsonb;
BEGIN
 IF p_operator_reference IS NULL OR p_operator_reference !~ '^[A-Za-z0-9][A-Za-z0-9:_.-]{7,159}$' THEN
  RAISE EXCEPTION 'invalid_refund_reference';
 END IF;
 SELECT user_id INTO owner_id FROM public.billing_live_orders WHERE id=p_order_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'refund_order_not_paid'; END IF;
 IF owner_id IS DISTINCT FROM p_expected_user THEN RAISE EXCEPTION 'refund_owner_mismatch'; END IF;
 -- Same owner lock and row order as the renewal/confirmation paths.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(CASE WHEN owner_id IS NULL THEN 'billing-refund-order:'||p_order_id::text ELSE 'billing-renew:'||owner_id::text END,0));
 SELECT * INTO u FROM public.user_usage_tiers WHERE user_id=owner_id FOR UPDATE;
 SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id FOR UPDATE;
 IF o.user_id IS DISTINCT FROM p_expected_user THEN RAISE EXCEPTION 'refund_owner_mismatch'; END IF;
 IF o.invoice_id::text IS DISTINCT FROM p_expected_invoice THEN RAISE EXCEPTION 'refund_invoice_mismatch'; END IF;
 IF p_amount_kopecks IS DISTINCT FROM o.amount_kopecks THEN RAISE EXCEPTION 'refund_amount_mismatch'; END IF;
 IF o.paid_at IS NULL OR o.status NOT IN ('applied','paid_unfulfilled') THEN RAISE EXCEPTION 'refund_order_not_paid'; END IF;
 SELECT * INTO prior FROM public.billing_manual_refunds WHERE order_id=o.id;
 IF FOUND THEN
  IF prior.operator_reference<>p_operator_reference THEN RAISE EXCEPTION 'refund_already_recorded'; END IF;
  RETURN prior.result||jsonb_build_object('duplicate',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.billing_manual_refunds WHERE operator_reference=p_operator_reference) THEN
  RAISE EXCEPTION 'refund_reference_conflict';
 END IF;
 SELECT * INTO d FROM public.billing_checkout_details WHERE order_id=o.id;
 IF o.product_id IN ('basic','premium') AND d.subscription_id IS NULL THEN
  RAISE EXCEPTION 'refund_requires_access_reconciliation';
 END IF;
 IF d.subscription_id IS NOT NULL THEN
  SELECT * INTO s FROM public.billing_subscriptions WHERE id=d.subscription_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'refund_requires_access_reconciliation'; END IF;
  -- Do not acknowledge ahead of an initiated renewal with an unknown outcome.
  IF EXISTS(SELECT 1 FROM public.billing_live_orders x JOIN public.billing_checkout_details xd ON xd.order_id=x.id
   WHERE x.user_id=owner_id AND x.status='pending' AND xd.phase='renewal' AND xd.dispatch_state IN ('attempted','accepted','unknown')) THEN
   RAISE EXCEPTION 'refund_requires_renewal_reconciliation';
  END IF;
 END IF;
 before_state:=jsonb_build_object('usage',to_jsonb(u),'subscription',to_jsonb(s));
 IF o.product_id IN ('basic','premium') AND s.last_order_id=o.id THEN
  IF u.access_source='purchase' AND NOT u.unlimited_usage AND u.paid_access_until IS NOT DISTINCT FROM s.paid_until
    AND u.tier IN (o.product_id,'free') THEN
   UPDATE public.user_usage_tiers SET paid_access_until=least(paid_access_until,n),updated_at=n WHERE user_id=owner_id;
   PERFORM public.expire_purchased_access_at(owner_id,n);
   revoked:=true;
  END IF;
  UPDATE public.billing_subscriptions SET auto_renew=false,next_charge_at=NULL,
   status=CASE WHEN status IN ('replaced','failed') THEN status ELSE 'cancelled' END,
   cancelled_at=coalesce(cancelled_at,n),cancel_reason=coalesce(cancel_reason,'manual_refund'),paid_until=CASE WHEN paid_until IS NULL THEN NULL ELSE least(paid_until,n) END
   WHERE id=s.id;
 END IF;
 IF o.product_id='pack100' THEN
  UPDATE public.message_packs SET messages_left=0,voided_at=coalesce(voided_at,n)
   WHERE user_id=owner_id AND payment_ref='robokassa-live:'||o.id::text;
 ELSIF o.product_id='voice60' THEN
  UPDATE public.voice_packs SET seconds_left=0,voided_at=coalesce(voided_at,n)
   WHERE user_id=owner_id AND payment_ref='robokassa-live:'||o.id::text;
 END IF;
 IF d.add_voice THEN
  UPDATE public.voice_packs SET seconds_left=0,voided_at=coalesce(voided_at,n)
   WHERE user_id=owner_id AND payment_ref='robokassa-live-combo:'||o.id::text;
 END IF;
 result:=jsonb_build_object('recorded',true,'duplicate',false,'orderId',o.id,'amountKopecks',p_amount_kopecks,'accessRevoked',revoked);
 INSERT INTO public.billing_manual_refunds(order_id,user_id,invoice_id,amount_kopecks,operator_reference,access_revoked,before_state,result)
  VALUES(o.id,owner_id,o.invoice_id,p_amount_kopecks,p_operator_reference,revoked,before_state,result);
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.record_full_manual_billing_refund(uuid,uuid,text,integer,text)
 FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
COMMENT ON FUNCTION public.record_full_manual_billing_refund(uuid,uuid,text,integer,text) IS
 'Postgres operator only, after independently verified full money refund. No provider API call. Partial refunds require separate access review.';

-- Service-only doors used by admin-api, which verifies Auth and a recent
-- password login before supplying p_admin_id from the token, never the body.
CREATE FUNCTION public.admin_record_full_billing_refund(p_admin_id uuid,p_order_id uuid,p_expected_user uuid,p_expected_invoice text,p_amount_kopecks integer,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=p_admin_id) THEN RAISE EXCEPTION 'not_admin'; END IF;
 IF p_request_id IS NULL THEN RAISE EXCEPTION 'invalid_refund_reference'; END IF;
 result:=public.record_full_manual_billing_refund(p_order_id,p_expected_user,p_expected_invoice,p_amount_kopecks,'admin:'||p_admin_id::text||':'||p_request_id::text);
 IF result->>'duplicate'='false' THEN
  INSERT INTO public.admin_audit_log(admin_id,action,target_user_id,details)
   VALUES(p_admin_id,'confirm_full_refund',p_expected_user,jsonb_build_object('order_id',p_order_id,'invoice_id',p_expected_invoice,'amount_kopecks',p_amount_kopecks,'request_id',p_request_id));
 END IF;
 RETURN result;
END$$;
CREATE FUNCTION public.admin_billing_orders(p_admin_id uuid,p_search text DEFAULT '',p_limit integer DEFAULT 50,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE total bigint; rows jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=p_admin_id) THEN RAISE EXCEPTION 'not_admin'; END IF;
 IF p_limit IS NULL OR p_limit<1 OR p_limit>100 OR p_offset IS NULL OR p_offset<0 OR p_offset>100000 OR p_search IS NULL OR length(p_search)>100 THEN RAISE EXCEPTION 'invalid_billing_filter'; END IF;
 SELECT count(*) INTO total FROM public.billing_live_orders o LEFT JOIN auth.users u ON u.id=o.user_id
  WHERE o.paid_at IS NOT NULL AND (p_search='' OR o.invoice_id::text LIKE p_search||'%' OR u.email ILIKE p_search||'%');
 SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') INTO rows FROM (
  SELECT o.id AS order_id,o.user_id,u.email,o.invoice_id::text AS invoice_id,o.product_id,o.amount_kopecks,o.paid_at,r.recorded_at AS refunded_at
  FROM public.billing_live_orders o LEFT JOIN auth.users u ON u.id=o.user_id LEFT JOIN public.billing_manual_refunds r ON r.order_id=o.id
  WHERE o.paid_at IS NOT NULL AND (p_search='' OR o.invoice_id::text LIKE p_search||'%' OR u.email ILIKE p_search||'%')
  ORDER BY o.paid_at DESC,o.id LIMIT p_limit OFFSET p_offset
 )t;
 RETURN jsonb_build_object('total',total,'rows',rows);
END$$;
REVOKE ALL ON FUNCTION public.admin_record_full_billing_refund(uuid,uuid,uuid,text,integer,uuid)
 FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
REVOKE ALL ON FUNCTION public.admin_billing_orders(uuid,text,integer,integer)
 FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.admin_record_full_billing_refund(uuid,uuid,uuid,text,integer,uuid),public.admin_billing_orders(uuid,text,integer,integer) TO service_role;
