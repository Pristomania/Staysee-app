-- Publish the cleaned offer without changing sales, renewal or signup controls.
-- Preserve every prior publication and every existing consent proof.
DO $$
DECLARE previous public.billing_terms_versions%ROWTYPE;
 existing public.billing_terms_versions%ROWTYPE;
 publication timestamptz := '2026-12-04 00:00:00+03';
 expected_hash text := 'b15b228eec3f6b3f6bd4b63a7174b9272fb927f24ee608552bb4367b752717d0';
BEGIN
 LOCK TABLE public.billing_terms_versions IN EXCLUSIVE MODE;
 SELECT * INTO previous FROM public.billing_terms_versions WHERE version='1.14';
 IF NOT FOUND OR previous.offer_hash IS DISTINCT FROM '67c30eec93ca658042a6b384b34840bb1c1567f016e18a265598472a58d60d51'
  OR previous.fiscal_text IS NULL OR btrim(previous.fiscal_text)='' OR previous.effective_at IS DISTINCT FROM publication
  THEN RAISE EXCEPTION 'offer_115_previous_version_drift'; END IF;
 IF EXISTS(SELECT 1 FROM public.billing_terms_versions WHERE version NOT IN ('1.8','1.13','1.14','1.15') AND effective_at>=publication)
  THEN RAISE EXCEPTION 'offer_115_unreviewed_schedule'; END IF;
 SELECT * INTO existing FROM public.billing_terms_versions WHERE version='1.15';
 IF FOUND THEN
  IF existing.offer_hash IS DISTINCT FROM expected_hash OR existing.effective_at IS DISTINCT FROM publication
   OR existing.fiscal_text IS DISTINCT FROM previous.fiscal_text THEN RAISE EXCEPTION 'offer_115_conflict'; END IF;
  RETURN;
 END IF;
 INSERT INTO public.billing_terms_versions(version,offer_hash,effective_at,fiscal_text)
 VALUES('1.15',expected_hash,publication,previous.fiscal_text);
END $$;
