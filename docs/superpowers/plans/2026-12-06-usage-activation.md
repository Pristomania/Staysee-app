# Product Usage Activation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:executing-plans inline. The owner explicitly opted out of more design questions; execute with one final independent review, preserving the existing worktree and unrelated dirty files.

**Goal:** Activate the existing overall/per-tariff statistics and unique-user estimate, without new user notices.

**Architecture:** Keep PR415's collector/report contract. Add configuration tests, accurate policy content, minute cleanup and guarded operational activation. Operator-specific method/security documentation stays private; no algorithm rewrite, new consent gate or account changes.

**Tech Stack:** existing React/TS, Node tests, PostgreSQL/pg_cron or existing local maintenance, nginx/selfhost router, safe functions builder, GitHub Deploy StaySee.

**Spec:** docs/superpowers/specs/2026-12-06-usage-activation-design.md.

## Global Constraints

- No banners, new checkboxes or pop-up notifications. Retain unique-user estimation and existing statistics.
- No texts, personal timelines, secret values or live user rows in reports/logs; no forged legal approval.
- Preserve Claude changes, auth/payment/registration flags, pricing and Cloud.ru keys.
- Update policy only, preserving old immutable legal versions and acceptances; build all legal/site outputs.
- Activate only after cleanup, secret, route/IP and published document checks. All flags remain reversible.

## Review Focus

1. A guest must reach only the collector; other JWT routes remain protected. Pin with router/config negative tests.
2. Authenticated requests must still verify the supplied token; unique estimates must not silently disappear. Retain collector tests.
3. Missing cleanup/secret or changed env must refuse activation. Test a pure readiness gate with each missing prerequisite.
4. Cleanup runs without traffic, expires operational rows and does not delete business records. Use existing PGlite cleanup tests plus real cron history checks.
5. Policy must describe storage/approximation honestly and preserve pinned predecessors; old users do not receive fabricated consent. Test generated policy content/links and existing legal suite.

## Task 1: Release controls and public policy

Files: create scripts/product-usage-activation.cases.test.ts; add a small readiness module under scripts/lib/; modify the policy MD, generated privacy TS and site outputs; modify only the usage flag in deploy.yml.

- [ ] Write RED tests for the readiness gate (missing secret, cleanup, published policy, trusted proxy, matching release; no mutation), release flag and policy disclosures.
- [ ] Implement the minimal gate and policy 1.20 disclosure: own usage statistics, aggregate dimensions, approximate unique estimate, no conversation/audio contents, short-lived technical contexts, 365-day aggregates, existing access-log/backup terms preserved; describe statistical-purpose basis without a blanket anonymity guarantee or implied consent.
- [ ] Run build:legal and build:site, targeted collector/HLL/legal tests, typecheck/build/lint and full offline suite. Commit only task files.

## Task 2: Guarded infrastructure readiness

Files: closed operational scripts/artifacts under output/, no secret/method act committed publicly.

- [ ] Read current server router, nginx trust boundary, compose/env fingerprints, cleanup pg_cron capability and key presence; no user content.
- [ ] Create a closed backup and private method/retention/access assessment with no forged signature. Record the owner's instruction as implementation authority, not a legal certification.
- [ ] Generate the first usage key on-server if absent; persist only in root-protected operational env and preserve its version across later builds. Install an independent minute cleanup job and check at least one successful scheduled run and overdue-row counts. Add observable failure state without emails/popups to users.
- [ ] Make only product-usage public in the actual router; ensure nginx overwrites X-Real-IP. Use safe complete function build/recreate/CAS and preserve env except the named usage settings. Keep collection off until release checks pass.

## Task 3: Review, publish and enable

- [ ] One independent final code/config/privacy-boundary review; fix Important/Critical with RED→GREEN tests and regression suite.
- [ ] Publish policy canonical + pinned to the existing public site atomically with manifest/CAS; preserve all other pages. Push PR and wait CI; install matching backend before main/client release.
- [ ] Merge/deploy approved release, verify both domains/assets/policy, cleanup health and readiness gate. Enable the named switches and set real independent coverage timestamps only after matching sources are ready; do not backdate.
- [ ] Test safe public/invalid-token boundaries and aggregate report; no payments or model calls. Record evidence, residual legal uncertainty and actual activation time in knowledge. Do not label a local or partly activated build complete.
