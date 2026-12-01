# SmartCaptcha Implementation Plan

> Execute inline with superpowers:executing-plans, then request whole-branch review.

**Goal:** Protect registration and password recovery with the approved Yandex checkbox.
**Architecture:** A small Node HTTP proxy inside the existing private Docker network sits between Kong and Auth. Every existing Auth service URL in Kong points to this proxy; only account/email creation endpoints require a token, while existing sign-in/session routes pass through. React supplies the token through Supabase's captchaToken option.
**Tech stack:** Node standard library, React, existing Supabase JS. No new npm dependencies.
**Spec:** ../specs/2026-12-01-smartcaptcha-design.md (approved by user).

## Constraints and review focus
- Never read/log secret values or request bodies; inject only SMARTCAPTCHA_SERVER_KEY into the proxy.
- Fail closed on missing/invalid token, provider timeout and unexpected host, including alternate email endpoints.
- Preserve sign-in, session refresh, confirmation links and client cancellation.
- Destroy widget on unmount, clear expired/consumed tokens, offer retry after load errors.
- Keep Postbox quotas and unrelated Claude changes untouched.

## Tasks
- [ ] Write failing HTTP integration tests in scripts/smartcaptcha-gateway.test.mjs: missing/invalid/replayed tokens, invalid JSON, wrong host, outage, encoded paths, forwarding and sign-in passthrough.
- [ ] Implement createGateway({ upstream, secret, validate }) in deploy/smartcaptcha/gateway.mjs; use bounded request sizes, timeouts, JSON error responses and fixed upstream. Run node --test scripts/smartcaptcha-gateway.test.mjs.
- [ ] Add deploy/smartcaptcha deployment/rollback instructions and installation script. Route all existing Kong auth URLs through the private proxy. Do not publish a proxy port.
- [ ] Add src/components/auth/SmartCaptcha.tsx and connect RegisterScreen, LoginScreen recovery and AuthContext. Add token error copy. Verify typecheck, lint, build and offline suite.
- [ ] Review complete diff with fresh reviewer, address findings, publish frontend through normal release, install gateway with backups, verify production negative requests and ordinary health. Ask Nastya to pass the real checkbox for successful end-to-end validation.

## Ledger
- Initial inspection: main has no captcha code. Server script writes SMARTCAPTCHA_SERVER_KEY into the existing selfhost .env; no secret read. Existing Auth v2.197.0 has no Yandex provider integration.
- Choice: dedicated private proxy instead of editing GoTrue or relying on browser-only checks. All Kong Auth targets replaced together to avoid alternate-route bypass.
