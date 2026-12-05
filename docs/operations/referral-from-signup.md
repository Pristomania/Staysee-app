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

The field «код приглашения» and its wallet button were removed in migration176's release. The draft corrective migration180 now closes the legacy manual claim on the server as well. A referral link is technical attribution, not acceptance of any rules. New signup rows explicitly have NULL rules fields; historical rows are retained unchanged.

## Coordinated draft rollout (not deployed)

Migration176 is not edited. Apply corrective180 only as part of a separately authorized joint release with the final rules1.2 and matching checkout functions/client. Finalize document dates and hashes first, then configure both use_rules_version/hash/effective_at and conditional_rules_version/hash consistently. New discounted orders fail closed while this configuration is absent. Existing frozen orders and selected1.1 reserves keep their original terms.

Paid and fulfilled welcome-discount or bonus purchases record order-scoped evidence in the private referral_rule_acceptances journal. Signup, quote, accrual, pending orders and renewal selection alone do not. No additional referral checkbox or acceptance notice is added. Rules remain accessible in Documents and below the balance.

Do not roll back by removing the signup trigger alone or rewriting historical evidence. No live migration, deployment or program activation was performed for this draft. See referral-auto-invitation-documents-20261205.md for coordinated-release constraints.

## Checks

`scripts/referral-from-signup.test.mjs` (real PostgreSQL via PGlite: binding, suspended / deleted / unknown / malformed codes, program off, no leftover key, a failing insert never stops the registration, rights), `scripts/referral-view-model.test.ts`, `scripts/register-second-screen.test.mjs`, `scripts/signup-sent-card.test.ts`, all in `npm run test:offline`.
