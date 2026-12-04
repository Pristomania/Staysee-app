-- Owner-approved offer 1.14: effective on publication, no residential address.
-- No checkout/renewal/worker/signup flags are enabled by this migration.
-- 1.8/1.13 had obsolete FUTURE eligibility dates, not accepted purchases.
-- Retire only those schedules so they cannot supersede 1.14 on 11/13 Dec.
DO $$
DECLARE existing public.billing_terms_versions%ROWTYPE; fiscal text;
 publication timestamptz := '2026-12-04 00:00:00+03';
 expected_hash text := '67c30eec93ca658042a6b384b34840bb1c1567f016e18a265598472a58d60d51';
BEGIN
 LOCK TABLE public.billing_terms_versions IN EXCLUSIVE MODE;
 SELECT fiscal_text INTO fiscal FROM public.billing_terms_versions WHERE version='1.8';
 IF fiscal IS NULL OR btrim(fiscal)='' THEN RAISE EXCEPTION 'offer_114_missing_fiscal'; END IF;
 IF EXISTS(SELECT 1 FROM public.billing_terms_versions WHERE version NOT IN ('1.8','1.13','1.14') AND effective_at>=publication)
   THEN RAISE EXCEPTION 'offer_114_unreviewed_schedule'; END IF;
 SELECT * INTO existing FROM public.billing_terms_versions WHERE version='1.14';
 IF FOUND THEN
  IF existing.offer_hash IS DISTINCT FROM expected_hash OR existing.effective_at IS DISTINCT FROM publication
    OR existing.fiscal_text IS DISTINCT FROM fiscal THEN RAISE EXCEPTION 'offer_114_conflict'; END IF;
  IF EXISTS(SELECT 1 FROM public.billing_terms_versions WHERE version IN ('1.8','1.13') AND effective_at>=publication)
    THEN RAISE EXCEPTION 'offer_114_obsolete_schedule'; END IF;
  RETURN;
 END IF;
 -- This one-time rescheduling is only approved before the first real sale.
 LOCK TABLE public.billing_live_settings,public.billing_live_orders,public.billing_subscriptions IN SHARE MODE;
 IF (SELECT count(*) FROM public.billing_live_settings)<>1
   OR EXISTS(SELECT 1 FROM public.billing_live_settings WHERE create_enabled IS DISTINCT FROM false OR recurring_enabled IS DISTINCT FROM false)
   OR EXISTS(SELECT 1 FROM public.billing_live_orders) OR EXISTS(SELECT 1 FROM public.billing_subscriptions)
   THEN RAISE EXCEPTION 'offer_114_requires_closed_prelaunch'; END IF;
 SELECT * INTO existing FROM public.billing_terms_versions WHERE version='1.13';
 IF NOT FOUND OR existing.offer_hash IS DISTINCT FROM '634099677adf82f58fb9d49ccf785eaba82d28264af7a7f1f72c33a9cde393b7'
   OR existing.fiscal_text IS DISTINCT FROM fiscal OR existing.effective_at IS DISTINCT FROM '2026-12-13 00:00:00+03'::timestamptz
   THEN RAISE EXCEPTION 'offer_114_previous_version_drift'; END IF;
 UPDATE public.billing_terms_versions SET effective_at=publication-interval '1 microsecond'
  WHERE version IN ('1.8','1.13') AND effective_at>=publication;
 INSERT INTO public.billing_terms_versions(version,offer_hash,effective_at,fiscal_text)
 VALUES('1.14',expected_hash,publication,fiscal);
END $$;
