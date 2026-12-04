# Referral Bonuses Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Implement natively; no parallel implementers on shared billing state.

**Goal:** Add first-purchase referral discounts and an auditable bonus balance usable on packages and one selected subscription renewal.

**Architecture:** PostgreSQL owns eligibility, integer-money quotes, immutable operations and locked reservations; HTTP authenticates owners and signs only saved order snapshots. Extend the existing checkout, callback, refund and worker paths rather than creating a second payment engine. Add a versioned client protocol so old tabs remain safe during staged rollout.

**Tech Stack:** React/TypeScript, PostgreSQL/Supabase selfhost, existing Robokassa API, PGlite SQL tests, Node offline tests.

**Spec:** `docs/superpowers/specs/2026-12-04-referral-bonuses-design.md`

## Execution record

Executed natively on an isolated local clone. All important findings of one independent whole-branch review received a regression/fix pass. Current source includes exact gross/revision/due-date renewal consent, stale-consent holds, paid-unfulfilled/terminal refund handling, safe precreation errors, owner operation history and separate admission/servicing gates.

Upstream main advanced during work to b86b02ad (published referral documents and offer165). It was merged without conflicts. Final migration paths are `20261204210000_166_referral_bonuses.sql`, `20261204211000_167_referral_checkout.sql`, `20261204212000_168_referral_renewal.sql`, `20261204213000_169_referral_admin.sql`, not the original draft numbers in the task descriptions below. `set_my_renewal_bonus` additionally requires expected gross price, due timestamp and price revision; `get_my_referral_renewal` is the separately parsed kopeck response. This preserves the legacy whole-ruble subscription protocol. Public prices, documents and production settings were not changed by this implementation.

Final integration is a PR only; no merge, production migration, program activation, real payment or signup opening. See `docs/operations/referral-bonuses.md` for deployment order and deferred scale/retention tasks.

## Global Constraints

- Invitee gets5% off only their first successful purchase; inviter gets5% of its actual paid service amount, available after72hours. No later purchase/renewal reward.
- 1point=1RUB; internal amounts integer kopecks, floor percentage rounding. Bonus cap30% of effective price, including beta prices; no welcome/bonus stacking.
- Existing terms remain: paid plan benefits last their period; separate message/voice packs survive plan changes. No change to public prices, registration, legal documents or real money without separate approval.
- Preserve existing owner authentication, no POST replay, callback exact-sum checks, renewal unknown-state fences, closed signup and current deployment guards.
- Shared branch/index contains unrelated work. Start isolated from freshly fetched main; preserve all changes and never publish private scripts/reports/secrets. Current inspected main f83068ca; inspect AGENTS and migration numbering again before editing.
- Version1 assumes no expiry, no cash-out/transfer, no self-purchase cashback. Refund corrections can make free balance negative, never trigger card debt collection. Already promised reserved discount remains protected.
- Referral activation starts OFF independently of existing live payments. Prepare code/tests/PR first; no public program activation before rules/legal alignment. Test99%promo is separate, not included.

## Review Focus

- Two browser tabs or different products must not consume welcome entitlement twice; timeout must not free a potentially paid reservation.
- Initial5%discount must not accidentally persist on renewal or cause normal undiscounted renewal to be treated as an unannounced price increase.
- Refund after reward reservation/spending must not increase an already accepted card debit or duplicate a credit.
- Subscription replacement, cancellation, account suspension/deletion and unknown provider state must preserve/refuse the correct reservations.
- Public invitation URLs and owner history must not disclose invitee email/name, purchased tier or private usage; forged identities/amounts must fail closed.

## Task1 — Integer pricing and versioned contracts

**Files:** create `supabase/functions/_shared/referralPricing.ts`, `referralPricing.cases.test.ts`, `src/lib/referralTypes.ts`, `scripts/referral-pricing.test.ts`; register in `scripts/run-offline-tests.mjs` following existing test discovery.

**Interfaces:** `quoteReferralPurchase({grossKopecks,availableBonusKopecks,welcomeEligible,useBonuses}): {grossKopecks,welcomeDiscountKopecks,bonusDiscountKopecks,payableKopecks}`. Only safe integers0..1000000000; positive gross; reject negative available input (caller supplies max(0,free)). `referralRewardKopecks(paidKopecks):number`. No dates or DB in these functions.

- [ ] Write RED tests:249000 welcome→236550 payable; reward236550→11827; gross99000/free60000/use=true→29700bonus and69300payable; welcome+use=true rejected; zero/NaN/float/overflow rejected; no discounts→same price.
- [ ] Run `node --import tsx --test scripts/referral-pricing.test.ts`, confirm expected missing-module failure.
- [ ] Implement pure contracts and tests, amounts never parsed from displayed strings.
- [ ] Run targeted tests; commit only this isolated deliverable.

## Task2 — Ledger, invitations and locked reservations

**Files:** create `supabase/migrations/20261204190000_164_referral_bonuses.sql`, `scripts/referral-ledger.dbtest.mjs`, `scripts/lib/referral-test-db.mjs`; extend `scripts/run-db-tests.mjs`. If fresh main already uses164, choose next unused suffix before commit and adjust exact test path.

**Interfaces:** tables `referral_settings` (enabled=false), `referral_codes`, `referral_links`, `referral_wallets` (free/pending/reserved integer kopecks), `referral_ledger`, `referral_reservations`, `billing_order_discounts`. Owner RPCs `get_my_referral_wallet()`, `claim_referral_invitation(p_code text)`, `set_my_renewal_bonus(p_subscription_id uuid,p_enabled boolean,p_expected_bonus_kopecks bigint)`. Internal RPCs `mature_referral_rewards(p_limit integer)` and `apply_referral_refund(p_order_id uuid,p_cumulative_refunded_kopecks bigint,p_operator_reference text)`. Last two restricted service/worker/admin paths, never direct authenticated grants. Canonical order snapshot records actual quote and terms/price revision.

- [ ] RED SQL tests for self/unknown/after-prior-paid invitation; legacy paid/refunded accounts ineligible; exactly one inviter; cross-owner reads/writes rejected; disabled program cannot create invitations/reservations but existing liability handling remains operable.
- [ ] RED SQL tests for concurrent first-order reservations, pending external state blocking release, ledger unique source,72hour boundary, safe repeated maturation and negative free balance after refund. Mature operation atomically debits pending and credits free exactly once.
- [ ] Implement RLS/revokes, pinned search_path and auth.uid owner RPCs. Use existing `billing-renew:<owner>` advisory locks; multi-owner reward/refund uses deterministic owner lock ordering and consistent row order. No user-controlled service-only userID overrides.
- [ ] Run real PGlite SQL tests and optional existing Docker concurrency harness for first-order and reserve/refund races; commit migration+tests. Ordinary users cannot mint balances. Preserve financial journal on content deletion under existing conventions without exposing old user identity.

## Task3 — First purchase, receipt, callback and refunds

**Files:** same migration; modify `_shared/robokassaBillingHttp.ts`, `robokassaBillingHttpRuntime.ts`, `robokassaLiveCheckout.ts`, existing case tests; modify `src/lib/billingClient.ts`, `billingAttempt.ts`, tests in `scripts/billing-client.test.ts`, `billing-attempt.test.ts`; create `scripts/referral-checkout.dbtest.mjs`.

**Interfaces:** new create request version2 adds `useBonuses:boolean` and `quoteId:string`; server-issued `quoteId` UUID binds owner/product/effective price/discount/reserve intent. New authenticated quote route `robokassa-referral`: POST `{action:'quote',productId,addVoice,useBonuses}` returns quote snapshot+expiry; quote is not a debit. Extend created result with validated `pricing` snapshot for version2; legacy result shape remains exact for version1. Client never supplies payable amount. Header `x-staysee-billing-version:2`, separate from existing return version.

- [ ] RED tests: quote owner mismatch/stale quote/changed price; duplicate create idempotency; invalid cheaper form; quote amount/receipt mismatch; old client no new form fields or undisclosed changed amount. Version1 never applies welcome or bonuses and blocks/refers eligible first referral purchase to updated UI rather than consuming benefit silently.
- [ ] Extend create SQL via separate versioned wrapper `create_referral_billing_checkout`, reusing existing consent/availability/admission checks. Freeze discounts+receipt before provider handoff; avoid removing existing snapshot security validations.
- [ ] Extend confirmation to spend only saved reservation and queue exactly one pending inviter reward from first qualifying applied purchase, not from success redirect. Replayed/mismatched callbacks do nothing. Return full undiscounted renewal price in initial subscription consent; initial discount is visibly one-time.
- [ ] Hook successful existing FULL manual refund accounting into atomic bonus restoration/reward correction. Add separately audited cumulative partial bonus reconciliation through admin, do not claim existing full-entitlement button handles partial packages. No provider refund call.
- [ ] RED SQL+HTTP tests: full/partial return before/after72h and after spent/reserved reward; later correction preserves promised debit; refund idempotence; pack grant counts unchanged by discount; late callback cannot remint refunded grants or bonuses. Verify callback paid_unfulfilled yields no reward until access actually fulfilled.
- [ ] Run targeted checkout/client/refund suites and commit. New route requires verified JWT and exact origin/body allowlists; not yet public/active.

## Task4 — One-renewal bonus application and worker

**Files:** migration; modify `_shared/robokassaBillingWorker.ts`, its case tests, existing renewal SQL test harness, `scripts/payment-worker-run.test.py` only if runner contract actually changes; create `scripts/referral-renewal.dbtest.mjs`.

**Interfaces:** `set_my_renewal_bonus` atomically reserves exact displayed discount for next due date and price revision. `prepare_billing_renewal` consumes that reservation into a unique order; `authorize_billing_dispatch` rechecks it. Worker invokes bounded `mature_referral_rewards(100)` on existing authorized cycle. Subscription response version2 provides money in kopecks, original next price, reserved discount and final debit; legacy version1 response unchanged.

- [ ] RED tests: normal full-price renewal after first5%purchase;30%cap; exactly one selected cycle; cancellation/replacement/refund releases only matching reservation; no automatic reuse next month; unknown result holds reservation; definitive failure releases once; old price/owner/due date rejected.
- [ ] RED tests: concurrent package vs reserve; inviter reward reversal while reserved retains promised final debit and negative free balance; insufficient fresh balance cannot create another reserve; no old token or stale checkbox can reserve under another user.
- [ ] Implement underlying/public-price comparison separately from last discounted debit, preserving existing required notices and higher-price consent fences. Update reminder to exact approved next debit and discount, not misleading base price.
- [ ] Run SQL/worker suites; prove one scheduled cycle cannot emit duplicate money requests; commit. No live worker activation/change in this task.

## Task5 — Customer interface and invitation capture

**Files:** create `src/lib/referralClient.ts`, `referralViewModel.ts`, `src/components/payments/ReferralBonusChoice.tsx`, `src/components/payments/ReferralWallet.tsx`; modify `BillingPaymentPanel.tsx`, `BillingPackCard.tsx`, `SubscriptionApprovalCards.tsx`, `BillingPaymentEntry.tsx`, `src/App.tsx`, `src/admin` only in Task6; create browser fixture and `scripts/referral-client.test.ts`, `referral-view-model.test.ts`.

**Interfaces:** `createReferralApi` uses same identity/abort checks as billing; methods `wallet(signal)`, `claim(code,signal)`, `quote(cart,useBonuses,signal)`, `reserveRenewal(id,enabled,expectedBonusKopecks,signal)`. No retries of writes. New feature-off UI is byte/behavior compatible with ordinary payment paths.

- [ ] RED tests for exact quote parsing, noninteger/cross-owner responses, checkbox defaultoff, user switch clearing state, no phantom wallet zero on error, complete quote readiness before enable payment, no button double submit.
- [ ] Implement wallet available/pending/reserved totals; opaque personal link `?ref=<code>` is captured before registration without losing normal post-registration conversation route. Require explicit acceptance before first purchase; no automatic inviter reassignment or storing tokens/PII in links. Rate-limit claim endpoint. Define short-lived own-origin ref capture as functional state, no external tracker.
- [ ] Show welcome5% on eligible checkout, renewal base price distinct from first discounted debit, bonus checkbox and exact final amount; subscription checkbox reserves only next debit. Refund-adjusted negative balance displayed as correction, no card-debt demand.
- [ ] Browser fixture tests desktop/mobile: copy link, welcome quote for plan/pack, bonus30%, reserve/unreserve, stale quote and error, cancellation leaves no mutation, no cross-user state. Fictional data only; commit.

## Task6 — Admin and audit controls

**Files:** create `src/admin/sections/ReferralsSection.tsx`; modify `src/admin/AdminApp.tsx`, existing admin API client and `_shared/adminGuard.ts`, `supabase/functions/admin-api/index.ts`; add case/SQL/browser tests adjacent to current admin financial tests.

**Interfaces:** admin actions `referral-list` bounded date/page filters, `referral-reconcile-refund` exact order/cumulative amount/operator reference, `referral-adjust` signed integer kopecks+reason+idempotency key and explicit confirmation. Existing verified admin+recent password check applies to writes. No anonymous or normal Auth-user access.

- [ ] RED tests: nonadmin/recent-auth missing denied, duplicate adjustment no duplicate, malformed and cross-order refund denied, CSV/report contains no conversation data, totals distinguish pending/available/reserved/corrections and count no failed payment as revenue.
- [ ] Implement bounded views plus audited correction confirmation; no destructive journal controls or raw arbitrary SQL. Preserve existing BillingSection, stats PR374 remains independent and unmerged.
- [ ] Run admin SQL/HTTP tests+fictional browser fixture and commit.

## Task7 — Whole-branch review and disabled handoff

- [ ] Run `npm run test:offline`, `npm run test:db` in isolated supported environment, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run smoke:bundle`, `npm audit --omit=dev`; if site-page builder changed also `npm run build:site` and inspect generated pages. Record baseline warnings/skips, not invent successes.
- [ ] Fresh independent read-only whole-branch review required by review skill. Fix important findings once with regression tests; preserve concurrent main changes by inspecting newest diff and rerun affected tests.
- [ ] Open scoped PR only after local verification; monitor real GitHub checks. No registration opening, real bank operations, bonus production activation or unrelated statistics merge. Report every unverified live/device case.
- [ ] Record rollout prerequisites: legal/offer/rules alignment separate from implementation; current main migration-number collision check; complete checked server build with all handlers+new route and defaultOFF flag; DB backup and rollback/read-only postcheck. Production rollout/activation is a later explicit step, not implied by this plan.

## Plan self-review

All design sections mapped: reward/rounding Task1; invitation/ledger/reservations Task2; receipt/first-use/returns Task3; one-renewal/price notices/worker Task4; capture and choice Task5; administrative audit Task6; rollout/privacy gates Task7. Review Focus input classes have explicit tests in Tasks2–6. No new dependencies or external analytics are required.
