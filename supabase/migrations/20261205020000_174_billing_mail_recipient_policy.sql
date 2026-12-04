-- Existing SELECT(id,email) grant is not enough when auth.users has RLS.
-- Approved scope: only recipients of customer mail currently leased for delivery.
-- No new column/table grants, membership, LOGIN, BYPASSRLS or writes.
CREATE POLICY staysee_billing_worker_leased_customer_mail ON auth.users
 FOR SELECT TO staysee_billing_worker
 USING (EXISTS (
  SELECT 1 FROM public.billing_notification_outbox n
  JOIN public.profiles p ON p.id=n.user_id
  WHERE n.user_id=auth.users.id AND n.channel='customer_email'
   AND n.delivered_at IS NULL AND n.lease_token IS NOT NULL AND n.leased_until>clock_timestamp()
   AND n.attempts BETWEEN 1 AND 20 AND p.room_deletion_requested_at IS NULL
 ));
