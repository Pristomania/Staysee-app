# Checkout recovery implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recover existing purchases from any authenticated device, avoid orphaned checking cards, and send one consented reminder.
**Architecture:** Read-only service RPCs behind existing authenticated subscription handler, independent validated recovery frontend, existing billing outbox/worker for email.
**Tech Stack:** PostgreSQL migrations/PGlite, TypeScript/Deno, React, existing test fixtures and safe full-tree builder.
**Spec:** docs/superpowers/specs/2026-12-05-checkout-recovery-design.md

## Global constraints

- Same order/invoice/immutable prices/receipt; no new charge, order, consent or bonus reservation during resume.
- Expired/processing/unknown results are not payable; only authoritative failed result closes a purchase.
- Immediate support text with20minute advice, not a20minute visibility delay.
- Reminders require existing current marketing consent, one account/day, rechecked before delivery.
- Preserve closed registration, workers/keys/other agents' source; no new real payment test.

## Review focus

Foreign owner/deleted/suspended account cannot discover or resume. Lost browser state cannot lose server purchase. Historical discounts/catalog changes retain immutable payable amount. Provider100/unknown and late callback cannot become a duplicate purchase. Consent revocation/payment/expiry after notification queueing suppress delivery. Cross-domain return/deep link never auto-pays or opens another owner's order.

### Task1: Backend recovery and reminder

**Files:** new migration173 checkout recovery, `robokassaBillingHttp.ts`, `robokassaBillingHttpRuntime.ts`, `robokassaBillingMail.ts`, `robokassaBillingRuntime.ts`; new recovery SQL/HTTP tests.
- [ ] RED tests: own-order list/resume snapshot, foreign owner/role denial, immutable receipt/discount, expired/processing/closed, late payment, consent+dedupe+send-time recheck.
- [ ] Implement read-only RPCs and strict HTTP operations through existing subscription endpoint; re-sign with existing builder only. Add consented reminder to existing outbox/worker.
- [ ] GREEN affected SQL/HTTP/mail/worker tests; record Task1 result.

### Task2: Compact UI, support and return

**Files:** new `billingRecovery.ts`, `PendingBillingOrders.tsx`, recovery tests; adapt billingClient/browser/panel/return router and attempt closed-state handling.
- [ ] RED tests: strict recovered form validator, no current-price replacement, pending/unknown/closed UI, immediate support link/order number, server discovery after empty storage, cross-owner/session abort, return/deep link without auto-submit.
- [ ] Implement owner-scoped server recovery and compact cards; retain successful purchase presentation and old new-checkout flow, remove duplicate pending management cards.
- [ ] GREEN full offline/typecheck/lint and browser fixture with fictional data; fresh independent review and one RED→GREEN fix pass.

### Task3: Release

- [ ] Create PR, wait checks; await explicit merge/deploy approval if still absent.
- [ ] Guarded backup/CAS, transactional migration, full safe functions build/recreate only functions; preserve runtime env and billing timer, then normal frontend deploy.
- [ ] Read-only live readiness + no-money auth/owner tests; verify actual expired pending order UI only if authorized. No real payment or customer reminder deliberately triggered for test.
- [ ] Record report/limits and actual deployed hashes in knowledge/codex-checkout-recovery-2026-12-05.md.
