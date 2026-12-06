-- Contact-only document publication. Apply after the matching public documents are live.
-- Preserve accepted terms, fiscal wording, orders, subscriptions and all operational flags.
DO $$
DECLARE previous public.billing_terms_versions%ROWTYPE;
 existing public.billing_terms_versions%ROWTYPE;
 expected_hash text := 'beda17040a49f03c2eb906c40fece948e158cb9fc3194d37d26fae4833222a65';
BEGIN
 LOCK TABLE public.billing_terms_versions IN EXCLUSIVE MODE;
 SELECT * INTO previous FROM public.billing_terms_versions WHERE version='1.17';
 IF NOT FOUND OR previous.offer_hash IS DISTINCT FROM '3a5a378252d787b69d60f589e91abcca9303686b28e7f7c7678a5056232dcbd0'
  OR previous.fiscal_text IS NULL OR btrim(previous.fiscal_text)=''
  THEN RAISE EXCEPTION 'offer_118_previous_version_drift'; END IF;
 IF EXISTS(SELECT 1 FROM public.billing_terms_versions WHERE version NOT IN ('1.8','1.13','1.14','1.15','1.16','1.17','1.18') AND effective_at>=previous.effective_at)
  THEN RAISE EXCEPTION 'offer_118_unreviewed_schedule'; END IF;
 SELECT * INTO existing FROM public.billing_terms_versions WHERE version='1.18';
 IF FOUND THEN
  IF existing.offer_hash IS DISTINCT FROM expected_hash OR existing.effective_at<previous.effective_at
   OR existing.effective_at>clock_timestamp() OR existing.fiscal_text IS DISTINCT FROM previous.fiscal_text
   THEN RAISE EXCEPTION 'offer_118_conflict'; END IF;
  RETURN;
 END IF;
 INSERT INTO public.billing_terms_versions(version,offer_hash,effective_at,fiscal_text)
 VALUES('1.18',expected_hash,clock_timestamp(),previous.fiscal_text);
END $$;
