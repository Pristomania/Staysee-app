-- Corrective migration: attribution is not consent. No admissions/payment flags
-- or published-document hashes are changed here. Configure only in a coordinated release.
ALTER TABLE public.referral_links ALTER COLUMN rules_version DROP DEFAULT,
 ALTER COLUMN rules_hash DROP DEFAULT,ALTER COLUMN rules_version DROP NOT NULL,ALTER COLUMN rules_hash DROP NOT NULL;
ALTER TABLE public.referral_links ADD COLUMN attribution_method text NOT NULL DEFAULT 'legacy_unknown'
 CHECK(attribution_method IN ('legacy_unknown','signup_link'));
ALTER TABLE public.referral_links ADD CONSTRAINT referral_link_rules_pair CHECK(
 (rules_version IS NULL AND rules_hash IS NULL) OR
 (rules_version IS NOT NULL AND rules_hash IS NOT NULL AND rules_hash~'^[a-f0-9]{64}$'));
ALTER TABLE public.referral_settings ADD COLUMN use_rules_version text,
 ADD COLUMN use_rules_hash text,ADD COLUMN use_rules_effective_at timestamptz;
ALTER TABLE public.referral_settings ADD CONSTRAINT referral_use_rules_configuration CHECK(
 (use_rules_version IS NULL AND use_rules_hash IS NULL AND use_rules_effective_at IS NULL) OR
 (use_rules_version~'^[0-9]+\.[0-9]+$' AND use_rules_hash~'^[a-f0-9]{64}$'
 AND use_rules_version IS NOT NULL AND use_rules_hash IS NOT NULL AND use_rules_effective_at IS NOT NULL));
ALTER TABLE public.billing_order_discounts ADD COLUMN acceptance_rules_version text,ADD COLUMN acceptance_rules_hash text;
ALTER TABLE public.billing_order_discounts ADD CONSTRAINT billing_discount_rules_pair CHECK(
 (acceptance_rules_version IS NULL AND acceptance_rules_hash IS NULL) OR
 (acceptance_rules_version IS NOT NULL AND acceptance_rules_hash IS NOT NULL AND acceptance_rules_hash~'^[a-f0-9]{64}$'));
CREATE TABLE public.referral_rule_acceptances(
 order_id uuid PRIMARY KEY REFERENCES public.billing_live_orders ON DELETE RESTRICT,
 user_id uuid REFERENCES auth.users ON DELETE SET NULL,
 kind text NOT NULL CHECK(kind IN ('welcome_purchase','bonus_purchase')),
 rules_version text NOT NULL CHECK(rules_version~'^[0-9]+\.[0-9]+$'),
 rules_hash text NOT NULL CHECK(rules_hash~'^[a-f0-9]{64}$'),
 discount_kopecks integer NOT NULL CHECK(discount_kopecks>0),
 accepted_at timestamptz NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.referral_rule_acceptances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_rule_acceptances FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

CREATE OR REPLACE FUNCTION public.bind_referral_from_signup() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_code text:=NEW.raw_user_meta_data->>'referral_code'; inviter uuid;
BEGIN
 IF v_code IS NULL THEN RETURN NEW; END IF;
 UPDATE auth.users SET raw_user_meta_data=raw_user_meta_data-'referral_code' WHERE id=NEW.id;
 BEGIN
  IF v_code!~'^[a-f0-9]{32}$' OR NOT coalesce((SELECT enabled FROM public.referral_settings WHERE singleton),false) THEN RETURN NEW; END IF;
  SELECT c.user_id INTO inviter FROM public.referral_codes c JOIN public.user_usage_tiers u ON u.user_id=c.user_id JOIN public.profiles p ON p.id=c.user_id
   WHERE c.code=v_code AND NOT u.is_suspended AND p.room_deletion_requested_at IS NULL;
  IF inviter IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.referral_links(user_id,inviter_id,rules_version,rules_hash,attribution_method)
   VALUES(NEW.id,inviter,NULL,NULL,'signup_link') ON CONFLICT(user_id) DO NOTHING;
 EXCEPTION WHEN OTHERS THEN NULL;
 END;
 RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION public.bind_referral_from_signup() FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

CREATE FUNCTION public.referral_validate_use_rules(p_version text,p_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.referral_settings%ROWTYPE;
BEGIN
 SELECT * INTO s FROM public.referral_settings WHERE singleton FOR SHARE;
 IF s.use_rules_version IS NULL OR s.use_rules_hash IS NULL OR s.use_rules_effective_at IS NULL
  OR s.use_rules_effective_at>clock_timestamp() OR p_version IS DISTINCT FROM s.use_rules_version OR p_hash IS DISTINCT FROM s.use_rules_hash
  THEN RAISE EXCEPTION 'referral_rules_not_ready'; END IF;
END$$;
REVOKE ALL ON FUNCTION public.referral_validate_use_rules(text,text) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

-- Preserve the latest checkout implementation, including the independent99% test promo.
ALTER FUNCTION public.create_referral_billing_checkout(uuid,text,uuid,text,boolean,text,text,text,uuid,boolean,boolean) RENAME TO billing_create_pre_use_rules;
CREATE FUNCTION public.create_referral_billing_checkout(p_user_id uuid,p_product_id text,p_idempotency_key uuid,p_merchant_login text,
 p_add_voice boolean,p_offer_hash text,p_recurring_text text,p_fiscal_text text,p_quote_id uuid,p_use_bonuses boolean,
 p_admissions_enabled boolean DEFAULT true,p_rules_version text DEFAULT NULL,p_rules_hash text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.referral_quotes%ROWTYPE; existing public.billing_live_orders%ROWTYPE; d public.billing_order_discounts%ROWTYPE; result jsonb;
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||p_user_id::text,0));
 SELECT * INTO existing FROM public.billing_live_orders WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND idempotency_key=p_idempotency_key;
 IF FOUND THEN
  SELECT * INTO d FROM public.billing_order_discounts WHERE order_id=existing.id;
  IF p_rules_version IS NOT NULL AND d.acceptance_rules_version IS NOT NULL AND
   (p_rules_version IS DISTINCT FROM d.acceptance_rules_version OR p_rules_hash IS DISTINCT FROM d.acceptance_rules_hash) THEN RAISE EXCEPTION 'idempotency_conflict'; END IF;
  RETURN public.billing_create_pre_use_rules(p_user_id,p_product_id,p_idempotency_key,p_merchant_login,p_add_voice,p_offer_hash,p_recurring_text,p_fiscal_text,p_quote_id,p_use_bonuses,p_admissions_enabled);
 END IF;
 SELECT * INTO q FROM public.referral_quotes WHERE id=p_quote_id AND user_id=p_user_id;
 IF q.welcome_kopecks>0 OR q.bonus_kopecks>0 THEN PERFORM public.referral_validate_use_rules(p_rules_version,p_rules_hash); END IF;
 result:=public.billing_create_pre_use_rules(p_user_id,p_product_id,p_idempotency_key,p_merchant_login,p_add_voice,p_offer_hash,p_recurring_text,p_fiscal_text,p_quote_id,p_use_bonuses,p_admissions_enabled);
 IF q.welcome_kopecks>0 OR q.bonus_kopecks>0 THEN
  UPDATE public.billing_order_discounts SET acceptance_rules_version=p_rules_version,acceptance_rules_hash=p_rules_hash WHERE order_id=(result->>'id')::uuid;
 END IF;
 RETURN result;
END$$;
REVOKE ALL ON FUNCTION public.billing_create_pre_use_rules(uuid,text,uuid,text,boolean,text,text,text,uuid,boolean,boolean),
 public.create_referral_billing_checkout(uuid,text,uuid,text,boolean,text,text,text,uuid,boolean,boolean,text,text) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.create_referral_billing_checkout(uuid,text,uuid,text,boolean,text,text,text,uuid,boolean,boolean,text,text) TO service_role;

-- Selecting a future discount retains its original price/rules evidence, but is
-- not recorded as successful use until the corresponding payment is fulfilled.
ALTER FUNCTION public.set_my_renewal_bonus(uuid,boolean,bigint,integer,timestamptz,bigint,boolean,text,text) RENAME TO referral_set_bonus_pre_use;
CREATE FUNCTION public.set_my_renewal_bonus(p_subscription_id uuid,p_enabled boolean,p_expected_bonus_kopecks bigint,
 p_expected_price_kopecks integer DEFAULT NULL,p_expected_due_at timestamptz DEFAULT NULL,p_expected_price_revision bigint DEFAULT NULL,
 p_conditional_discount boolean DEFAULT false,p_rules_version text DEFAULT NULL,p_rules_hash text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||auth.uid()::text,0));
 IF p_enabled AND NOT EXISTS(SELECT 1 FROM public.referral_reservations WHERE subscription_id=p_subscription_id AND user_id=auth.uid() AND status='reserved' AND order_id IS NULL)
  THEN PERFORM public.referral_validate_use_rules(p_rules_version,p_rules_hash); END IF;
 RETURN public.referral_set_bonus_pre_use(p_subscription_id,p_enabled,p_expected_bonus_kopecks,p_expected_price_kopecks,p_expected_due_at,p_expected_price_revision,p_conditional_discount,p_rules_version,p_rules_hash);
END$$;
REVOKE ALL ON FUNCTION public.referral_set_bonus_pre_use(uuid,boolean,bigint,integer,timestamptz,bigint,boolean,text,text),
 public.set_my_renewal_bonus(uuid,boolean,bigint,integer,timestamptz,bigint,boolean,text,text) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

ALTER FUNCTION public.prepare_billing_renewal(uuid) RENAME TO billing_prepare_pre_use_rules;
CREATE FUNCTION public.prepare_billing_renewal(p_subscription_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; r public.referral_reservations%ROWTYPE;
BEGIN
 result:=public.billing_prepare_pre_use_rules(p_subscription_id);
 IF result IS NOT NULL THEN
  SELECT * INTO r FROM public.referral_reservations WHERE order_id=(result->>'id')::uuid AND status='reserved';
  IF r.consent_rules_version IS NOT NULL AND r.consent_rules_hash IS NOT NULL THEN
   UPDATE public.billing_order_discounts SET acceptance_rules_version=r.consent_rules_version,acceptance_rules_hash=r.consent_rules_hash
    WHERE order_id=r.order_id AND acceptance_rules_version IS NULL;
  END IF;
 END IF;
 RETURN result;
END$$;
REVOKE ALL ON FUNCTION public.billing_prepare_pre_use_rules(uuid),public.prepare_billing_renewal(uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.prepare_billing_renewal(uuid) TO staysee_billing_worker;

ALTER FUNCTION public.confirm_billing_live_order(uuid,integer) RENAME TO billing_confirm_pre_use_rules;
CREATE FUNCTION public.confirm_billing_live_order(p_order_id uuid,p_amount_kopecks integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; o public.billing_live_orders%ROWTYPE; d public.billing_order_discounts%ROWTYPE;
BEGIN
 result:=public.billing_confirm_pre_use_rules(p_order_id,p_amount_kopecks);
 IF result->>'status'='applied' THEN
  SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id;
  SELECT * INTO d FROM public.billing_order_discounts WHERE order_id=o.id;
  IF o.user_id IS NOT NULL AND o.status='applied' AND d.acceptance_rules_version IS NOT NULL AND
   (d.welcome_kopecks>0 OR d.bonus_kopecks>0 AND EXISTS(SELECT 1 FROM public.referral_reservations WHERE order_id=o.id AND status='spent')) THEN
   INSERT INTO public.referral_rule_acceptances(order_id,user_id,kind,rules_version,rules_hash,discount_kopecks,accepted_at)
   VALUES(o.id,o.user_id,CASE WHEN d.welcome_kopecks>0 THEN 'welcome_purchase' ELSE 'bonus_purchase' END,
    d.acceptance_rules_version,d.acceptance_rules_hash,d.welcome_kopecks+d.bonus_kopecks,o.paid_at) ON CONFLICT(order_id) DO NOTHING;
  END IF;
 END IF;
 RETURN result;
END$$;
REVOKE ALL ON FUNCTION public.billing_confirm_pre_use_rules(uuid,integer),public.confirm_billing_live_order(uuid,integer) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.confirm_billing_live_order(uuid,integer) TO service_role;

-- Removing a field is not a server-side eligibility check: close the obsolete
-- authenticated edge operation as well, preserving existing stored links.
CREATE OR REPLACE FUNCTION public.claim_referral_from_api(p_user_id uuid,p_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'referral_signup_only'; END$$;
REVOKE ALL ON FUNCTION public.claim_referral_from_api(uuid,text) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.claim_referral_from_api(uuid,text) TO service_role;

NOTIFY pgrst, 'reload schema';
