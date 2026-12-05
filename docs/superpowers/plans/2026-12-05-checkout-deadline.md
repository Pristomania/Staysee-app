# Checkout Deadline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline, task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align new invoice/card deadlines at58minutes and verify no payment before closing.
**Architecture:** Additive182trigger for new initial deadlines; service-only owned reconciliation lease; isolated provider-state adapter, bounded expiry UI refresher. No renewal dispatch from interactive API.
**Tech Stack:** PostgreSQL, TypeScript, React, PGlite, isolated browser fixtures.
**Spec:** docs/superpowers/specs/2026-12-05-checkout-deadline-design.md

## Global Constraints
No new charges/refunds, no rewriting existing signed deadlines, no price/auth/registration changes. Preserve PR401/402,181and queued180. Server release requires backup/CAS/full safe build and unchanged env. Unknown never becomes unpaid by clock alone.

## Review Focus
- A callback can be late; preserve financial handling even after verified closure.
- Expiry is saved server time, not an excuse for unauthorised or repeated provider lookup.
- Cancelled/deleted/foreign accounts and public roles cannot claim leases.
- Concurrent requests and abandoned leases cannot duplicate provider calls indefinitely.
- UI refresh must stop when hidden/unmounted/terminal and never auto-submit a payment.

### Task1: SQL deadline and owned reconciliation
Files: migration182, scripts/checkout-deadline-sql.test.mjs, scripts/lib/checkout-deadline-test-db.mjs.
- [x] RED real SQL: NEW initial expires-created=3480seconds, legacy expiry unchanged, no extra15minute closure grace.
- [x] Add trigger/private wrapper and claim/finish lease RPCs. Existing status mutation remains guarded/idempotent.
- [x] Verify public ACL, ownership, leases/cooldown, paid/in-flight protection, late callbacks, reminders and no new order creation.

### Task2: Server adapter and client expiry
Files: shared checkout reconciliation module+tests, billing HTTP runtime recovery adapter, billing worker fallback selection, frontend expiry poller+tests and PendingBillingOrders hook.
- [x] RED actual SQL-backed adapter: expired abandoned order disappears, unknown/processing remains, no renewal/create invoked.
- [x] Implement max one provider-state query, no charge endpoint; remove fallback15minute delay, preserve renewal-specific delay.
- [x] RED→GREEN visible bounded expiry refresh, no overlap/timer tails, background stop, skew safety and server closure contract.
- [x] Browser fixture expiry without reload; keep PR401single-button/support layout and theme colours.

### Task3: Review, tests, release
- [x] Full offline/typecheck/lint/build/browser and fresh independent review.
- [x] PR/greenCI; apply182and complete safe functions build, unchanged env, READ ONLY postcheck. Never call dispatch for verification.
- [x] Merge, wait DeployStaySee and record live smoke. Keep registration closed.

Evidence: PR404, mergefcb9af2d, Deploy47483877895success. Final offline4179(4178pass0fail1skip), SQL8/8, browser360/390/1280; runtime212files and207production sources matchingmain; three public assets matching installed files; registration closed. Full report knowledge/codex-checkout-deadline-release-2026-12-05.md. Unrelated previously merged128/backend completed with collectionOFF after source parity review.

### Queued next project
After this deliverable: finish the already-authorised PR396 coordinated documents/backend/config/frontend release under its own plan. Do not mistake this plan for completion of396.
