-- One saved/provider deadline for NEW live initial checkouts. Never rewrite a
-- previously signed invoice or renewal dispatch deadline.
CREATE FUNCTION public.set_initial_checkout_deadline() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.phase='initial' THEN
  UPDATE public.billing_live_orders SET expires_at=least(expires_at,created_at+interval '58 minutes')
   WHERE id=NEW.order_id AND mode='live' AND merchant_login='StaySee_AI';
 END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER set_initial_checkout_deadline BEFORE INSERT ON public.billing_checkout_details
 FOR EACH ROW EXECUTE FUNCTION public.set_initial_checkout_deadline();
REVOKE ALL ON FUNCTION public.set_initial_checkout_deadline() FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

-- Provider absence closes an initial order only AFTER its saved deadline.
-- No callback, a local clock or a timeout is never proof of absence.
ALTER FUNCTION public.record_billing_provider_state(uuid,integer) RENAME TO billing_record_state_pre_deadline;
CREATE FUNCTION public.record_billing_provider_state(p_order_id uuid,p_state integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.billing_live_orders WHERE id=p_order_id FOR UPDATE;
 -- A concurrent older response must not erase already observed money. A
 -- signed Result (not a status lookup) remains necessary for fulfilment.
 IF EXISTS(SELECT 1 FROM public.billing_checkout_details WHERE order_id=p_order_id
  AND ((provider_state IN (50,80,100) AND (p_state IS NULL OR p_state IN (-3,5,10,20,60)))
   OR (provider_state=20 AND (p_state IS NULL OR p_state IN (-3,5))))) THEN
  UPDATE public.billing_checkout_details SET reconcile_checked_at=clock_timestamp() WHERE order_id=p_order_id;
  RETURN;
 END IF;
 IF p_state=-3 AND EXISTS(SELECT 1 FROM public.billing_live_orders o JOIN public.billing_checkout_details d ON d.order_id=o.id
  WHERE o.id=p_order_id AND o.status='pending' AND o.paid_at IS NULL AND d.phase='initial' AND o.expires_at<=clock_timestamp()) THEN
  UPDATE public.billing_checkout_details SET provider_state=p_state,reconcile_checked_at=clock_timestamp() WHERE order_id=p_order_id;
  PERFORM public.mark_billing_dispatch(p_order_id,'failed'); RETURN;
 END IF;
 PERFORM public.billing_record_state_pre_deadline(p_order_id,p_state);
END$$;
REVOKE ALL ON FUNCTION public.billing_record_state_pre_deadline(uuid,integer),public.record_billing_provider_state(uuid,integer)
 FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.record_billing_provider_state(uuid,integer) TO service_role,staysee_billing_worker;

-- Worker compares the exact DB timestamp read BEFORE its network lookup. No
-- JS Date conversion: the runtime selects it as text, preserving microseconds.
CREATE FUNCTION public.record_billing_provider_state_checked(p_order_id uuid,p_state integer,p_seen_at timestamptz) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.billing_live_orders WHERE id=p_order_id FOR UPDATE;
 PERFORM 1 FROM public.billing_checkout_details WHERE order_id=p_order_id AND reconcile_checked_at IS NOT DISTINCT FROM p_seen_at FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 PERFORM public.record_billing_provider_state(p_order_id,p_state);
END$$;
REVOKE ALL ON FUNCTION public.record_billing_provider_state_checked(uuid,integer,timestamptz) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.record_billing_provider_state_checked(uuid,integer,timestamptz) TO service_role,staysee_billing_worker;

ALTER TABLE public.billing_checkout_details ADD COLUMN checkout_reconcile_token uuid,
 ADD COLUMN checkout_reconcile_seen_at timestamptz,
 ADD COLUMN checkout_reconcile_until timestamptz;

-- Authenticated edge boundary supplies the verified owner. These RPCs are NOT
-- public client APIs, and they never create orders, grant access or send money.
CREATE FUNCTION public.claim_expired_checkout_check(p_user_id uuid,p_order_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE candidate uuid; leased public.billing_checkout_details%ROWTYPE; invoice text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.user_usage_tiers u JOIN public.profiles p ON p.id=u.user_id
  WHERE u.user_id=p_user_id AND NOT u.is_suspended AND p.room_deletion_requested_at IS NULL) THEN RETURN NULL; END IF;
 SELECT d.order_id INTO candidate FROM public.billing_checkout_details d JOIN public.billing_live_orders o ON o.id=d.order_id
 WHERE o.user_id=p_user_id AND o.merchant_login='StaySee_AI' AND o.mode='live' AND o.status='pending' AND o.paid_at IS NULL
  AND d.phase='initial' AND d.dispatch_state IS DISTINCT FROM 'failed' AND o.expires_at<=clock_timestamp()
  AND (d.checkout_reconcile_until IS NULL OR d.checkout_reconcile_until<=clock_timestamp())
  AND (d.reconcile_checked_at IS NULL OR d.reconcile_checked_at<=clock_timestamp()-interval '1 minute')
 ORDER BY (o.id=p_order_id) DESC NULLS LAST,d.reconcile_checked_at NULLS FIRST,o.expires_at
 LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
 IF candidate IS NULL THEN RETURN NULL; END IF;
 UPDATE public.billing_checkout_details SET checkout_reconcile_token=gen_random_uuid(),checkout_reconcile_seen_at=reconcile_checked_at,checkout_reconcile_until=clock_timestamp()+interval '1 minute'
  WHERE order_id=candidate RETURNING * INTO leased;
 SELECT invoice_id::text INTO invoice FROM public.billing_live_orders WHERE id=candidate;
 RETURN jsonb_build_object('orderId',candidate,'invoiceId',invoice,'token',leased.checkout_reconcile_token);
END$$;

CREATE FUNCTION public.finish_expired_checkout_check(p_user_id uuid,p_order_id uuid,p_token uuid,p_state integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 -- Same owner serialization/order as initial callbacks and checkout creation.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||p_user_id::text,0));
 PERFORM 1 FROM public.user_usage_tiers WHERE user_id=p_user_id FOR UPDATE;
 PERFORM 1 FROM public.billing_live_orders WHERE id=p_order_id AND user_id=p_user_id FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 PERFORM 1 FROM public.billing_checkout_details WHERE order_id=p_order_id AND phase='initial'
  AND checkout_reconcile_token=p_token AND checkout_reconcile_until>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 -- Another writer may have recorded a newer provider response during lookup.
 PERFORM public.record_billing_provider_state_checked(p_order_id,p_state,checkout_reconcile_seen_at)
  FROM public.billing_checkout_details WHERE order_id=p_order_id;
 UPDATE public.billing_checkout_details SET checkout_reconcile_token=NULL,checkout_reconcile_until=NULL,checkout_reconcile_seen_at=NULL WHERE order_id=p_order_id;
END$$;
REVOKE ALL ON FUNCTION public.claim_expired_checkout_check(uuid,uuid),public.finish_expired_checkout_check(uuid,uuid,uuid,integer)
 FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.claim_expired_checkout_check(uuid,uuid),public.finish_expired_checkout_check(uuid,uuid,uuid,integer) TO service_role;
