-- Document publication only. Apply after the matching public documents are live.
-- Does not install referral accounting or change any feature/payment controls.
-- Existing consent rows and previously accepted reservations remain untouched.
DO $$
DECLARE previous public.billing_terms_versions%ROWTYPE;
 existing public.billing_terms_versions%ROWTYPE;
 expected_hash text := 'b5780db643a68dac9b49bc03a990fe387c12d33736f29d882c75588f4534fef1';
BEGIN
 LOCK TABLE public.billing_terms_versions IN EXCLUSIVE MODE;
 SELECT * INTO previous FROM public.billing_terms_versions WHERE version='1.16';
 IF NOT FOUND OR previous.offer_hash IS DISTINCT FROM 'dac650fee97be5e13d655b3e96c7d1d24b7784473cc4db1f65e9d3db5c339a5f'
  OR previous.fiscal_text IS NULL OR btrim(previous.fiscal_text)=''
  THEN RAISE EXCEPTION 'offer_117_previous_version_drift'; END IF;
 IF EXISTS(SELECT 1 FROM public.billing_terms_versions WHERE version NOT IN ('1.8','1.13','1.14','1.15','1.16','1.17') AND effective_at>=previous.effective_at)
  THEN RAISE EXCEPTION 'offer_117_unreviewed_schedule'; END IF;
 SELECT * INTO existing FROM public.billing_terms_versions WHERE version='1.17';
 IF FOUND THEN
  IF existing.offer_hash IS DISTINCT FROM expected_hash OR existing.effective_at<previous.effective_at
   OR existing.effective_at>clock_timestamp() OR existing.fiscal_text IS DISTINCT FROM previous.fiscal_text
   THEN RAISE EXCEPTION 'offer_117_conflict'; END IF;
  RETURN;
 END IF;
 INSERT INTO public.billing_terms_versions(version,offer_hash,effective_at,fiscal_text)
 VALUES('1.17',expected_hash,clock_timestamp(),previous.fiscal_text);
END $$;
