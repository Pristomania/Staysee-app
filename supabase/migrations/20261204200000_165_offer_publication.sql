-- Publish referral-rules offer references without activating the referral program.
-- Do not change referral, sales, renewal or signup controls.
-- Preserve every prior publication and every existing consent proof.
DO $$
DECLARE previous public.billing_terms_versions%ROWTYPE;
 existing public.billing_terms_versions%ROWTYPE;
 publication timestamptz := '2026-12-04 00:00:00+03';
 expected_hash text := 'dac650fee97be5e13d655b3e96c7d1d24b7784473cc4db1f65e9d3db5c339a5f';
BEGIN
 LOCK TABLE public.billing_terms_versions IN EXCLUSIVE MODE;
 SELECT * INTO previous FROM public.billing_terms_versions WHERE version='1.15';
 IF NOT FOUND OR previous.offer_hash IS DISTINCT FROM 'b15b228eec3f6b3f6bd4b63a7174b9272fb927f24ee608552bb4367b752717d0'
  OR previous.fiscal_text IS NULL OR btrim(previous.fiscal_text)='' OR previous.effective_at IS DISTINCT FROM publication
  THEN RAISE EXCEPTION 'offer_116_previous_version_drift'; END IF;
 IF EXISTS(SELECT 1 FROM public.billing_terms_versions WHERE version NOT IN ('1.8','1.13','1.14','1.15','1.16') AND effective_at>=publication)
  THEN RAISE EXCEPTION 'offer_116_unreviewed_schedule'; END IF;
 SELECT * INTO existing FROM public.billing_terms_versions WHERE version='1.16';
 IF FOUND THEN
  IF existing.offer_hash IS DISTINCT FROM expected_hash OR existing.effective_at IS DISTINCT FROM publication
   OR existing.fiscal_text IS DISTINCT FROM previous.fiscal_text THEN RAISE EXCEPTION 'offer_116_conflict'; END IF;
  RETURN;
 END IF;
 INSERT INTO public.billing_terms_versions(version,offer_hash,effective_at,fiscal_text)
 VALUES('1.16',expected_hash,publication,previous.fiscal_text);
END $$;
