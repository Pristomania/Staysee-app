-- 176: an invitation link now follows the person through the registration, so nobody types a code.
--
-- Why: the app kept the code of the link only in the browser tab where the link was opened. The confirmation letter is
-- opened in another browser or on a phone more often than not, and the code was lost (acceptance 05.12: the invited
-- friend registered by the link and had no inviter afterwards). Now the registration form hands the code to the sign-up
-- (it goes into the new account's metadata, like the agreements), and this trigger links the new account to the inviter
-- the moment the account is created, on whatever device the letter is opened.
--
-- Rules kept (the same as when the code was typed in the wallet, see claim_referral_invitation):
--  * only while the program is on, only for a code of an existing inviter who is not suspended and whose room is not being deleted;
--  * never the person to themselves (a new account owns no code yet, and the table forbids a link to oneself anyway);
--  * anything wrong with the code is silently ignored: an invitation must never stop a registration;
--  * the code is taken out of the metadata at once (it is needed only here and should not travel in the login token).
CREATE OR REPLACE FUNCTION public.bind_referral_from_signup() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_code text := NEW.raw_user_meta_data ->> 'referral_code';
  v_inviter uuid;
BEGIN
  IF v_code IS NULL THEN RETURN NEW; END IF;
  UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data - 'referral_code' WHERE id = NEW.id;
  BEGIN
    IF v_code !~ '^[a-f0-9]{32}$' OR NOT coalesce((SELECT enabled FROM public.referral_settings WHERE singleton), false) THEN
      RETURN NEW;
    END IF;
    SELECT c.user_id INTO v_inviter
      FROM public.referral_codes c
      JOIN public.user_usage_tiers u ON u.user_id = c.user_id
      JOIN public.profiles p ON p.id = c.user_id
     WHERE c.code = v_code AND NOT u.is_suspended AND p.room_deletion_requested_at IS NULL;
    IF v_inviter IS NULL THEN RETURN NEW; END IF;
    INSERT INTO public.referral_links (user_id, inviter_id) VALUES (NEW.id, v_inviter) ON CONFLICT (user_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.bind_referral_from_signup() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created_referral ON auth.users;
CREATE TRIGGER on_auth_user_created_referral AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.bind_referral_from_signup();
