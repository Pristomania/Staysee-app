# The invitation link works by itself (migration 176)

Acceptance of 05.12.2026 found that the invitation link was lost when the e-mail was confirmed (the code lived in the tab's own storage; the letter is often opened in another browser or on another device), and the person had to type the code by hand into a field.

## How it works now

1. The link `…/?ref=<code>` is kept by the browser for 7 days (`localStorage`, `src/lib/referralViewModel.ts`; the first code wins; a damaged or expired one is dropped).
2. **Create account** sends the code inside the sign-up data (`options.data.referral_code`, `AuthContext.signUp`). Nothing is typed by the person.
3. The database does the linking at the moment the account is made: the trigger `on_auth_user_created_referral` (function `bind_referral_from_signup`, `AFTER INSERT ON auth.users`) takes the code out of the account data, removes it from the stored data, and writes the row in `referral_links` when:
   - the program is switched on (`referral_settings.enabled`);
   - the code exists, belongs to an account that is not suspended and whose room is not being deleted;
   Any other case, and any failure inside the trigger, leaves the registration untouched and writes nothing. A malformed code is ignored.
4. The code is forgotten by the browser as soon as the account exists, and when somebody is signed in on the browser.

The link is therefore bound whichever device opens the confirmation letter. A purchase afterwards works as before (`first_order_id`, rewards, the 3-hour lapse of migration 172).

## What was removed

The field «код приглашения» and its button on the wallet screen (`ReferralWallet`). The edge action `claim` and `claim_referral_invitation` / `claim_referral_from_api` stay in the database and the function: they cost nothing and keep the way open for a later screen. A person who already had an account and no purchase can no longer apply a code by hand.

## Rollout

Apply migration 176 with psql (it only adds a function and a trigger; rollback: `DROP TRIGGER on_auth_user_created_referral ON auth.users; DROP FUNCTION public.bind_referral_from_signup();`). Then publish the site. Order does not matter for safety: an old site sends no code, a new site with no trigger sends a code the database ignores (the key is simply left in the account data until the migration).

## Checks

`scripts/referral-from-signup.test.mjs` (real PostgreSQL via PGlite: binding, suspended / deleted / unknown / malformed codes, program off, no leftover key, a failing insert never stops the registration, rights), `scripts/referral-view-model.test.ts`, `scripts/register-second-screen.test.mjs`, `scripts/signup-sent-card.test.ts`, all in `npm run test:offline`.
