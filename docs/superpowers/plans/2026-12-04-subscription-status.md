# Subscription presentation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Make subscription labels, cancellation promises and actual current paid access agree.
**Architecture:** A pure presentation classifier uses verified current tier and exact purchase end from PlanContext, not a local date guess. Real cards consume its result, while server financial APIs remain untouched.
**Tech Stack:** React, TypeScript, node:test, existing offline/CI/deploy.
**Spec:** docs/superpowers/specs/2026-12-04-subscription-status-design.md

## Global Constraints
- No financial or registration mutations; no backend changes.
- Preserve renewal cancellation even without current access; no invented refund status.
- Treat pending, failed, replaced, cancelled and unknown independently of active entitlement.

## Review Focus
- A cancelled future paid period still grants access.
- A failed renewal does not erase the previous still-current grant.
- An old/refunded record must not announce an active paid period.
- A pending subscription cancellation must not inherit another plan's term.
- Unverified or manual/unlimited grants must not imply a matching paid subscription.

### Task 1: Consistent presentation and regression matrix
Files: src/lib/subscriptionPresentation.ts (new), PlanContext.tsx, BillingPaymentEntry.tsx, BillingPaymentPanel.tsx, SubscriptionApprovalCards.tsx, SubscriptionCancelAction.tsx; scripts/subscription-presentation.test.ts and scripts/subscription-management.test.ts (new).
- [ ] Write failing tests against the real management card for the screenshot's expired/refunded state and pending/failed/replaced/current states.
- [ ] Add a pure classifier `subscriptionPresentation(subscription,currentTier,purchasedAccessUntil)` with current/historical/pending/failed/unknown results and wire it to cards. Expose only the verified purchased term from PlanContext; do not broaden access.
- [ ] Make cancellation promises depend on actual current access; pending aggregate cancellation gets no old paid date.
- [ ] Run targeted tests, full offline suite (relative paths on Windows), typecheck, lint, build and smoke. Add a fictional browser matrix for visual checks; never touch a real checkout.
- [ ] Commit, independent whole-branch review, address important findings with RED→GREEN, push PR, wait checks, merge and await Deploy StaySee. Verify the public bundle and server health; record limitations.
