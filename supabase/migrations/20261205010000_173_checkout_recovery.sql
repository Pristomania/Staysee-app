-- Read-only recovery of EXISTING initial checkouts. No new order/charge/grant.
CREATE FUNCTION public.billing_recovery_meta(p_order_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('orderId',o.id,'productId',o.product_id,'productName',o.product_name,
  'amountKopecks',o.amount_kopecks,'invoiceId',o.invoice_id::text,'expiresAt',o.expires_at,'addVoice',d.add_voice,
  'disposition',CASE WHEN o.status='applied' THEN 'applied' WHEN o.status='paid_unfulfilled' THEN 'paid_unfulfilled'
   WHEN d.dispatch_state='failed' THEN 'closed'
   WHEN coalesce((SELECT create_enabled FROM public.billing_live_settings WHERE singleton),false)
    AND o.expires_at>clock_timestamp() AND (d.provider_state IN (-3,5) OR (d.provider_state IS NULL AND d.reconcile_checked_at IS NULL)) THEN 'resumable'
   ELSE 'checking' END)
 FROM public.billing_live_orders o JOIN public.billing_checkout_details d ON d.order_id=o.id
 WHERE o.id=p_order_id AND o.mode='live' AND o.merchant_login='StaySee_AI' AND d.phase='initial'
$$;

CREATE FUNCTION public.billing_recovery_orders(p_user_id uuid,p_order_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(x.data ORDER BY x.created_at DESC),'[]'::jsonb) FROM (
  SELECT public.billing_recovery_meta(o.id) AS data,o.created_at FROM public.billing_live_orders o
  JOIN public.billing_checkout_details d ON d.order_id=o.id
  JOIN public.user_usage_tiers u ON u.user_id=o.user_id JOIN public.profiles p ON p.id=o.user_id
  WHERE o.user_id=p_user_id AND NOT u.is_suspended AND p.room_deletion_requested_at IS NULL
   AND o.mode='live' AND o.merchant_login='StaySee_AI' AND d.phase='initial'
  AND ((o.status='pending' AND d.dispatch_state IS DISTINCT FROM 'failed') OR o.status='paid_unfulfilled' OR o.id=p_order_id)
  ORDER BY (o.id=p_order_id) DESC NULLS LAST,o.created_at DESC LIMIT 20
 ) x
$$;

CREATE FUNCTION public.billing_resume_snapshot(p_user_id uuid,p_order_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE m jsonb;
BEGIN
 IF NOT coalesce((SELECT create_enabled FROM public.billing_live_settings WHERE singleton),false) THEN RAISE EXCEPTION 'checkout_not_resumable'; END IF;
 SELECT public.billing_recovery_meta(o.id) INTO m FROM public.billing_live_orders o
 JOIN public.user_usage_tiers u ON u.user_id=o.user_id JOIN public.profiles p ON p.id=o.user_id
 WHERE o.id=p_order_id AND o.user_id=p_user_id AND NOT u.is_suspended AND p.room_deletion_requested_at IS NULL;
 IF m IS NULL OR m->>'disposition'<>'resumable' THEN RAISE EXCEPTION 'checkout_not_resumable'; END IF;
 RETURN jsonb_build_object('order',m,'snapshot',public.billing_checkout_snapshot(p_order_id));
END$$;
REVOKE ALL ON FUNCTION public.billing_recovery_meta(uuid),public.billing_recovery_orders(uuid,uuid),public.billing_resume_snapshot(uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.billing_recovery_orders(uuid,uuid),public.billing_resume_snapshot(uuid,uuid) TO service_role;

-- Consent is checked again by the mail worker at delivery, not only enqueue.
CREATE FUNCTION public.billing_checkout_reminder_allowed(p_order_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT create_enabled FROM public.billing_live_settings WHERE singleton),false) AND EXISTS(SELECT 1 FROM public.billing_live_orders o JOIN public.billing_checkout_details d ON d.order_id=o.id
  JOIN public.user_usage_tiers u ON u.user_id=o.user_id JOIN public.profiles p ON p.id=o.user_id
  WHERE o.id=p_order_id AND o.mode='live' AND o.status='pending' AND d.phase='initial'
   AND o.merchant_login='StaySee_AI' AND NOT u.is_suspended AND p.room_deletion_requested_at IS NULL
   AND o.expires_at>clock_timestamp() AND o.created_at<=clock_timestamp()-interval '20 minutes'
   AND d.dispatch_state IS DISTINCT FROM 'failed'
   AND (d.provider_state=-3 OR (d.provider_state IS NULL AND d.reconcile_checked_at IS NULL))
   AND public.can_send_marketing_email(o.user_id))
$$;
REVOKE ALL ON FUNCTION public.billing_checkout_reminder_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.billing_checkout_reminder_allowed(uuid) TO staysee_billing_worker;

ALTER TABLE public.billing_notification_outbox DROP CONSTRAINT billing_notification_outbox_event_check;
ALTER TABLE public.billing_notification_outbox ADD CONSTRAINT billing_notification_outbox_event_check
 CHECK(event IN ('paid_unfulfilled','renewal_unknown','renewal_failed','price_change','renewal_reminder','bonus_reconsent','checkout_reminder'));

ALTER FUNCTION public.queue_billing_notices() RENAME TO billing_queue_before_checkout_recovery;
REVOKE ALL ON FUNCTION public.billing_queue_before_checkout_recovery() FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
CREATE FUNCTION public.queue_billing_notices() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.billing_queue_before_checkout_recovery();
 INSERT INTO public.billing_notification_outbox(channel,event,dedupe_key,user_id,order_id)
 SELECT 'customer_email','checkout_reminder',o.id::text,o.user_id,o.id
 FROM public.billing_live_orders o
 WHERE o.status='pending' AND o.mode='live' AND o.expires_at>clock_timestamp()+interval '5 minutes'
  AND o.created_at<=clock_timestamp()-interval '20 minutes' AND public.billing_checkout_reminder_allowed(o.id)
  AND NOT EXISTS(SELECT 1 FROM public.billing_live_orders newer WHERE newer.user_id=o.user_id AND newer.created_at>o.created_at
    AND public.billing_checkout_reminder_allowed(newer.id))
  AND NOT EXISTS(SELECT 1 FROM public.billing_notification_outbox b WHERE b.user_id=o.user_id AND b.event='checkout_reminder'
    AND b.created_at>clock_timestamp()-interval '1 day')
 ON CONFLICT DO NOTHING;
END$$;
REVOKE ALL ON FUNCTION public.queue_billing_notices() FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.queue_billing_notices() TO service_role,staysee_billing_worker;
