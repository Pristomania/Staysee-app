# Usage Audiences Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline; one final independent review. The owner approved the concrete proposal in conversation and asked to implement, not reopen design questions.

**Goal:** Main totals exclude guests and known technical accounts; separate filters retain diagnostics.

**Architecture:** Add audience to bounded v2 admin report; filter existing trusted aggregates before all grouping. No collector redesign.

**Tech Stack:** React/TypeScript, PostgreSQL, existing PGlite/Node tests and safe functions builder.

**Spec:** docs/superpowers/specs/2026-12-06-usage-audiences-design.md

## Global Constraints

- Keep unique-account estimates, tariffs and messages/voice settlement semantics; unknown resource tariff is not a guest.
- Preserve existing data, labels, secrets, usage-on state, payment/registration flags and other agents' changes.
- No assertion that accounts prove humanity; no new tracking or notices.
- v1 compatibility and v2 bounds/ACL/private-topic protections remain.

## Review Focus

1. Default exclusions apply to previous, total, HLL, tariff and timeline axes, not only visible rows.
2. Authenticated unknown tariff resource seconds survive default filtering.
3. Explicit audience wins over legacy technical boolean; invalid/structured values rejected at edge and SQL.
4. CSV and changing tariff/date preserve audience; technical/guest view remains discoverable.
5. Old clients and new clients during rolling deployment receive compatible answers; backend/schema precede frontend.

## Task 1: Audience contract and bounded report

Files: shared adminGuard.ts/productUsageReport.ts, new migration187, scripts/lib/product-usage-v2-test-db.mjs and audience SQL/guard tests.

- [ ] RED tests: mixed users/unknown/guests/technical current+previous fixtures; default excludes guest/test in every axis, unknown seconds retained, HLL separated; all/guest/technical exact totals; legacy compatibility and invalid values.
- [ ] Implement audience enum and validated default/legacy inference. Add CREATE OR REPLACE report migration retaining budget/ACL and applying filter before grouping.
- [ ] Run SQL and guard tests GREEN, existing usage suites; commit only task files.

## Task 2: Dashboard and verification/release

Files: UsageDashboard.tsx, audience UI helper/tests if needed, test fixture, knowledge report.

- [ ] RED real-component request test: default users, switching guest/technical/all, tariff/date/export preserve selection.
- [ ] Add compact audience selector, accurate labels/short limitation text. No frontend-only filtering of mixed HLLs.
- [ ] Run full offline/typecheck/lint/build and browser fixture. One independent review, one tested fix pass if needed.
- [ ] Recheck fresh main/schema and concurrent deployment; CI, apply schema then safe complete backend then client. Verify on-state and read-only aggregate partitions, document actual result. No new payments/messages or personal-session inspection.
