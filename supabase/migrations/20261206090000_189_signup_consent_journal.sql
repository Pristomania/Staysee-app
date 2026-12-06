-- Public creation is checked by the CAPTCHA gateway against published proofs.
-- Trusted administrative identities may omit metadata; never invent their consent.
-- If proofs ARE supplied, incomplete data or journal failure must abort insertion.
CREATE OR REPLACE FUNCTION public.record_signup_consents() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_consents jsonb; v_type text; v_item jsonb; v_user_agent text;
BEGIN
 IF NOT coalesce(NEW.raw_user_meta_data ? 'consents',false) THEN RETURN NEW; END IF;
 v_consents:=NEW.raw_user_meta_data->'consents';
 IF pg_catalog.jsonb_typeof(v_consents) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'signup_consents_invalid' USING ERRCODE='22023'; END IF;
 IF pg_catalog.jsonb_typeof(v_consents->'user_agent')='string' THEN v_user_agent:=pg_catalog.left(v_consents->>'user_agent',300); END IF;
 FOREACH v_type IN ARRAY ARRAY['terms','pd_processing','age_18'] LOOP
  v_item:=v_consents->v_type;
  IF pg_catalog.jsonb_typeof(v_item) IS DISTINCT FROM 'object'
   OR pg_catalog.jsonb_typeof(v_item->'version') IS DISTINCT FROM 'string'
   OR pg_catalog.jsonb_typeof(v_item->'sha256') IS DISTINCT FROM 'string'
   OR pg_catalog.char_length(v_item->>'version') NOT BETWEEN 1 AND 40
   OR (v_item->>'version') !~ '^[0-9]+(\.[0-9]+)*$'
   OR (v_item->>'sha256') !~ '^[0-9a-f]{64}$'
   OR (v_item-'version'-'sha256')<>'{}'::jsonb THEN
   RAISE EXCEPTION 'signup_consents_invalid' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.user_consents(user_id,consent_type,document_version,document_sha256,user_agent)
   VALUES(NEW.id,v_type,v_item->>'version',v_item->>'sha256',nullif(v_user_agent,''));
 END LOOP;
 RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION public.record_signup_consents() FROM PUBLIC,anon,authenticated,service_role;
-- Trigger execution does not require granting its function to the inserting role.
