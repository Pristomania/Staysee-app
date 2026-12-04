-- 169: audit-only admin operations, no provider transfers.
CREATE INDEX referral_ledger_dates ON public.referral_ledger(created_at,id);
CREATE TABLE public.referral_admin_adjustments(
 request_id uuid PRIMARY KEY,admin_id uuid REFERENCES auth.users ON DELETE SET NULL,user_id uuid REFERENCES auth.users ON DELETE SET NULL,
 amount_kopecks bigint NOT NULL,reason text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.referral_admin_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_admin_adjustments FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
CREATE FUNCTION public.admin_referral_adjust(p_admin_id uuid,p_user_id uuid,p_amount_kopecks bigint,p_reason text,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior public.referral_admin_adjustments%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=p_admin_id) THEN RAISE EXCEPTION 'not_admin'; END IF;
 IF p_user_id IS NULL OR p_request_id IS NULL OR p_amount_kopecks IS NULL OR p_amount_kopecks=0 OR abs(p_amount_kopecks)>1000000000 OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 8 AND 300 THEN RAISE EXCEPTION 'invalid_referral_adjustment'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('referral-adjust:'||p_request_id::text,0));
 SELECT * INTO prior FROM public.referral_admin_adjustments WHERE request_id=p_request_id;
 IF FOUND THEN
  IF prior.admin_id IS DISTINCT FROM p_admin_id OR prior.user_id IS DISTINCT FROM p_user_id OR prior.amount_kopecks<>p_amount_kopecks OR prior.reason<>trim(p_reason) THEN RAISE EXCEPTION 'referral_idempotency_conflict'; END IF;
  RETURN jsonb_build_object('recorded',true,'duplicate',true);
 END IF;
 PERFORM public.referral_write(p_user_id,'admin-adjust:'||p_request_id::text,p_amount_kopecks,0,0,'adjustment',NULL);
 INSERT INTO public.referral_admin_adjustments(request_id,admin_id,user_id,amount_kopecks,reason) VALUES(p_request_id,p_admin_id,p_user_id,p_amount_kopecks,trim(p_reason));
 INSERT INTO public.admin_audit_log(admin_id,action,target_user_id,details) VALUES(p_admin_id,'referral_adjust',p_user_id,jsonb_build_object('request_id',p_request_id,'amount_kopecks',p_amount_kopecks,'reason',trim(p_reason)));
 RETURN jsonb_build_object('recorded',true,'duplicate',false);
END$$;
CREATE FUNCTION public.admin_referral_report(p_admin_id uuid,p_since timestamptz,p_until timestamptz,p_search text DEFAULT '',p_limit integer DEFAULT 50,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rows jsonb; total bigint; operations jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=p_admin_id) THEN RAISE EXCEPTION 'not_admin'; END IF;
 IF p_since IS NULL OR p_until IS NULL OR p_until<=p_since OR p_search IS NULL OR length(p_search)>100 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'invalid_referral_filter'; END IF;
 SELECT count(*) INTO total FROM public.referral_wallets w LEFT JOIN auth.users u ON u.id=w.user_id WHERE p_search='' OR u.email ILIKE p_search||'%' OR w.user_id::text=p_search;
 SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') INTO rows FROM (
  SELECT w.user_id,u.email,w.free_kopecks,w.pending_kopecks,w.reserved_kopecks,(SELECT count(*) FROM public.referral_links l WHERE l.inviter_id=w.user_id) AS invitations
  FROM public.referral_wallets w LEFT JOIN auth.users u ON u.id=w.user_id WHERE p_search='' OR u.email ILIKE p_search||'%' OR w.user_id::text=p_search ORDER BY w.user_id LIMIT p_limit OFFSET p_offset
 )t;
 SELECT jsonb_build_object('maturedKopecks',coalesce(sum(free_delta) FILTER(WHERE kind='mature'),0),
  'spentKopecks',coalesce(sum(-reserved_delta) FILTER(WHERE kind='spend'),0),
  'restoredKopecks',coalesce(sum(free_delta) FILTER(WHERE kind='refund' AND free_delta>0),0),
  'reversedKopecks',coalesce(sum(-free_delta-pending_delta) FILTER(WHERE kind='refund' AND (free_delta<0 OR pending_delta<0)),0)) INTO operations
 FROM public.referral_ledger WHERE created_at>=p_since AND created_at<p_until;
 RETURN jsonb_build_object('enabled',(SELECT enabled FROM public.referral_settings WHERE singleton),'total',total,'rows',rows,'operations',operations);
END$$;
CREATE FUNCTION public.admin_referral_reconcile_refund(p_admin_id uuid,p_order_id uuid,p_expected_user uuid,p_expected_invoice text,p_amount_kopecks integer,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.billing_live_orders%ROWTYPE; result jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=p_admin_id) THEN RAISE EXCEPTION 'not_admin'; END IF;
 IF p_request_id IS NULL THEN RAISE EXCEPTION 'invalid_referral_refund'; END IF;
 SELECT * INTO o FROM public.billing_live_orders WHERE id=p_order_id;
 IF NOT FOUND OR o.user_id IS DISTINCT FROM p_expected_user OR o.invoice_id::text IS DISTINCT FROM p_expected_invoice THEN RAISE EXCEPTION 'refund_owner_mismatch'; END IF;
 result:=public.apply_referral_refund(p_order_id,p_amount_kopecks,'admin:'||p_admin_id::text||':'||p_request_id::text);
 IF result->>'duplicate'='false' THEN INSERT INTO public.admin_audit_log(admin_id,action,target_user_id,details) VALUES(p_admin_id,'referral_refund',o.user_id,jsonb_build_object('order_id',o.id,'cumulative_kopecks',p_amount_kopecks,'request_id',p_request_id)); END IF;
 RETURN result;
END$$;
REVOKE ALL ON FUNCTION public.admin_referral_adjust(uuid,uuid,bigint,text,uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
REVOKE ALL ON FUNCTION public.admin_referral_report(uuid,timestamptz,timestamptz,text,integer,integer) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
REVOKE ALL ON FUNCTION public.admin_referral_reconcile_refund(uuid,uuid,uuid,text,integer,uuid) FROM PUBLIC,anon,authenticated,service_role,staysee_billing_worker;
GRANT EXECUTE ON FUNCTION public.admin_referral_adjust(uuid,uuid,bigint,text,uuid),public.admin_referral_report(uuid,timestamptz,timestamptz,text,integer,integer),public.admin_referral_reconcile_refund(uuid,uuid,uuid,text,integer,uuid) TO service_role;
