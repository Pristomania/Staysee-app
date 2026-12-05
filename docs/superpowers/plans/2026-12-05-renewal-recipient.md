# Renewal Recipient Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Repair ordinary renewal discovery under auth RLS; compact recovery buttons without changing money behaviour.
**Architecture:** Worker-only subscription-scoped email helper; existing dispatch locks/prepare/authorize preserved. Two equal CSS grid columns for recovery actions.
**Tech Stack:** PostgreSQL, TypeScript, React/Tailwind, PGlite and isolated Edge fixture.
**Spec:** docs/superpowers/specs/2026-12-05-renewal-recipient-design.md

## Global Constraints
No new charges, auth RLS widening, credentials in outputs, APK changes or unrelated edits. Coordinate latest main and shared server build lock before release. Registration stays closed.

## Review Focus
- Cancel, future date, deletion, manual/unlimited access and suspended accounts must not disclose email.
- Expired paid entitlement at free tier must remain renewable when source/deadline match.
- Unresolved attempt/upgrade must still block another dispatch.
- Public/service roles cannot invoke the helper; passwords remain forbidden to worker.
- Full Russian labels must fit at 360 CSS px with enlarged font; checking state never offers pay.

### Task 1: Narrow renewal recipient
Files: create migration 181 (180 belongs to PR396); modify robokassaBillingWorker.ts and recurring test fixture; add scripts/billing-renewal-recipient.test.ts.
Interface: public.billing_renewal_dispatch_email(uuid) RETURNS text; EXECUTE only staysee_billing_worker.
- [x] Write and run failing real-RLS worker-discovery test.
- [x] Add helper and replace direct auth JOIN/lookup in worker; preserve all other fences.
- [x] Verify due, future, cancelled, inactive, public ACL, expired-free, unknown IDs and unresolved dispatch tests.
- [x] Run full offline suite/typecheck/lint; commit scoped files.

### Task 2: Compact recovery actions
Files: PendingBillingOrders.tsx; scripts/check-checkout-recovery-browser.mjs.
- [x] Add failing geometry checks for equal-height buttons on one row at 360/390/1280 with enlarged font.
- [x] Use two equal columns, compact padding and >=44 px touch height; single check button remains single when no resume.
- [x] Run isolated fixture checks for all themes and previous recovery behaviour; commit scoped files.

### Task 3: Review and release readiness
- [x] Independent whole-branch review and fix important findings with regression tests.
- [ ] Check current main/deploy coordination; PR/checks before any merge.
- [x] Release server migration/runtime only with shared lock, backups and no due debit; verify real worker using READ ONLY (never call dispatch).
- [ ] Record precise local/CI/live evidence and unresolved acceptance items.
