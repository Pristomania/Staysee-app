# Referral acceptance by discount use implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Prepare one draft release where signup records attribution only, and successful welcome/bonus discount use records the applicable rules without a new consent prompt.

**Architecture:** Add corrective migration180, preserving applied176 and billing wrappers through179. Remove signup defaults as evidence; store a server-owned rules snapshot with a discounted order and append an idempotent acceptance journal only after verified successful fulfillment. Browser checkout submits the rules metadata already linked in its UI; old/frozen orders retain original snapshots. Publication configuration starts unset and is provisioned only in a separately authorized coordinated release.

**Tech Stack:** PostgreSQL/PGlite, Deno edge functions, React/TypeScript, node:test.

**Spec:** Current rules1.2 draft1.5 in docs/legal/ПРАВИЛА-РЕФЕРАЛЬНОЙ-ПРОГРАММЫ-StaySee-2026-12-04.md and direct user instructions5December: implement locally, no merge/deployment, no registration notification/checkbox; welcome5% or bonus use accepts rules.

## Global Constraints

- Keep PR396 draft. No main merge, server access, deployment, live migrations, new paid API calls or program activation.
- Preserve other agents' main changes, notably signup176, mail queue175 and test-promo179.
- Do not rewrite existing consent/attribution rows or frozen orders, receipts, prices, balances or refund economics.
- No fake acceptance at signup, link capture, view, quote, reward accrual, pending order or mere renewal reservation.
- Preserve existing full-price/conditional-renewal disclosure and actual refund notices7.6; remove only redundant acceptance/readiness UI copy.
- No production hash for the draft date. New published-rules configuration must be empty by default and synchronized with final documents before rollout.

## Review Focus

- Stale/missing rules metadata must not create a new discounted order; an existing immutable order remains recoverable after a rules change.
- Duplicate callbacks cannot duplicate acceptance; failed, paid-unfulfilled, full-price and99%test-promo purchases cannot fabricate referral acceptance.
- Signup without consent proof must still create an eligible technical link and clean metadata; failures must not break registration.
- Renewal must use the exact rules of the selected reserve, including prior1.1 selections, without relabelling them1.2.
- New tables/helpers and legacy manual-claim path must not allow cross-owner or arbitrary client-written proof.

### Task1 — SQL proof and signup correction

- [x] Add failing scripts/referral-acceptance-by-use.test.mjs using the real referral fixture plus176/179/180.
- [x] RED: signup metadata/defaults, no acceptance on quote/reserve, true welcome/bonus use, retries, stale/future rules, paid-unfulfilled, testpromo, role restrictions.
- [x] Migration180: nullable legacy fields without defaults, corrected signup trigger, configured published-rules gate, immutable order metadata, append-only acceptance journal, wrapped create/confirm/prepare/reserve functions, disabled legacy manual claim.
- [x] GREEN: new focused SQL suite plus existing referral/test-promo fixtures.

### Task2 — Request metadata and quiet UI

- [x] RED: strict optional metadata pair in BillingCart/HTTP, exact transmission, stale/malformed proof, compatibility of saved attempts and nonreferral/testpromo routes.
- [x] Add rules proof to newly selected carts in BillingPaymentPanel; persist and send only through authenticated checkout. Extend server validation/RPC call without changing money inputs.
- [x] Show full rules link below bonus balance; remove readiness announcement. Keep price information, payment errors, actual correction notices and ordinary registration consents.
- [x] Verify typecheck and focused client/HTTP tests. Browser fixture desktop/390px verified on5282 after moving the local server outside sandbox loopback restriction; no console errors or bank navigation.

### Task3 — Final verification and draft handoff

- [x] Finish complete offline suite (six loopback sandbox failures passed on a focused unsandboxed9/9 rerun; one existing skip). Production build passes; independent review clean; retention coverage corrected with Auth purge regression.
- [x] Update operational handoff from 'Claude implements' to implemented draft, including migration order/configuration and limits. Address document9.2 ambiguity without altering historical guarantees.
- [x] Save report and changes only in this draft branch/PR396. No release or merge.

DB integration CI47475556901:success on implementation1c3ea40; all migrations and integration tests passed.
