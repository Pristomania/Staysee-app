# Referral bonuses: rollout gates and servicing

This branch prepares5% off the invitee's first purchase and5% of its paid service amount for the inviter, after72hours. One point=one ruble; all calculations use integer kopecks, floor percentages, bonus cap30%. No reward for later purchases/renewals. There is no live activation migration or test charge here.

## Deployment order (requires a separate authorized rollout)

1. Reconcile public program/offer/privacy rules and operational refund handling. Do not silently add an advertisement permission or open signup.
2. Verify unused migration numbers166–169 against current main and production migration history. These were renumbered after main published offer165. Back up DB and complete functions tree. Never deploy a four-handler partial overlay.
3. Apply166ledger,167checkout,168renewal,169admin and171refund corrections atomically. Migration170 belongs to the independently published offer1.17; do not reapply it. `referral_settings.enabled` remainsfalse. These functions are interdependent; no user traffic to the new feature before all five migrations.
4. Publish the entire checked backend, including `robokassa-referral`, updated billing/admin functions and shared modules. Keep `verify_jwt=true` on the referral route; it is not a public webhook. Preserve existing webhook signature and billing-worker bearer protection.
5. Only after schema and backend are verified, set `STAYSEE_REFERRALS_INSTALLED=1`. This is the **servicing** switch: wallet/history reads, release of existing reserves and maturation of promised rewards. Leave it1 when later pausing admissions.
6. Publish customer UI with `VITE_STAYSEE_REFERRALS_ENABLED=1` only when the installed route is healthy. This is a build-time UI flag, not authorization or an admission toggle. Old customer tabs retain legacy full-price protocol; eligible invitation purchases require an updated tab.
7. Admission requires BOTH server `STAYSEE_REFERRALS_ENABLED=1` and DB `referral_settings.enabled=true`, after separate authorization. Until then no new invited purchases or bonus selections. Existing signed order snapshots and liabilities must remain serviceable.

Publication is authorized by the owner after verification. Do not alter Robokassa settings, public prices or registration as part of this rollout. Keep admissions disabled until the backend and customer bundle have been verified.

## Pause, not erasure

To pause an admitted program, disable DBadmissions and the server admission flag; keep `STAYSEE_REFERRALS_INSTALLED=1`, customer wallet UI, worker and committed journals. New invitations/quotes/reserves stop, but existing balances/history remain visible, pending rewards mature, confirmed refunds reconcile, and reserves can be removed. Do not delete referral tables/functions or turn off servicing as a kill switch.

## Pricing and verification

- Quote/pricing snapshot binds product, owner, currency amounts, price revision and expiry. Browser-supplied amounts are not accepted. The next renewal consent carries full base price, not first-purchase discounted debit.
- Bonus renewal selection carries exact current gross price, revision, due timestamp and discount. UI shows the proposed net debit before selection. Stale consent is rejected.
- Price/cycle changes hold that subscription for re-consent and enqueue a fixed owner/customer message. Removing a stale reserve does NOT authorize a higher full debit. A new valid bonus selection or a separate explicit full-price confirmation releases the hold; existing notice requirements remain in force. Held subscriptions are excluded from subsequent batches without starving others.
- Callback after a definitive failure/release records paid-but-unfulfilled money for reconciliation, never blindly fulfils a discounted pack. Unknown transport outcome keeps its reservation and is never automatically retried as another financial operation.
- A paid-but-unfulfilled order still settles its own held points. Verified full refund restores only customer-funded points, once. Migration171 replaces referral-refund debt with service absorption: reverse free points, then explicitly conditional future renewal discounts; immutable order prices and legacy guarantees remain protected. No card top-up or future-reward withholding.
- Existing full-refund admin button invokes exact-order entitlement+bonus correction atomically. Partial-refund screen records cumulative returned money for bonus reconciliation only; separately reconcile access/remaining package. It does not call provider refund APIs.
- Owner history shows only that owner's operation kind, time and deltas. No counterparty identity, order/source ID, tier or conversation data. Admin financial operations require current authenticated admin and recent password as before.

## Evidence and boundaries

PGlite SQL tests run in the default offline suite; no production DB environment is read. Browser fixture `tests/browser/referral-bonuses.html` uses fictional API state and deliberately refuses bank navigation. Real bank finality, production permissions, a new public signup, native iPhone/Android and concurrent independent Postgres sessions are separate checks, not proven by a one-session fixture.

Deferred nonblocking polish: owner/time quote index, bounded retention cleanup of unused expired quotes; per-account direct invitation-claim attempt limit and scaling of the global invitation graph lock. Review these before broad program traffic. Do not imply the disabled preparation already collected any referral data.

## Refund correction supplement (171)

- Conditional renewal selection requires reviewed `referral_settings.conditional_rules_version/hash` and matching published frontend metadata, explicit full-price/reduced-discount consent. Migration171 installs approved rules1.1, SHA256 `381d6a4ed94b99f5edd3ed13dfcbd906ee8e80eafb462fd512a46d56fb8fe1dc`, without enabling admissions. Existing consents retain their recorded version. Old1.0 terms cannot authorize the new mechanism.
- Invitation claims and renewal bonus mutations are service-role-only RPCs (`claim_referral_from_api`, `set_referral_bonus_from_api`), called after Auth verifies the bearer owner. Ordinary authenticated clients cannot bypass the edge admission switch through direct mutation RPCs. Owner reads, history and notice dismissal remain owner-scoped.
- Old six-argument clients can remove an existing reservation, but cannot create new guaranteed reservations. A previously confirmed guaranteed reserve never becomes conditional retroactively.
- Frozen payment forms and sent/unknown charges are never repriced. Revoked funding becomes a `referral_service_costs` commitment; payment realizes the expense, definitive release cancels it without returning invalid points. Already spent rewards become a service expense. A later refund of that discounted purchase recovers the service-funded portion instead of minting it as user points.
- Financial costs include the source order, beneficiary, reservation, original/recovered amounts and state/timestamps. Admin “Баллы” has a separate expense report, by recording dates (Moscow), showing current states for that cohort. This is management accounting for discounts, not tax expense recognition under USN6%.
- Owner notices are stored server-side, paged and owner-only. Dismissal is explicit and server-side. Post-payment amounts are joined by exact subscription/due cycle, not current next-renewal price. Old notices do not disappear at payment. Auth purge cascades notices and anonymizes expense owner; conversation-content wiping does not erase financial corrections.
- Provider failure release obtains the wallet before the reservation, matching the refund path even when reconciliation does not own the worker advisory lock. Local Docker daemon was unavailable, so no fresh multi-session Postgres concurrency claim is made.
- Checkout UI: independent compact bonus-balance row above a purchase; “Применить баллы” inside every tariff/package checkout; discounted current price prominent, original current gross struck. Renewal net debit is in subscription management. Invitations/history expand from the compact wallet row; refund notices stay outside collapsed details and are also visible beside the checkout balance.

## First-purchase lapse supplement (172)

- An invited friend who opens the payment of the first purchase and walks away used to stay blocked (`referral_first_order_pending`) until the billing worker got a definitive answer from the provider. The provider's answer for an expired, never-paid invoice is not documented, and no abandoned order had happened in production when this was written.
- Normal path is unchanged: the worker asks the provider after the deadline and closes the order, which releases the claim. New bound: 3 hours after the order's own payment deadline an unpaid initial order stops blocking (`referral_first_order_lapsed`). The provider refuses payment after that deadline, so a payment in flight is not possible by then. The quote, the wallet's `welcomeEligible` and the checkout all use the same helper.
- A paid first order is never replaced. The inviter's reward is still tied to the single order stored in `referral_links.first_order_id`, so a late payment of the abandoned order cannot earn a second reward. Known remaining corner: if both the abandoned order (paid late against all expectation) and its replacement are paid, the friend gets the 5% twice; the reward stays single.
- Points reserved for a bonus purchase on an abandoned first order are still released only by the worker (definitive provider answer); this migration does not touch reservations.
