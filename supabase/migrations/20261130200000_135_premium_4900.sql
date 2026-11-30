-- 135: premium costs 4 900 rubles (owner's decision of 30.11.2026), was 4 990. The two order functions are those of
-- migration 117 with that one amount changed; their rights stay as they are. Whoever redefines them later keeps these
-- amounts (a test reads the last definition).

CREATE OR REPLACE FUNCTION public.create_billing_live_order(p_user_id uuid,p_product_id text,p_idempotency_key uuid,p_merchant_login text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_row public.user_usage_tiers%ROWTYPE; v_order public.billing_live_orders%ROWTYPE;
  v_now timestamptz; v_amount integer; v_name text;
BEGIN
  IF NOT coalesce((SELECT create_enabled FROM public.billing_live_settings WHERE singleton),false) THEN
    RAISE EXCEPTION 'live_creation_disabled' USING ERRCODE='22023';
  END IF;
  IF p_idempotency_key IS NULL OR p_merchant_login IS NULL OR p_merchant_login !~ '^[A-Za-z0-9_-]{1,100}$' THEN
    RAISE EXCEPTION 'invalid_order_input' USING ERRCODE='22023';
  END IF;
  CASE p_product_id
    WHEN 'basic' THEN v_amount:=249000; v_name:='Базовый StaySee AI, 30 дней';
    WHEN 'premium' THEN v_amount:=490000; v_name:='Премиум StaySee AI, 30 дней';
    WHEN 'pack100' THEN v_amount:=99000; v_name:='100 сообщений StaySee AI';
    WHEN 'voice60' THEN v_amount:=39000; v_name:='60 минут голоса StaySee AI';
    ELSE RAISE EXCEPTION 'unknown_product' USING ERRCODE='22023';
  END CASE;
  SELECT * INTO v_row FROM public.user_usage_tiers WHERE user_id=p_user_id FOR UPDATE;
  v_now:=clock_timestamp();
  IF NOT FOUND OR v_row.is_suspended OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_user_id AND room_deletion_requested_at IS NULL) THEN
    RAISE EXCEPTION 'account_inactive' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_order FROM public.billing_live_orders
    WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND idempotency_key=p_idempotency_key FOR UPDATE;
  IF FOUND THEN
    IF v_order.product_id<>p_product_id THEN RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE='22023'; END IF;
    RETURN to_jsonb(v_order)-'idempotency_key';
  END IF;
  -- Voice works on a paid plan only: nobody is sold minutes that cannot be used.
  IF p_product_id='voice60' AND NOT public.conversation_paid_features_for(p_user_id) THEN
    RAISE EXCEPTION 'voice_pack_needs_plan' USING ERRCODE='22023';
  END IF;
  IF p_product_id NOT IN ('pack100','voice60') AND NOT (p_product_id='premium' AND v_row.tier='basic' AND v_row.access_source='purchase'
    AND NOT v_row.unlimited_usage AND v_row.paid_access_until>v_now) AND (v_row.unlimited_usage OR
    (v_row.tier<>'free' AND NOT(v_row.access_source='purchase' AND v_row.paid_access_until<=v_now))) THEN
    RAISE EXCEPTION 'monthly_plan_not_purchasable' USING ERRCODE='22023';
  END IF;
  IF p_product_id NOT IN ('pack100','voice60') AND EXISTS(SELECT 1 FROM public.billing_live_orders
    WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND product_id NOT IN ('pack100','voice60') AND status='pending' AND expires_at>v_now) THEN
    RAISE EXCEPTION 'monthly_order_pending' USING ERRCODE='22023';
  END IF;
  IF (SELECT count(*) FROM public.billing_live_orders WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND created_at>v_now-interval '1 minute')>=3
    OR (SELECT count(*) FROM public.billing_live_orders WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND created_at>v_now-interval '1 hour')>=10
    OR (SELECT count(*) FROM public.billing_live_orders WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND status='pending' AND expires_at>v_now)>=3 THEN
    RAISE EXCEPTION 'too_many_orders' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.billing_live_orders(user_id,merchant_login,product_id,amount_kopecks,product_name,idempotency_key,created_at,expires_at,purchase_kind)
    VALUES(p_user_id,p_merchant_login,p_product_id,v_amount,v_name,p_idempotency_key,v_now,v_now+interval '1 hour',
      CASE WHEN p_product_id='premium' AND v_row.tier='basic' AND v_row.access_source='purchase'
        AND NOT v_row.unlimited_usage AND v_row.paid_access_until>v_now THEN 'upgrade' ELSE 'new_period' END) RETURNING * INTO v_order;
  RETURN to_jsonb(v_order)-'idempotency_key';
END;
$$;

CREATE OR REPLACE FUNCTION public.create_robokassa_test_order(p_user_id uuid,p_product_id text,p_idempotency_key uuid,p_merchant_login text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_suspended boolean;
  v_order public.robokassa_test_orders%ROWTYPE;
  v_amount integer;
  v_name text;
BEGIN
  IF p_idempotency_key IS NULL OR p_merchant_login IS NULL OR p_merchant_login !~ '^[A-Za-z0-9_-]{1,100}$' THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid_order';
  END IF;
  CASE p_product_id
    WHEN 'basic' THEN v_amount:=249000;v_name:='StaySee AI: Базовый, 30 дней';
    WHEN 'premium' THEN v_amount:=490000;v_name:='StaySee AI: Премиум, 30 дней';
    WHEN 'pack100' THEN v_amount:=99000;v_name:='StaySee AI: 100 сообщений';
    WHEN 'voice60' THEN v_amount:=39000;v_name:='StaySee AI: 60 минут голоса';
    ELSE RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='unknown_product';
  END CASE;
  -- Serializes retries/rate-limit checks per user without changing the usage row.
  SELECT is_suspended INTO v_suspended FROM public.user_usage_tiers WHERE user_id=p_user_id FOR UPDATE;
  IF NOT FOUND OR v_suspended IS DISTINCT FROM false
    OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=p_user_id AND room_deletion_requested_at IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='account_unavailable';
  END IF;
  -- Expire abandoned test checkouts; retain their IDs/receipt so a delayed signed result can still be recorded.
  UPDATE public.robokassa_test_orders SET status='expired'
    WHERE user_id=p_user_id AND status='pending' AND expires_at<=now();
  SELECT * INTO v_order FROM public.robokassa_test_orders
    WHERE user_id=p_user_id AND merchant_login=p_merchant_login AND idempotency_key=p_idempotency_key;
  IF FOUND THEN
    IF v_order.product_id<>p_product_id THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='idempotency_conflict';END IF;
    RETURN public.robokassa_test_order_json(v_order);
  END IF;
  IF p_product_id IN ('basic','premium') AND EXISTS (
    SELECT 1 FROM public.robokassa_test_orders WHERE user_id=p_user_id AND merchant_login=p_merchant_login
      AND status='pending' AND product_id IN ('basic','premium')
  ) THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='monthly_order_pending';END IF;
  IF (SELECT count(*) FROM public.robokassa_test_orders WHERE user_id=p_user_id AND created_at>now()-interval '1 minute')>=3
    OR (SELECT count(*) FROM public.robokassa_test_orders WHERE user_id=p_user_id AND created_at>now()-interval '1 hour')>=10
    OR (SELECT count(*) FROM public.robokassa_test_orders WHERE user_id=p_user_id AND status='pending')>=3 THEN
    RAISE EXCEPTION USING ERRCODE='54000',MESSAGE='too_many_orders';
  END IF;
  INSERT INTO public.robokassa_test_orders(user_id,merchant_login,idempotency_key,product_id,amount_kopecks,product_name,receipt_json)
    VALUES(p_user_id,p_merchant_login,p_idempotency_key,p_product_id,v_amount,v_name,
      jsonb_build_object('sno','usn_income','items',jsonb_build_array(jsonb_build_object(
        'name',v_name,'quantity',1,'sum',v_amount/100.0,'payment_method','full_prepayment','payment_object','service','tax','none'
      )))::text) RETURNING * INTO v_order;
  RETURN public.robokassa_test_order_json(v_order);
END;
$$;
