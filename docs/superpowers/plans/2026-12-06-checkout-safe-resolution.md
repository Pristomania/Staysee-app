# Safe checkout resolution implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Resolve expired initial invoices without duplicate collection or indefinite time-only admission bugs.
**Architecture:** Preserve signed invoices, add provider grace and serialized admission, reuse existing leased owner/provider lookup and Result fulfilment.
**Tech Stack:** PostgreSQL/PGlite, TypeScript, React, existing edge runtime.
**Spec:** docs/superpowers/specs/2026-12-06-checkout-safe-resolution-design.md

## Global Constraints

60 minutes for new invoices; grace two minutes after saved expiry. No rewriting old snapshots, payment tests, new actual charges, registration or pricing changes. Signed Result remains fulfilment authority.

## Review Focus

Stale absence after money observed; late callbacks after confirmed closure; historical moved referral claims; idempotent retry after network loss; hidden tabs and multiple pending purposes.

### Task 1: Database safety

Files: new migration `20261206080000_188_checkout_safe_resolution.sql`; new `scripts/checkout-safe-resolution.test.mjs` using deadline/referral fixtures.
Consumes existing create_billing_live_order, mark_billing_dispatch and checked-at reconciliation. Produces unchanged RPC signatures and typed `checkout_pending` refusal before insertion.

- [ ] Write and run failing PGlite tests for 60-minute deadline, unchanged older invoices, expiry+2 grace, every provider state, unresolved admission including historical welcome claim, and successful retry only after authoritative closure.
- [ ] Implement prospective deadline, initial-only provider state handling with monotonic/CAS protection, owner lease grace and same-purpose admission. Disable age-only referral lapse.
- [ ] Run new suite plus existing SQL/referral/renewal tests; commit scoped files.

### Task 2: Runtime and client

Files: robokassaBillingHttpRuntime.ts, robokassaBillingHttp.ts, robokassaBillingRuntime.ts, billingClient.ts, BillingPaymentPanel.tsx, checkoutExpiry.ts and corresponding tests.
Consumes task 1 RPCs. Produces no-charge reconciliation before creation, typed precreation refusal, expiry read plus grace/retries.

- [ ] Write and run failing timer and HTTP/client tests: still schedules at +120s, bounded retry/remount, no hidden tail, checkout_pending does not retain phantom attempt.
- [ ] Implement grace-aware worker selection, reusable owner read before admission, typed refusal and clear existing-payment guidance; keep ordinary/resume signing guards.
- [ ] Run focused TS tests, typecheck, lint, build and full offline suite; commit.

### Task 3: Review and release

- [ ] One fresh whole-branch review; fix important findings with RED/GREEN tests. Preserve unrelated work and fresh main.
- [ ] Check CI; coordinated schema then complete backend then frontend release using existing locks/CAS/backups and current private env. Do not invoke real worker/payment tests.
- [ ] Read-only smoke: deployed files/migration/flags, original deadlines, routes; record actual result and remaining blockers in local private report.
