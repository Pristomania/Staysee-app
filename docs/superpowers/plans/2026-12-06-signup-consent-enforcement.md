# Signup consent enforcement implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:executing-plans inline.

**Goal:** Reject public registration without the current three mandatory proofs, with reliable journal recording.
**Architecture:** Generated gateway policy + creation-boundary validation; supplied-proof journal fail-closed; private admin no-proof workflow unchanged.
**Tech Stack:** Node HTTP gateway, PostgreSQL/PGlite, TypeScript client error mapping.
**Spec:** docs/superpowers/specs/2026-12-06-signup-consent-enforcement-design.md

## Global Constraints

No workflows/package/test-runner changes; Claude Code owns CI. No real signup/payment/mail tests, no historical rewrite or public registration enablement. Existing login/marketing/referral semantics unchanged.

## Review Focus

Go JSON data aliases; OTP vs existing login; malformed/stale proofs; write failure rollback; future legal publication policy ordering.

### Task1: Boundary and journal

Files: deploy/smartcaptcha/gateway.mjs, generated signupConsentPolicy.json, compose.override.yml/install.sh; scripts/build-legal-content.mjs; new189migration and new signup-consent tests.
Interfaces: generated policy JSON contains terms/pd_processing/age_18 version+sha256. Public registration body uses data.consents. Existing record_signup_consents() trigger signature remains.

- [ ] RED: public missing/partial/false/alias/stale rejected, valid3 with/without marketing forwarded; ordinary password/OTPfalse/recover/verify retained. Journal incomplete or failing insert rolls back fictional auth row; admin omission has no evidence. Policy/client metadata matches.
- [ ] Implement minimal validation/generation/mount and fail-closed supplied journal migration189, no new privileged APIs.
- [ ] GREEN: focused tests, existing gateway/Auth/referral/consent tests; commit scoped files.

### Task2: Error, review and release

Files: src/lib/authErrors.ts/tests; operational report private.

- [ ] RED→GREEN friendly stale/incomplete proof error without new controls.
- [ ] Build legal+site, typecheck/lint/build and full offline; independent review and one tested important fix pass.
- [ ] Verify fresh main/CI and no target-file drift; backup/CAS, migration then gateway/policy, only gateway recreated. Keep auth/functions IDs and existing env/payment/single-mail restrictions.
- [ ] Merge only on green checks, wait deployment, read-only smoke. No live successful creation probe; record limit and actual installed hashes.
