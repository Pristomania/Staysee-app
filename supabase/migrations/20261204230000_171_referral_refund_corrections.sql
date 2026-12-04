-- 171: conditional future discounts; absorbed losses never become customer debt.
-- Rules1.1 are already published; admissions remain OFF until an explicit rollout.
ALTER TABLE public.referral_settings ADD COLUMN conditional_rules_version text,
 ADD COLUMN conditional_rules_hash text CHECK(conditional_rules_hash IS NULL OR conditional_rules_hash~'^[a-f0-9]{64}$');
ALTER TABLE public.referral_reservations ADD COLUMN conditional_discount boolean NOT NULL DEFAULT false,
 ADD COLUMN conditional_price_kopecks integer,ADD COLUMN consent_rules_version text,ADD COLUMN consent_rules_hash text;
ALTER TABLE public.referral_ledger DROP CONSTRAINT referral_ledger_kind_check;
ALTER TABLE public.referral_ledger ADD CHECK(kind IN ('pending','mature','reserve','release','spend','refund','adjustment','service_cover','reserve_correction'));
CREATE TABLE public.referral_service_costs(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid REFERENCES auth.users ON DELETE SET NULL,
 source_order_id uuid REFERENCES public.billing_live_orders ON DELETE RESTRICT,
 reservation_id uuid REFERENCES public.referral_reservations ON DELETE RESTRICT,
 reference text NOT NULL UNIQUE,amount_kopecks bigint NOT NULL CHECK(amount_kopecks>0),
 recovered_kopecks bigint NOT NULL DEFAULT 0 CHECK(recovered_kopecks>=0 AND recovered_kopecks<=amount_kopecks),
 restored_before_kopecks bigint NOT NULL DEFAULT 0 CHECK(restored_before_kopecks>=0),
 state text NOT NULL CHECK(state IN ('committed','realized','cancelled')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),settled_at timestamptz
);
CREATE TABLE public.referral_notices(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
 reference text NOT NULL UNIQUE,
 reservation_id uuid REFERENCES public.referral_reservations ON DELETE RESTRICT,
 subscription_id uuid REFERENCES public.billing_subscriptions ON DELETE RESTRICT,
 due_at timestamptz,base_kopecks integer,
 previous_bonus_kopecks bigint,bonus_kopecks bigint,
 reversed_kopecks bigint NOT NULL CHECK(reversed_kopecks>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),dismissed_at timestamptz
);
CREATE INDEX referral_notices_owner ON public.referral_notices(user_id,created_at DESC,id) WHERE dismissed_at IS NULL;
CREATE INDEX referral_service_cost_dates ON public.referral_service_costs(created_at,id);
ALTER TABLE public.referral_service_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_service_costs,public.referral_notices FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

-- Separate opt-in: old six-argument clients retain the old promised-price guarantee.
ALTER FUNCTION public.set_my_renewal_bonus(uuid,boolean,bigint,integer,timestamptz,bigint) RENAME TO referral_set_bonus_legacy;
REVOKE ALL ON FUNCTION public.referral_set_bonus_legacy(uuid,boolean,bigint,integer,timestamptz,bigint) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
CREATE FUNCTION public.set_my_renewal_bonus(p_subscription_id uuid,p_enabled boolean,p_expected_bonus_kopecks bigint,
 p_expected_price_kopecks integer DEFAULT NULL,p_expected_due_at timestamptz DEFAULT NULL,p_expected_price_revision bigint DEFAULT NULL,
 p_conditional_discount boolean DEFAULT false,p_rules_version text DEFAULT NULL,p_rules_hash text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; prior_reserve uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||auth.uid()::text,0));
 SELECT id INTO prior_reserve FROM public.referral_reservations WHERE subscription_id=p_subscription_id AND user_id=auth.uid() AND status='reserved' AND order_id IS NULL;
 IF p_enabled AND p_conditional_discount THEN
  IF p_rules_version IS NULL OR p_rules_version='1.0' OR p_rules_hash IS NULL OR NOT EXISTS(
   SELECT 1 FROM public.referral_settings WHERE conditional_rules_version=p_rules_version AND conditional_rules_hash=p_rules_hash
  ) THEN RAISE EXCEPTION 'referral_rules_not_ready'; END IF;
 END IF;
 result:=public.referral_set_bonus_legacy(p_subscription_id,p_enabled,p_expected_bonus_kopecks,p_expected_price_kopecks,p_expected_due_at,p_expected_price_revision);
 IF p_enabled AND prior_reserve IS NULL AND p_conditional_discount IS DISTINCT FROM true THEN RAISE EXCEPTION 'referral_rules_not_ready'; END IF;
 IF p_enabled AND p_conditional_discount AND prior_reserve IS NULL THEN
  -- Existing guaranteed reservations must never be converted retroactively.
  UPDATE public.referral_reservations SET conditional_discount=true,conditional_price_kopecks=p_expected_price_kopecks,
   consent_rules_version=p_rules_version,consent_rules_hash=p_rules_hash WHERE subscription_id=p_subscription_id AND user_id=auth.uid() AND status='reserved' AND order_id IS NULL;
 END IF;
 RETURN result;
END$$;
REVOKE ALL ON FUNCTION public.set_my_renewal_bonus(uuid,boolean,bigint,integer,timestamptz,bigint,boolean,text,text) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.set_my_renewal_bonus(uuid,boolean,bigint,integer,timestamptz,bigint,boolean,text,text) TO authenticated;

-- Reservation funding becomes an actual discount expense only when the payment settles.
CREATE FUNCTION public.referral_settle_service_cost() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE covered bigint;
BEGIN
 IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 IF NEW.status='spent' THEN
  UPDATE public.referral_service_costs SET state='realized',settled_at=clock_timestamp() WHERE reservation_id=NEW.id AND state='committed';
 ELSIF NEW.status='released' THEN
  SELECT coalesce(sum(amount_kopecks),0) INTO covered FROM public.referral_service_costs WHERE reservation_id=NEW.id AND state='committed';
  IF covered>0 AND NEW.user_id IS NOT NULL THEN
   PERFORM public.referral_write(NEW.user_id,'cover-release:'||NEW.id::text,-covered,0,0,'service_cover',NEW.order_id);
  END IF;
  UPDATE public.referral_service_costs SET state='cancelled',settled_at=clock_timestamp() WHERE reservation_id=NEW.id AND state='committed';
 END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER referral_settle_service_cost AFTER UPDATE OF status ON public.referral_reservations FOR EACH ROW EXECUTE FUNCTION public.referral_settle_service_cost();
REVOKE ALL ON FUNCTION public.referral_settle_service_cost() FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

-- Provider reconciliation does not hold the owner's advisory lock. Take the wallet
-- before the reservation here, matching the refund path, so failure/refund cannot deadlock.
ALTER FUNCTION public.referral_release(uuid) RENAME TO referral_release_pre_cost;
REVOKE ALL ON FUNCTION public.referral_release_pre_cost(uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
CREATE FUNCTION public.referral_release(p_reservation uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid;
BEGIN
 SELECT user_id INTO owner_id FROM public.referral_reservations WHERE id=p_reservation;
 PERFORM 1 FROM public.referral_wallets WHERE user_id=owner_id FOR UPDATE;
 PERFORM public.referral_release_pre_cost(p_reservation);
END$$;
REVOKE ALL ON FUNCTION public.referral_release(uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

ALTER FUNCTION public.apply_referral_refund(uuid,bigint,text) RENAME TO referral_apply_refund_legacy;
REVOKE ALL ON FUNCTION public.referral_apply_refund_legacy(uuid,bigint,text) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
CREATE FUNCTION public.apply_referral_refund(p_order_id uuid,p_cumulative_refunded_kopecks bigint,p_operator_reference text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.billing_live_orders%ROWTYPE; reward public.referral_rewards%ROWTYPE; result jsonb; w public.referral_wallets%ROWTYPE;
 r public.referral_reservations%ROWTYPE; s public.billing_subscriptions%ROWTYPE; p public.billing_product_prices%ROWTYPE;
 delta bigint; missing bigint; cut bigint; cover bigint; left_cover bigint; amount bigint; existing_cover bigint;
 notified boolean:=false; cost public.referral_service_costs%ROWTYPE; restored_before bigint; restored_now bigint; restore_budget bigint; recovery bigint;
BEGIN
 SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id FOR UPDATE;
 SELECT * INTO reward FROM public.referral_rewards WHERE order_id=p_order_id;
 IF reward.beneficiary_id IS NOT NULL THEN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing-renew:'||reward.beneficiary_id::text,0));
  PERFORM 1 FROM public.user_usage_tiers WHERE user_id=reward.beneficiary_id FOR UPDATE;
  SELECT * INTO reward FROM public.referral_rewards WHERE order_id=p_order_id FOR UPDATE;
 END IF;
 SELECT coalesce(restored_kopecks,0) INTO restored_before FROM public.referral_refund_totals WHERE order_id=o.id;
 result:=public.referral_apply_refund_legacy(p_order_id,p_cumulative_refunded_kopecks,p_operator_reference);
 IF result->>'duplicate'='true' THEN RETURN result; END IF;
 SELECT coalesce(restored_kopecks,0) INTO restored_now FROM public.referral_refund_totals WHERE order_id=o.id;
 restore_budget:=greatest(coalesce(restored_now,0)-coalesce(restored_before,0),0);
 -- Return only customer-funded points. Invalidated rewards covered by the service
 -- cannot be minted again by refunding the later discounted purchase.
 IF restore_budget>0 AND o.user_id IS NOT NULL THEN
  FOR cost IN SELECT c.* FROM public.referral_service_costs c JOIN public.referral_reservations r0 ON r0.id=c.reservation_id
   WHERE r0.order_id=o.id AND c.state='realized' AND c.recovered_kopecks<c.amount_kopecks ORDER BY c.id FOR UPDATE OF c LOOP
   SELECT * INTO r FROM public.referral_reservations WHERE id=cost.reservation_id;
   recovery:=least(restore_budget,greatest(least(cost.amount_kopecks,cost.amount_kopecks*greatest(restored_now-cost.restored_before_kopecks,0)/greatest(r.amount_kopecks-cost.restored_before_kopecks,1))-cost.recovered_kopecks,0));
   IF recovery>0 THEN
    PERFORM public.referral_write(o.user_id,'cover-refund:'||md5(p_operator_reference)||':'||cost.id::text,-recovery,0,0,'service_cover',o.id);
    UPDATE public.referral_service_costs SET recovered_kopecks=recovered_kopecks+recovery,
     state=CASE WHEN recovered_kopecks+recovery=amount_kopecks THEN 'cancelled' ELSE 'realized' END,settled_at=clock_timestamp() WHERE id=cost.id;
    restore_budget:=restore_budget-recovery;
   END IF;
  END LOOP;
 END IF;
 IF reward.beneficiary_id IS NULL THEN RETURN result; END IF;
 SELECT reward.amount_kopecks-amount_kopecks INTO delta FROM public.referral_rewards WHERE id=reward.id;
 IF coalesce(delta,0)<=0 THEN RETURN result; END IF;
 SELECT * INTO w FROM public.referral_wallets WHERE user_id=reward.beneficiary_id FOR UPDATE;
 missing:=CASE WHEN reward.matured THEN least(delta,greatest(-w.free_kopecks,0)) ELSE 0 END;
 -- Only explicitly conditional, not-yet-frozen, same-price/cycle reserves may be reduced.
 FOR r IN SELECT * FROM public.referral_reservations WHERE user_id=reward.beneficiary_id AND status='reserved' AND order_id IS NULL AND conditional_discount ORDER BY created_at,id FOR UPDATE LOOP
  EXIT WHEN missing=0;
  SELECT * INTO s FROM public.billing_subscriptions WHERE id=r.subscription_id;
  SELECT * INTO p FROM public.billing_product_prices WHERE product_id=s.plan_id;
  IF NOT s.auto_renew OR s.status<>'active' OR r.due_at IS DISTINCT FROM s.next_charge_at OR r.price_revision<>p.revision OR r.conditional_price_kopecks<>p.amount_kopecks THEN CONTINUE; END IF;
  cut:=least(missing,r.amount_kopecks);
  PERFORM public.referral_write(reward.beneficiary_id,'reserve-correction:'||md5(p_operator_reference)||':'||r.id::text,cut,0,-cut,'reserve_correction',NULL);
  IF cut=r.amount_kopecks THEN UPDATE public.referral_reservations SET status='released' WHERE id=r.id;
  ELSE UPDATE public.referral_reservations SET amount_kopecks=amount_kopecks-cut WHERE id=r.id; END IF;
  INSERT INTO public.referral_notices(user_id,reference,reservation_id,subscription_id,due_at,base_kopecks,previous_bonus_kopecks,bonus_kopecks,reversed_kopecks)
   VALUES(reward.beneficiary_id,p_operator_reference||':'||r.id::text,r.id,s.id,r.due_at,p.amount_kopecks,r.amount_kopecks,r.amount_kopecks-cut,delta);
  notified:=true;missing:=missing-cut;
 END LOOP;
 -- Preserve frozen/legacy price promises. Any uncovered amount is borne by the service.
 cover:=missing;left_cover:=cover;
 IF cover>0 THEN
  FOR r IN SELECT * FROM public.referral_reservations WHERE user_id=reward.beneficiary_id AND status='reserved' ORDER BY created_at,id FOR UPDATE LOOP
   EXIT WHEN left_cover=0;
   SELECT coalesce(sum(amount_kopecks),0) INTO existing_cover FROM public.referral_service_costs WHERE reservation_id=r.id AND state='committed';
   amount:=least(left_cover,r.amount_kopecks-existing_cover);
   IF amount>0 THEN
    INSERT INTO public.referral_service_costs(user_id,source_order_id,reservation_id,reference,amount_kopecks,state)
     VALUES(reward.beneficiary_id,o.id,r.id,p_operator_reference||':'||r.id::text,amount,'committed');
    left_cover:=left_cover-amount;
    IF r.subscription_id IS NOT NULL AND r.due_at IS NOT NULL THEN
     SELECT * INTO s FROM public.billing_subscriptions WHERE id=r.subscription_id;
     SELECT * INTO p FROM public.billing_product_prices WHERE product_id=s.plan_id;
     INSERT INTO public.referral_notices(user_id,reference,reservation_id,subscription_id,due_at,base_kopecks,previous_bonus_kopecks,bonus_kopecks,reversed_kopecks)
      VALUES(reward.beneficiary_id,p_operator_reference||':protected:'||r.id::text,r.id,r.subscription_id,r.due_at,
       CASE WHEN r.price_revision=p.revision THEN p.amount_kopecks ELSE NULL END,r.amount_kopecks,r.amount_kopecks,delta);
     notified:=true;
    END IF;
   END IF;
  END LOOP;
  -- Attribute already consumed points to their spend, so a later own return
  -- reverses the expense instead of creating spendable invalidated rewards.
  FOR r IN SELECT * FROM public.referral_reservations WHERE user_id=reward.beneficiary_id AND status='spent' ORDER BY created_at,id FOR UPDATE LOOP
   EXIT WHEN left_cover=0;
   SELECT coalesce(sum(amount_kopecks-recovered_kopecks),0) INTO existing_cover FROM public.referral_service_costs WHERE reservation_id=r.id AND state='realized';
   SELECT coalesce(restored_kopecks,0) INTO restored_before FROM public.referral_refund_totals WHERE order_id=r.order_id;
   amount:=least(left_cover,greatest(r.amount_kopecks-coalesce(restored_before,0)-existing_cover,0));
   IF amount>0 THEN
    INSERT INTO public.referral_service_costs(user_id,source_order_id,reservation_id,reference,amount_kopecks,restored_before_kopecks,state,settled_at)
     VALUES(reward.beneficiary_id,o.id,r.id,p_operator_reference||':spent:'||r.id::text,amount,coalesce(restored_before,0),'realized',clock_timestamp());
    left_cover:=left_cover-amount;
   END IF;
  END LOOP;
  IF left_cover>0 THEN
   INSERT INTO public.referral_service_costs(user_id,source_order_id,reference,amount_kopecks,state,settled_at)
    VALUES(reward.beneficiary_id,o.id,p_operator_reference||':spent',left_cover,'realized',clock_timestamp());
  END IF;
  PERFORM public.referral_write(reward.beneficiary_id,'service-cover:'||p_operator_reference,cover,0,0,'service_cover',o.id);
 END IF;
 IF NOT notified THEN
  INSERT INTO public.referral_notices(user_id,reference,reversed_kopecks) VALUES(reward.beneficiary_id,p_operator_reference,delta);
 END IF;
 RETURN result;
END$$;
REVOKE ALL ON FUNCTION public.apply_referral_refund(uuid,bigint,text) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;

CREATE FUNCTION public.get_my_referral_notices(p_offset integer DEFAULT 0,p_limit integer DEFAULT 20) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rows jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 10000 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'invalid_referral_filter'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') INTO rows FROM(
  SELECT n.id,'invited_purchase_refund'::text AS reason,n.created_at AS "createdAt",n.reversed_kopecks AS "reversedKopecks",
   n.base_kopecks-n.previous_bonus_kopecks AS "previousPayableKopecks",
   n.base_kopecks-n.bonus_kopecks AS "payableKopecks",n.due_at AS "dueAt",
   paid.paid_at AS "paidAt",CASE WHEN paid.paid_at IS NOT NULL THEN paid.amount_kopecks ELSE NULL END AS "paidKopecks"
  FROM public.referral_notices n
  LEFT JOIN LATERAL(
   SELECT o.paid_at,o.amount_kopecks FROM public.billing_checkout_details d JOIN public.billing_live_orders o ON o.id=d.order_id
   WHERE o.user_id=auth.uid() AND d.phase='renewal' AND (
    n.subscription_id=d.subscription_id AND n.due_at=d.due_at
    OR d.order_id=(SELECT order_id FROM public.referral_reservations WHERE id=n.reservation_id)
   )
   LIMIT 1
  )paid ON true
  WHERE n.user_id=auth.uid() AND n.dismissed_at IS NULL ORDER BY n.created_at DESC,n.id DESC LIMIT p_limit OFFSET p_offset
 )t;
 RETURN jsonb_build_object('rows',rows);
END$$;
CREATE FUNCTION public.dismiss_my_referral_notice(p_notice_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 UPDATE public.referral_notices SET dismissed_at=coalesce(dismissed_at,clock_timestamp()) WHERE id=p_notice_id AND user_id=auth.uid();
 RETURN jsonb_build_object('dismissed',FOUND);
END$$;
REVOKE ALL ON FUNCTION public.get_my_referral_notices(integer,integer),public.dismiss_my_referral_notice(uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.get_my_referral_notices(integer,integer),public.dismiss_my_referral_notice(uuid) TO authenticated;

-- Separate control of new consent from older protected reservations.
ALTER FUNCTION public.get_my_referral_renewal(uuid) RENAME TO referral_get_renewal_legacy;
REVOKE ALL ON FUNCTION public.referral_get_renewal_legacy(uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
CREATE FUNCTION public.get_my_referral_renewal(p_subscription_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 RETURN public.referral_get_renewal_legacy(p_subscription_id)||(
  SELECT jsonb_build_object('conditionalRulesVersion',conditional_rules_version,'conditionalRulesHash',conditional_rules_hash)
   FROM public.referral_settings WHERE singleton
 );
END$$;
REVOKE ALL ON FUNCTION public.get_my_referral_renewal(uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.get_my_referral_renewal(uuid) TO authenticated;

CREATE FUNCTION public.admin_referral_expenses(p_admin_id uuid,p_since timestamptz,p_until timestamptz,p_limit integer DEFAULT 50,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rows jsonb; totals jsonb; total bigint;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=p_admin_id) THEN RAISE EXCEPTION 'not_admin'; END IF;
 IF p_since IS NULL OR p_until IS NULL OR p_until<=p_since OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'invalid_referral_filter'; END IF;
 -- Period is the recording date; state totals reflect the current reconciliation state of that cohort.
 SELECT count(*),jsonb_build_object(
  'realizedKopecks',coalesce(sum(amount_kopecks-recovered_kopecks) FILTER(WHERE state='realized'),0),
  'committedKopecks',coalesce(sum(amount_kopecks) FILTER(WHERE state='committed'),0),
  'cancelledKopecks',coalesce(sum(amount_kopecks) FILTER(WHERE state='cancelled'),0)
 ) INTO total,totals FROM public.referral_service_costs WHERE created_at>=p_since AND created_at<p_until;
 SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') INTO rows FROM(
  SELECT c.id::text,c.user_id,c.source_order_id,c.reservation_id,c.amount_kopecks,c.recovered_kopecks,c.state,c.created_at,c.settled_at
  FROM public.referral_service_costs c WHERE c.created_at>=p_since AND c.created_at<p_until ORDER BY c.created_at DESC,c.id DESC LIMIT p_limit OFFSET p_offset
 )t;
 RETURN jsonb_build_object('totals',totals,'rows',rows,'total',total);
END$$;
REVOKE ALL ON FUNCTION public.admin_referral_expenses(uuid,timestamptz,timestamptz,integer,integer) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.admin_referral_expenses(uuid,timestamptz,timestamptz,integer,integer) TO service_role;

-- Only new invitations/selections use published rules1.1. Existing consent is immutable.
ALTER TABLE public.referral_links ALTER COLUMN rules_version SET DEFAULT '1.1',
 ALTER COLUMN rules_hash SET DEFAULT '381d6a4ed94b99f5edd3ed13dfcbd906ee8e80eafb462fd512a46d56fb8fe1dc';
UPDATE public.referral_settings SET conditional_rules_version='1.1',
 conditional_rules_hash='381d6a4ed94b99f5edd3ed13dfcbd906ee8e80eafb462fd512a46d56fb8fe1dc' WHERE singleton;

-- Admissions must cross the authenticated edge handler as well as the DB flag.
-- Read/history/dismissal stay owner-scoped. Only the server's service key can
-- invoke mutation wrappers with the user verified by Auth; the browser cannot
-- forge that argument or bypass the edge pause flag through PostgREST.
REVOKE ALL ON FUNCTION public.claim_referral_invitation(text),public.set_my_renewal_bonus(uuid,boolean,bigint,integer,timestamptz,bigint,boolean,text,text) FROM authenticated;
CREATE FUNCTION public.claim_referral_from_api(p_user_id uuid,p_code text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior_sub text:=current_setting('request.jwt.claim.sub',true); result jsonb;
BEGIN
 IF p_user_id IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 PERFORM set_config('request.jwt.claim.sub',p_user_id::text,true);
 BEGIN result:=public.claim_referral_invitation(p_code);
 EXCEPTION WHEN OTHERS THEN PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true); RAISE; END;
 PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
 RETURN result;
END$$;
CREATE FUNCTION public.set_referral_bonus_from_api(p_user_id uuid,p_subscription_id uuid,p_enabled boolean,p_expected_bonus_kopecks bigint,
 p_expected_price_kopecks integer DEFAULT NULL,p_expected_due_at timestamptz DEFAULT NULL,p_expected_price_revision bigint DEFAULT NULL,
 p_conditional_discount boolean DEFAULT false,p_rules_version text DEFAULT NULL,p_rules_hash text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior_sub text:=current_setting('request.jwt.claim.sub',true); result jsonb;
BEGIN
 IF p_user_id IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
 PERFORM set_config('request.jwt.claim.sub',p_user_id::text,true);
 BEGIN result:=public.set_my_renewal_bonus(p_subscription_id,p_enabled,p_expected_bonus_kopecks,p_expected_price_kopecks,p_expected_due_at,p_expected_price_revision,p_conditional_discount,p_rules_version,p_rules_hash);
 EXCEPTION WHEN OTHERS THEN PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true); RAISE; END;
 PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
 RETURN result;
END$$;
REVOKE ALL ON FUNCTION public.claim_referral_from_api(uuid,text),public.set_referral_bonus_from_api(uuid,uuid,boolean,bigint,integer,timestamptz,bigint,boolean,text,text) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.claim_referral_from_api(uuid,text),public.set_referral_bonus_from_api(uuid,uuid,boolean,bigint,integer,timestamptz,bigint,boolean,text,text) TO service_role;
