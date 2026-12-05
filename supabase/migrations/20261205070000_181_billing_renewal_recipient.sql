-- auth.users remains hidden except for the existing leased-mail policy.
-- A due renewal may resolve exactly its recipient without a general auth lookup.
CREATE FUNCTION public.billing_renewal_dispatch_email(p_subscription_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT a.email
 FROM public.billing_subscriptions s
 JOIN auth.users a ON a.id=s.user_id
 JOIN public.user_usage_tiers u ON u.user_id=s.user_id
 JOIN public.profiles p ON p.id=s.user_id
 WHERE s.id=p_subscription_id AND s.merchant_login='StaySee_AI'
  AND s.status='active' AND s.auto_renew AND s.next_charge_at<=clock_timestamp()
  AND coalesce((SELECT create_enabled AND recurring_enabled FROM public.billing_live_settings WHERE singleton),false)
  AND NOT u.is_suspended AND NOT u.unlimited_usage AND u.access_source='purchase'
  AND u.paid_access_until=s.paid_until
  AND (u.tier=s.plan_id OR (u.tier='free' AND u.paid_access_until<=clock_timestamp()))
  AND p.room_deletion_requested_at IS NULL
  AND EXISTS (
   SELECT 1 FROM public.billing_live_orders o
   JOIN public.billing_checkout_details d ON d.order_id=o.id
   WHERE d.subscription_id=s.id AND d.phase='initial'
    AND o.user_id=s.user_id AND o.merchant_login=s.merchant_login AND o.product_id=s.plan_id
    AND o.invoice_id::text=s.parent_invoice_id AND o.status='applied' AND o.paid_at IS NOT NULL
  )
 LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.billing_renewal_dispatch_email(uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.billing_renewal_dispatch_email(uuid) TO staysee_billing_worker;
