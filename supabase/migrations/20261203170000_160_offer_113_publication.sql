-- Publication metadata only. Never enables checkout, renewals, workers or signup.
-- Keep previous versions immutable. Clause1.4 retains the existing ten-day rule;
-- effective_at is internal eligibility, not another date printed in the document.
DO $$
DECLARE existing public.billing_terms_versions%ROWTYPE; fiscal text;
BEGIN
 SELECT fiscal_text INTO fiscal FROM public.billing_terms_versions WHERE version='1.8';
 IF fiscal IS NULL OR btrim(fiscal)='' THEN RAISE EXCEPTION 'offer_113_missing_fiscal'; END IF;
 SELECT * INTO existing FROM public.billing_terms_versions WHERE version='1.13';
 IF FOUND THEN
  IF existing.offer_hash <> '634099677adf82f58fb9d49ccf785eaba82d28264af7a7f1f72c33a9cde393b7'
    OR existing.effective_at <> '2026-12-13 00:00:00+03'::timestamptz
    OR existing.fiscal_text IS DISTINCT FROM fiscal THEN
   RAISE EXCEPTION 'offer_113_conflict';
  END IF;
 ELSE
  INSERT INTO public.billing_terms_versions(version,offer_hash,effective_at,fiscal_text)
  VALUES('1.13','634099677adf82f58fb9d49ccf785eaba82d28264af7a7f1f72c33a9cde393b7',
   '2026-12-13 00:00:00+03',fiscal);
 END IF;
END $$;
