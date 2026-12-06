# Single-account Registration Plan

> **For agentic workers:** Use superpowers:executing-plans inline with one final fresh review. Owner supplied the precise scope and test email; do not reopen design questions or reset the account.

**Goal:** Only the configured test email may create a new account during the owner's test window.

**Architecture:** Server-side mode/allowlist in existing CAPTCHA gateway, private persistent configuration, no client identity trust.

**Tech Stack:** Node HTTP gateway/tests, existing Docker Compose/nginx.

**Spec:** docs/superpowers/specs/2026-12-06-registration-single-account-design.md

## Global Constraints

- No account deletion, signup, mail, payment/provider/model call, tariff mutation or Auth/functions restart.
- Preserve CAPTCHA, password attempt protection and path normalization guards.
- Keep test mailbox/server diagnostics out of public repo; defaults closed; public launch requires explicit mode open.
- Preserve Claude changes and active overall registration window/timer.

## Review Focus

1. OTP/magiclink default-create cannot bypass email gate; login-only false is correctly typed.
2. Trailing/encoded/ambiguous paths cannot bypass; only supported current external email flow enabled.
3. Missing/invalid mode/email denies creation without taking down ordinary login/recovery.
4. Allowed signup still needs CAPTCHA, no plaintext mailbox in errors/logs.
5. Narrow deploy persists mode/mailbox and preserves secret, networks, port bindings, auth/functions state; check all public origins.

## Task 1: Gate and bounded release

Files: deploy/smartcaptcha/gateway.mjs; scripts/smartcaptcha-gateway.test.mjs; new scripts/registration-gate.test.mjs; private output ops; local report.

- [ ] RED real local gateway tests: deny other email/signup/otp/magiclink/trailing paths before upstream; default/invalid closed; allowed normalized email with CAPTCHA works, missing CAPTCHA denied; existing password/verify/recovery/login-only flows work; malformed create_user false types denied. Assert fake upstream receives no rejected request.
- [ ] Implement closed/restricted/open options and operational env, preserving transport and protection. Existing unrestricted fixture explicitly opts into open mode.
- [ ] GREEN targeted suite, full discovered offline/typecheck/lint; one independent security review and tested fix pass only for blockers.
- [ ] Backup/CAS service definition and root-only env; deploy only gateway, verify exact effective env changes, preserve Auth/functions/timer and callback endpoints. Public negative probes cannot create accounts. CI and merge; recheck after Claude's latest release. No public release of private diagnostics.
