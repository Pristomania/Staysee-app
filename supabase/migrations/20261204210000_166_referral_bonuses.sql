-- 166: prepared referral ledger after the independently published offer165.
-- Never enables payments, signup, or the program.
CREATE TABLE public.referral_settings(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),enabled boolean NOT NULL DEFAULT false
);
INSERT INTO public.referral_settings DEFAULT VALUES;
CREATE TABLE public.referral_wallets(
 user_id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,
 free_kopecks bigint NOT NULL DEFAULT 0,
 pending_kopecks bigint NOT NULL DEFAULT 0 CHECK(pending_kopecks>=0),
 reserved_kopecks bigint NOT NULL DEFAULT 0 CHECK(reserved_kopecks>=0)
);
CREATE TABLE public.referral_codes(
 user_id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,code text NOT NULL UNIQUE CHECK(code~'^[a-f0-9]{32}$')
);
CREATE TABLE public.referral_links(
 user_id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,
 inviter_id uuid REFERENCES auth.users ON DELETE SET NULL,
 first_order_id uuid UNIQUE REFERENCES public.billing_live_orders ON DELETE RESTRICT,
 rules_version text NOT NULL DEFAULT '1.0',
 rules_hash text NOT NULL DEFAULT 'b69a3438d54fd88915732761bd4c40398c8600c3e4bd0e3e7663ebf529a97dde',
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),CHECK(user_id<>inviter_id)
);
CREATE TABLE public.referral_ledger(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,user_id uuid REFERENCES auth.users ON DELETE SET NULL,
 source_key text NOT NULL UNIQUE CHECK(length(source_key) BETWEEN 1 AND 200),
 free_delta bigint NOT NULL,pending_delta bigint NOT NULL,reserved_delta bigint NOT NULL,
 kind text NOT NULL CHECK(kind IN ('pending','mature','reserve','release','spend','refund','adjustment')),
 order_id uuid REFERENCES public.billing_live_orders ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.referral_rewards(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid UNIQUE REFERENCES public.billing_live_orders ON DELETE RESTRICT,
 beneficiary_id uuid REFERENCES auth.users ON DELETE SET NULL,
 amount_kopecks bigint NOT NULL CHECK(amount_kopecks>=0),
 available_at timestamptz NOT NULL,matured boolean NOT NULL DEFAULT false,
 refunded_kopecks bigint NOT NULL DEFAULT 0 CHECK(refunded_kopecks>=0)
);
CREATE INDEX referral_rewards_due ON public.referral_rewards(available_at,id) WHERE NOT matured;
CREATE TABLE public.referral_reservations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid REFERENCES auth.users ON DELETE SET NULL,
 subscription_id uuid REFERENCES public.billing_subscriptions ON DELETE RESTRICT,
 order_id uuid UNIQUE REFERENCES public.billing_live_orders ON DELETE RESTRICT,
 due_at timestamptz,price_revision bigint,
 amount_kopecks bigint NOT NULL CHECK(amount_kopecks>0),
 status text NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','spent','released')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX referral_one_renewal_reserve ON public.referral_reservations(subscription_id) WHERE status='reserved' AND order_id IS NULL;
CREATE TABLE public.billing_order_discounts(
 order_id uuid PRIMARY KEY REFERENCES public.billing_live_orders ON DELETE RESTRICT,
 gross_kopecks integer NOT NULL CHECK(gross_kopecks>0),
 welcome_kopecks integer NOT NULL DEFAULT 0 CHECK(welcome_kopecks>=0),
 bonus_kopecks integer NOT NULL DEFAULT 0 CHECK(bonus_kopecks>=0),
 payable_kopecks integer NOT NULL CHECK(payable_kopecks>0),
 CHECK(gross_kopecks-welcome_kopecks-bonus_kopecks=payable_kopecks),
 CHECK(welcome_kopecks=0 OR bonus_kopecks=0),CHECK(bonus_kopecks<=gross_kopecks::bigint*30/100)
);
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['referral_settings','referral_wallets','referral_codes','referral_links','referral_ledger','referral_rewards','referral_reservations','billing_order_discounts'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker',t);
 END LOOP;
END$$;

-- Internal operation: delta and idempotency are a single transaction.
CREATE FUNCTION public.referral_write(p_user uuid,p_source text,p_free bigint,p_pending bigint,p_reserved bigint,p_kind text,p_order uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior public.referral_ledger%ROWTYPE;
BEGIN
 IF p_user IS NULL OR p_source IS NULL OR p_free IS NULL OR p_pending IS NULL OR p_reserved IS NULL THEN RAISE EXCEPTION 'invalid_referral_operation'; END IF;
 INSERT INTO public.referral_wallets(user_id) VALUES(p_user) ON CONFLICT DO NOTHING;
 PERFORM 1 FROM public.referral_wallets WHERE user_id=p_user FOR UPDATE;
 SELECT * INTO prior FROM public.referral_ledger WHERE source_key=p_source;
 IF FOUND THEN
  IF prior.user_id IS DISTINCT FROM p_user OR prior.free_delta IS DISTINCT FROM p_free OR prior.pending_delta IS DISTINCT FROM p_pending
   OR prior.reserved_delta IS DISTINCT FROM p_reserved OR prior.kind IS DISTINCT FROM p_kind OR prior.order_id IS DISTINCT FROM p_order THEN RAISE EXCEPTION 'referral_idempotency_conflict'; END IF;
  RETURN false;
 END IF;
 INSERT INTO public.referral_ledger(user_id,source_key,free_delta,pending_delta,reserved_delta,kind,order_id)
 VALUES(p_user,p_source,p_free,p_pending,p_reserved,p_kind,p_order);
 UPDATE public.referral_wallets SET free_kopecks=free_kopecks+p_free,pending_kopecks=pending_kopecks+p_pending,reserved_kopecks=reserved_kopecks+p_reserved WHERE user_id=p_user;
 RETURN true;
END$$;
REVOKE ALL ON FUNCTION public.referral_write(uuid,text,bigint,bigint,bigint,text,uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

CREATE FUNCTION public.get_my_referral_wallet() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid:=auth.uid(); w public.referral_wallets%ROWTYPE; active boolean; own_code text;
BEGIN
 IF owner_id IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_usage_tiers u JOIN public.profiles p ON p.id=u.user_id WHERE u.user_id=owner_id AND NOT u.is_suspended AND p.room_deletion_requested_at IS NULL) THEN RAISE EXCEPTION 'account_inactive'; END IF;
 SELECT enabled INTO active FROM public.referral_settings WHERE singleton;
 IF active THEN
  INSERT INTO public.referral_codes(user_id,code) VALUES(owner_id,replace(gen_random_uuid()::text,'-','')) ON CONFLICT(user_id) DO NOTHING;
 END IF;
 SELECT code INTO own_code FROM public.referral_codes WHERE user_id=owner_id;
 SELECT * INTO w FROM public.referral_wallets WHERE user_id=owner_id;
 RETURN jsonb_build_object('enabled',active,'code',own_code,'availableKopecks',coalesce(w.free_kopecks,0),'pendingKopecks',coalesce(w.pending_kopecks,0),
  'reservedKopecks',coalesce(w.reserved_kopecks,0),'invitationCount',(SELECT count(*) FROM public.referral_links WHERE inviter_id=owner_id),
  'welcomeEligible',active AND EXISTS(SELECT 1 FROM public.referral_links WHERE user_id=owner_id AND inviter_id IS NOT NULL AND first_order_id IS NULL)
   AND NOT EXISTS(SELECT 1 FROM public.user_usage_tiers WHERE user_id=owner_id AND first_real_purchase_at IS NOT NULL));
END$$;

CREATE FUNCTION public.claim_referral_invitation(p_code text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid:=auth.uid(); inviter uuid; prior uuid;
BEGIN
 IF owner_id IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 IF NOT coalesce((SELECT enabled FROM public.referral_settings WHERE singleton),false) THEN RAISE EXCEPTION 'referrals_disabled'; END IF;
 IF p_code IS NULL OR p_code!~'^[a-f0-9]{32}$' THEN RAISE EXCEPTION 'invalid_referral_code'; END IF;
 -- Serializes graph edits; no buyer/worker lock is ever taken after this from another path.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('referral-invitations',0));
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||owner_id::text,0));
 PERFORM 1 FROM public.user_usage_tiers WHERE user_id=owner_id AND NOT is_suspended AND first_real_purchase_at IS NULL FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=owner_id AND room_deletion_requested_at IS NULL)
  OR EXISTS(SELECT 1 FROM public.billing_live_orders o WHERE user_id=owner_id AND (paid_at IS NOT NULL OR status='pending' AND NOT EXISTS(SELECT 1 FROM public.billing_checkout_details d WHERE d.order_id=o.id AND d.dispatch_state IN ('failed','not_sent')))) THEN RAISE EXCEPTION 'referral_not_eligible'; END IF;
 SELECT c.user_id INTO inviter FROM public.referral_codes c JOIN public.user_usage_tiers u ON u.user_id=c.user_id JOIN public.profiles p ON p.id=c.user_id
  WHERE c.code=p_code AND NOT u.is_suspended AND p.room_deletion_requested_at IS NULL;
 IF inviter IS NULL THEN RAISE EXCEPTION 'invalid_referral_code'; END IF;
 IF inviter=owner_id THEN RAISE EXCEPTION 'self_referral'; END IF;
 SELECT inviter_id INTO prior FROM public.referral_links WHERE user_id=owner_id;
 IF FOUND THEN
  IF prior IS DISTINCT FROM inviter THEN RAISE EXCEPTION 'referral_already_claimed'; END IF;
  RETURN jsonb_build_object('claimed',true,'duplicate',true);
 END IF;
 IF EXISTS(WITH RECURSIVE ancestors(id) AS (SELECT inviter UNION SELECT l.inviter_id FROM public.referral_links l JOIN ancestors a ON l.user_id=a.id WHERE l.inviter_id IS NOT NULL) SELECT 1 FROM ancestors WHERE id=owner_id) THEN RAISE EXCEPTION 'referral_cycle'; END IF;
 INSERT INTO public.referral_links(user_id,inviter_id) VALUES(owner_id,inviter);
 RETURN jsonb_build_object('claimed',true,'duplicate',false);
END$$;

CREATE FUNCTION public.mature_referral_rewards(p_limit integer DEFAULT 100) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE reward public.referral_rewards%ROWTYPE; processed integer:=0;
BEGIN
 IF p_limit IS NULL OR p_limit<1 OR p_limit>100 THEN RAISE EXCEPTION 'invalid_referral_limit'; END IF;
 FOR reward IN SELECT * FROM public.referral_rewards WHERE NOT matured AND available_at<=clock_timestamp() ORDER BY available_at,id LIMIT p_limit FOR UPDATE SKIP LOCKED LOOP
  IF reward.beneficiary_id IS NOT NULL THEN
   PERFORM public.referral_write(reward.beneficiary_id,'mature:'||reward.id::text,reward.amount_kopecks,-reward.amount_kopecks,0,'mature',reward.order_id);
  END IF;
  UPDATE public.referral_rewards SET matured=true WHERE id=reward.id;
  processed:=processed+1;
 END LOOP;
 RETURN processed;
END$$;

CREATE FUNCTION public.referral_release(p_reservation uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.referral_reservations%ROWTYPE;
BEGIN
 SELECT * INTO r FROM public.referral_reservations WHERE id=p_reservation FOR UPDATE;
 IF NOT FOUND OR r.status<>'reserved' THEN RETURN; END IF;
 IF r.order_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.billing_live_orders o LEFT JOIN public.billing_checkout_details d ON d.order_id=o.id WHERE o.id=r.order_id AND (o.paid_at IS NOT NULL OR o.status='pending' AND (d.phase='initial' OR d.dispatch_state NOT IN ('failed','not_sent')))) THEN RAISE EXCEPTION 'referral_order_unresolved'; END IF;
 IF r.user_id IS NOT NULL THEN PERFORM public.referral_write(r.user_id,'release:'||r.id::text,r.amount_kopecks,0,-r.amount_kopecks,'release',r.order_id); END IF;
 UPDATE public.referral_reservations SET status='released' WHERE id=r.id;
END$$;

CREATE FUNCTION public.set_my_renewal_bonus(p_subscription_id uuid,p_enabled boolean,p_expected_bonus_kopecks bigint,p_expected_price_kopecks integer DEFAULT NULL,p_expected_due_at timestamptz DEFAULT NULL,p_expected_price_revision bigint DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid:=auth.uid(); s public.billing_subscriptions%ROWTYPE; w public.referral_wallets%ROWTYPE; r public.referral_reservations%ROWTYPE; p public.billing_product_prices%ROWTYPE; amount bigint;
BEGIN
 IF owner_id IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 IF p_enabled IS NULL OR p_expected_bonus_kopecks IS NULL OR p_expected_bonus_kopecks<0 THEN RAISE EXCEPTION 'invalid_referral_operation'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||owner_id::text,0));
 PERFORM 1 FROM public.user_usage_tiers WHERE user_id=owner_id FOR UPDATE;
 SELECT * INTO s FROM public.billing_subscriptions WHERE id=p_subscription_id AND user_id=owner_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'subscription_not_found'; END IF;
 SELECT * INTO STRICT p FROM public.billing_product_prices WHERE product_id=s.plan_id;
 IF p_expected_price_kopecks IS DISTINCT FROM p.amount_kopecks OR p_expected_due_at IS DISTINCT FROM s.next_charge_at OR p_expected_price_revision IS DISTINCT FROM p.revision THEN RAISE EXCEPTION 'referral_quote_changed'; END IF;
 IF EXISTS(SELECT 1 FROM public.billing_live_orders o JOIN public.billing_checkout_details d ON d.order_id=o.id WHERE d.subscription_id=s.id AND d.phase='renewal' AND o.status='pending' AND d.dispatch_state NOT IN ('failed','not_sent')) THEN RAISE EXCEPTION 'renewal_not_resolved'; END IF;
 SELECT * INTO r FROM public.referral_reservations WHERE subscription_id=s.id AND status='reserved' AND order_id IS NULL FOR UPDATE;
 IF NOT p_enabled THEN
  IF r.id IS NOT NULL THEN
   PERFORM public.referral_release(r.id);
   IF r.due_at IS DISTINCT FROM s.next_charge_at OR r.price_revision<>p.revision OR EXISTS(SELECT 1 FROM public.referral_renewal_holds WHERE subscription_id=s.id) THEN
    INSERT INTO public.referral_renewal_holds(subscription_id,due_at,reason) VALUES(s.id,s.next_charge_at,'bonus_reconsent') ON CONFLICT(subscription_id) DO NOTHING;
   ELSE DELETE FROM public.referral_renewal_holds WHERE subscription_id=s.id; END IF;
  ELSE
   -- Second, explicit full-price confirmation after a stale reserve was removed.
   DELETE FROM public.referral_renewal_holds WHERE subscription_id=s.id;
  END IF;
  RETURN jsonb_build_object('reservedKopecks',0);
 END IF;
 IF NOT coalesce((SELECT enabled FROM public.referral_settings WHERE singleton),false) THEN RAISE EXCEPTION 'referrals_disabled'; END IF;
 IF s.status<>'active' OR NOT s.auto_renew OR s.next_charge_at IS NULL OR s.next_charge_at<=clock_timestamp() AND NOT EXISTS(SELECT 1 FROM public.referral_renewal_holds WHERE subscription_id=s.id AND due_at=s.next_charge_at)
  OR NOT EXISTS(SELECT 1 FROM public.user_usage_tiers u JOIN public.profiles x ON x.id=u.user_id WHERE u.user_id=owner_id AND NOT u.is_suspended AND x.room_deletion_requested_at IS NULL) THEN RAISE EXCEPTION 'subscription_not_active'; END IF;
 IF r.id IS NOT NULL THEN
  IF r.amount_kopecks<>p_expected_bonus_kopecks OR r.due_at IS DISTINCT FROM s.next_charge_at OR r.price_revision<>p.revision THEN RAISE EXCEPTION 'referral_quote_changed'; END IF;
  RETURN jsonb_build_object('reservedKopecks',r.amount_kopecks);
 END IF;
 INSERT INTO public.referral_wallets(user_id) VALUES(owner_id) ON CONFLICT DO NOTHING;
 SELECT * INTO w FROM public.referral_wallets WHERE user_id=owner_id FOR UPDATE;
 amount:=least(greatest(w.free_kopecks,0),p.amount_kopecks::bigint*30/100);
 IF amount<=0 OR amount<>p_expected_bonus_kopecks THEN RAISE EXCEPTION 'referral_quote_changed'; END IF;
 INSERT INTO public.referral_reservations(user_id,subscription_id,due_at,price_revision,amount_kopecks) VALUES(owner_id,s.id,s.next_charge_at,p.revision,amount) RETURNING * INTO r;
 PERFORM public.referral_write(owner_id,'reserve:'||r.id::text,-amount,0,amount,'reserve',NULL);
 DELETE FROM public.referral_renewal_holds WHERE subscription_id=s.id;
 RETURN jsonb_build_object('reservedKopecks',amount);
END$$;

REVOKE ALL ON FUNCTION public.get_my_referral_wallet(),public.claim_referral_invitation(text),public.mature_referral_rewards(integer),public.referral_release(uuid),public.set_my_renewal_bonus(uuid,boolean,bigint,integer,timestamptz,bigint) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.get_my_referral_wallet(),public.claim_referral_invitation(text),public.set_my_renewal_bonus(uuid,boolean,bigint,integer,timestamptz,bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mature_referral_rewards(integer) TO staysee_billing_worker,service_role;

CREATE FUNCTION public.get_my_referral_history(p_offset integer DEFAULT 0,p_limit integer DEFAULT 20) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 10000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'invalid_referral_filter'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') INTO result FROM (
  SELECT md5(auth.uid()::text||':'||id::text) AS id,kind,free_delta AS "availableDeltaKopecks",pending_delta AS "pendingDeltaKopecks",reserved_delta AS "reservedDeltaKopecks",created_at AS "createdAt"
  FROM public.referral_ledger WHERE user_id=auth.uid() ORDER BY id DESC LIMIT p_limit OFFSET p_offset
 ) t;
 RETURN jsonb_build_object('rows',result);
END$$;
REVOKE ALL ON FUNCTION public.get_my_referral_history(integer,integer) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.get_my_referral_history(integer,integer) TO authenticated;
