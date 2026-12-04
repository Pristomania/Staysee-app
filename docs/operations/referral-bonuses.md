# Referral bonuses: disabled preparation and rollout gates

This branch prepares5% off the invitee's first purchase and5% of its paid service amount for the inviter, after72hours. One point=one ruble; all calculations use integer kopecks, floor percentages, bonus cap30%. No reward for later purchases/renewals. There is no live activation migration or test charge here.

## Deployment order (requires a separate authorized rollout)

1. Reconcile public program/offer/privacy rules and operational refund handling. Do not silently add an advertisement permission or open signup.
2. Verify unused migration numbers166–169 against current main and production migration history. These were renumbered after main published offer165. Back up DB and complete functions tree. Never deploy a four-handler partial overlay.
3. Apply166ledger,167checkout,168renewal,169admin in timestamp order. `referral_settings.enabled` remainsfalse. These functions are interdependent; no user traffic to the new feature before all four migrations.
4. Publish the entire checked backend, including `robokassa-referral`, updated billing/admin functions and shared modules. Keep `verify_jwt=true` on the referral route; it is not a public webhook. Preserve existing webhook signature and billing-worker bearer protection.
5. Only after schema and backend are verified, set `STAYSEE_REFERRALS_INSTALLED=1`. This is the **servicing** switch: wallet/history reads, release of existing reserves and maturation of promised rewards. Leave it1 when later pausing admissions.
6. Publish customer UI with `VITE_STAYSEE_REFERRALS_ENABLED=1` only when the installed route is healthy. This is a build-time UI flag, not authorization or an admission toggle. Old customer tabs retain legacy full-price protocol; eligible invitation purchases require an updated tab.
7. Admission requires BOTH server `STAYSEE_REFERRALS_ENABLED=1` and DB `referral_settings.enabled=true`, after separate authorization. Until then no new invited purchases or bonus selections. Existing signed order snapshots and liabilities must remain serviceable.

The current task does not perform steps1–7 on production, does not alter Robokassa settings, and does not change public prices or registration.

## Pause, not erasure

To pause an admitted program, disable DBadmissions and the server admission flag; keep `STAYSEE_REFERRALS_INSTALLED=1`, customer wallet UI, worker and committed journals. New invitations/quotes/reserves stop, but existing balances/history remain visible, pending rewards mature, confirmed refunds reconcile, and reserves can be removed. Do not delete referral tables/functions or turn off servicing as a kill switch.

## Pricing and verification

- Quote/pricing snapshot binds product, owner, currency amounts, price revision and expiry. Browser-supplied amounts are not accepted. The next renewal consent carries full base price, not first-purchase discounted debit.
- Bonus renewal selection carries exact current gross price, revision, due timestamp and discount. UI shows the proposed net debit before selection. Stale consent is rejected.
- Price/cycle changes hold that subscription for re-consent and enqueue a fixed owner/customer message. Removing a stale reserve does NOT authorize a higher full debit. A new valid bonus selection or a separate explicit full-price confirmation releases the hold; existing notice requirements remain in force. Held subscriptions are excluded from subsequent batches without starving others.
- Callback after a definitive failure/release records paid-but-unfulfilled money for reconciliation, never blindly fulfils a discounted pack. Unknown transport outcome keeps its reservation and is never automatically retried as another financial operation.
- A paid-but-unfulfilled order still settles its own held points. Verified full refund restores only actually spent points, once. Reward corrections can make free balance negative, never collect a card debt or invalidate already accepted reserved net price.
- Existing full-refund admin button invokes exact-order entitlement+bonus correction atomically. Partial-refund screen records cumulative returned money for bonus reconciliation only; separately reconcile access/remaining package. It does not call provider refund APIs.
- Owner history shows only that owner's operation kind, time and deltas. No counterparty identity, order/source ID, tier or conversation data. Admin financial operations require current authenticated admin and recent password as before.

## Evidence and boundaries

PGlite SQL tests run in the default offline suite; no production DB environment is read. Browser fixture `tests/browser/referral-bonuses.html` uses fictional API state and deliberately refuses bank navigation. Real bank finality, production permissions, a new public signup, native iPhone/Android and concurrent independent Postgres sessions are separate checks, not proven by a one-session fixture.

Deferred nonblocking polish: owner/time quote index, bounded retention cleanup of unused expired quotes; per-account direct invitation-claim attempt limit and scaling of the global invitation graph lock. Review these before broad program traffic. Do not imply the disabled preparation already collected any referral data.
