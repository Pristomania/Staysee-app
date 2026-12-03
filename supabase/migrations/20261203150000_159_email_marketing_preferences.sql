-- Optional advertising permission, independent of essential account/payment messages.
-- No historical backfill and no sender/job activation.
CREATE TABLE public.email_marketing_preferences(
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false,
 document_version text,document_sha256 text,email_sha256 text,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(NOT enabled OR (document_version IS NOT NULL AND document_sha256 IS NOT NULL AND email_sha256 IS NOT NULL AND document_sha256 ~ '^[a-f0-9]{64}$' AND email_sha256 ~ '^[a-f0-9]{64}$'))
);
CREATE TABLE public.email_marketing_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 enabled boolean NOT NULL,document_version text NOT NULL,document_sha256 text NOT NULL CHECK(document_sha256 ~ '^[a-f0-9]{64}$'),
 email_sha256 text NOT NULL CHECK(email_sha256 ~ '^[a-f0-9]{64}$'),
 source text NOT NULL CHECK(source IN ('signup','account','support','email_changed')),
 user_agent text CHECK(length(user_agent)<=300),created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.email_marketing_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_marketing_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_marketing_preferences,public.email_marketing_events FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SEQUENCE public.email_marketing_events_id_seq FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.email_marketing_preferences,public.email_marketing_events TO service_role;

CREATE FUNCTION public._set_email_marketing(p_user uuid,p_enabled boolean,p_version text,p_sha text,p_ua text,p_source text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE email_value text;email_hash text;previous public.email_marketing_preferences%ROWTYPE;current_at timestamptz;
BEGIN
 IF p_enabled IS NULL OR p_source NOT IN ('signup','account','support','email_changed') THEN RAISE EXCEPTION 'invalid_marketing_consent';END IF;
 IF p_enabled AND (p_version IS DISTINCT FROM '1' OR p_sha IS DISTINCT FROM 'a07a8722b2b2594d16a38e8d03023f94a375f7dba51783ac8ea6055ed6c3a373') THEN RAISE EXCEPTION 'invalid_marketing_consent';END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('email-marketing:'||p_user::text,0));
 IF p_enabled AND EXISTS(SELECT 1 FROM public.profiles WHERE id=p_user AND room_deletion_requested_at IS NOT NULL) THEN RAISE EXCEPTION 'account_deleted';END IF;
 SELECT email INTO email_value FROM auth.users WHERE id=p_user;
 IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found';END IF;
 email_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.lower(pg_catalog.btrim(coalesce(email_value,''))),'UTF8')),'hex');
 SELECT * INTO previous FROM public.email_marketing_preferences WHERE user_id=p_user FOR UPDATE;
 IF NOT p_enabled AND (previous.user_id IS NULL OR NOT previous.enabled) THEN RETURN pg_catalog.jsonb_build_object('enabled',false,'updatedAt',previous.updated_at);END IF;
 IF p_enabled AND pg_catalog.btrim(coalesce(email_value,''))='' THEN RAISE EXCEPTION 'email_required';END IF;
 IF p_enabled AND previous.enabled AND previous.document_version=p_version AND previous.document_sha256=p_sha AND previous.email_sha256=email_hash THEN RETURN pg_catalog.jsonb_build_object('enabled',true,'updatedAt',previous.updated_at);END IF;
 current_at:=clock_timestamp();
 INSERT INTO public.email_marketing_preferences(user_id,enabled,document_version,document_sha256,email_sha256,updated_at)
 VALUES(p_user,p_enabled,CASE WHEN p_enabled THEN p_version ELSE previous.document_version END,CASE WHEN p_enabled THEN p_sha ELSE previous.document_sha256 END,CASE WHEN p_enabled THEN email_hash ELSE previous.email_sha256 END,current_at)
 ON CONFLICT(user_id) DO UPDATE SET enabled=EXCLUDED.enabled,document_version=EXCLUDED.document_version,document_sha256=EXCLUDED.document_sha256,email_sha256=EXCLUDED.email_sha256,updated_at=EXCLUDED.updated_at;
 INSERT INTO public.email_marketing_events(user_id,enabled,document_version,document_sha256,email_sha256,source,user_agent,created_at)
 VALUES(p_user,p_enabled,CASE WHEN p_enabled THEN p_version ELSE previous.document_version END,CASE WHEN p_enabled THEN p_sha ELSE previous.document_sha256 END,CASE WHEN p_enabled THEN email_hash ELSE previous.email_sha256 END,p_source,nullif(pg_catalog.left(p_ua,300),''),current_at);
 RETURN pg_catalog.jsonb_build_object('enabled',p_enabled,'updatedAt',current_at);
END$$;
REVOKE ALL ON FUNCTION public._set_email_marketing(uuid,boolean,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.get_my_email_marketing() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid();result jsonb;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'not_signed_in';END IF;
 SELECT pg_catalog.jsonb_build_object('enabled',p.enabled AND p.email_sha256=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.lower(pg_catalog.btrim(coalesce(a.email,''))),'UTF8')),'hex'),'updatedAt',p.updated_at)
 INTO result FROM public.email_marketing_preferences p JOIN auth.users a ON a.id=p.user_id WHERE p.user_id=u;
 RETURN coalesce(result,pg_catalog.jsonb_build_object('enabled',false,'updatedAt',NULL));
END$$;
CREATE FUNCTION public.set_my_email_marketing(p_enabled boolean,p_version text DEFAULT NULL,p_sha256 text DEFAULT NULL,p_user_agent text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid();BEGIN IF u IS NULL THEN RAISE EXCEPTION 'not_signed_in';END IF;
 RETURN public._set_email_marketing(u,p_enabled,p_version,p_sha256,p_user_agent,'account');END$$;
REVOKE ALL ON FUNCTION public.get_my_email_marketing(),public.set_my_email_marketing(boolean,text,text,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.get_my_email_marketing(),public.set_my_email_marketing(boolean,text,text,text) TO authenticated;

CREATE FUNCTION public.admin_revoke_email_marketing(p_user_id uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT public._set_email_marketing(p_user_id,false,NULL,NULL,NULL,'support')$$;
CREATE FUNCTION public.can_send_marketing_email(p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.email_marketing_preferences p JOIN auth.users a ON a.id=p.user_id JOIN public.profiles r ON r.id=a.id
 WHERE p.user_id=p_user_id AND p.enabled AND a.email_confirmed_at IS NOT NULL AND r.room_deletion_requested_at IS NULL
 AND p.email_sha256=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.lower(pg_catalog.btrim(coalesce(a.email,''))),'UTF8')),'hex'))$$;
REVOKE ALL ON FUNCTION public.admin_revoke_email_marketing(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.can_send_marketing_email(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revoke_email_marketing(uuid),public.can_send_marketing_email(uuid) TO service_role;

CREATE FUNCTION public.record_signup_email_marketing() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p jsonb:=NEW.raw_user_meta_data->'consents'->'email_marketing';BEGIN
 -- INSERT only: a later metadata edit can never recreate a withdrawn permission.
 IF p->'accepted'='true'::jsonb AND p->>'version'='1' AND p->>'sha256'='a07a8722b2b2594d16a38e8d03023f94a375f7dba51783ac8ea6055ed6c3a373' THEN
  PERFORM public._set_email_marketing(NEW.id,true,p->>'version',p->>'sha256',NEW.raw_user_meta_data->'consents'->>'user_agent','signup');
 END IF;RETURN NEW;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'email_marketing_signup_not_recorded';RETURN NEW;END$$;
CREATE FUNCTION public.revoke_marketing_on_email_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN IF pg_catalog.lower(pg_catalog.btrim(coalesce(NEW.email,''))) IS DISTINCT FROM pg_catalog.lower(pg_catalog.btrim(coalesce(OLD.email,''))) THEN
 PERFORM public._set_email_marketing(NEW.id,false,NULL,NULL,NULL,'email_changed');END IF;RETURN NEW;END$$;
REVOKE ALL ON FUNCTION public.record_signup_email_marketing(),public.revoke_marketing_on_email_change() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER on_auth_user_created_email_marketing AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.record_signup_email_marketing();
CREATE TRIGGER on_auth_email_changed_marketing AFTER UPDATE OF email ON auth.users FOR EACH ROW EXECUTE FUNCTION public.revoke_marketing_on_email_change();

-- The login identity is retained for the re-registration cooldown; advertising proof is not.
CREATE FUNCTION public.erase_marketing_on_room_deletion() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.room_deletion_requested_at IS NOT NULL THEN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('email-marketing:'||NEW.id::text,0));
  DELETE FROM public.email_marketing_events WHERE user_id=NEW.id;
  DELETE FROM public.email_marketing_preferences WHERE user_id=NEW.id;
  UPDATE auth.users SET raw_user_meta_data=raw_user_meta_data #- '{consents,email_marketing}' WHERE id=NEW.id;
 END IF;RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION public.erase_marketing_on_room_deletion() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER on_profile_room_deleted_marketing AFTER INSERT OR UPDATE OF room_deletion_requested_at ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.erase_marketing_on_room_deletion();
NOTIFY pgrst,'reload schema';
