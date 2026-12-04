# Payment alerts implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Detect repeated checkout failures and notify the owner through BOTH email and Telegram without charging or altering user orders.

**Architecture:** Bounded server monitor, fixed provider requests and read-only health/order discovery. Durable incident state tracks each delivery channel separately. Reuse existing configured owner transports; no new bot or payment credentials.

**Tech Stack:** Existing TypeScript checkout builder, Python standard-library policy/runner and existing Postbox/Telegram accounts, systemd, unittest invoked by offline node tests. No public endpoint or functions runtime change.

**Spec:** docs/superpowers/specs/2026-12-05-payment-alerts-design.md

## Global constraints

- Never create diagnostic live purchases, call Recurring, mutate payments/access, or open registration.
- Every 5 minutes; single-flight lock; bounded network/response sizes.
- No eligible pending order means skipped form check, NOT healthy signature verification.
- No secrets, payer data, receipt or raw HTML in logs, state or alerts.
- Deployment preserves complete functions tree, existing environment and other agents' work.

## Review focus

- HTTP 200 containing error 29 must be failure, not success.
- Missing/unrecognized provider template must not clear an incident.
- Failed email must retry even when Telegram succeeds.
- Expired/applied/renewal orders must never be selected for form probe.
- Crashes/restarts/concurrent invocations must not duplicate alerts or lose undelivered channels.

### Task 1: Safe observation and incident policy

**Files:** create `scripts/payment_monitor_test.py`, policy in `deploy/ru-server/payment-monitor-run.py`; document in `docs/operations/payment-monitor.md`.

**Interfaces:** classify bounded provider observation into `healthy | provider_rejected | unavailable | unknown`; decide incidents from observations and previous durable state, without network or database effects.

- [x] Write and run failing fixtures for error29 inside HTTP200, valid form redirect, arbitrary HTML, oversized body, timeout, skipped probe, two-sample uncertain failure, recovery, per-channel retry and restart.
- [x] Implement allowlisted classifier and incident policy; never emit raw input in output.
- [x] Run tests and inspect all failure outputs for secret leakage.

### Task 2: Read-only runner and delivery

**Files:** create `deploy/ru-server/payment-monitor-run.py`, `deploy/ru-server/staysee-payment-monitor.service`, `deploy/ru-server/staysee-payment-monitor.timer`, `scripts/payment-monitor.test.mjs`, `scripts/build-payment-monitor.mjs`. Python transports reuse the same configured accounts without a new endpoint.

**Interfaces:** runner produces sanitized observation, runs policy, persists per-channel outcomes under root-only state and reports exit status without secrets. Checkout signing must use actual deployed builder, not copied signature code.

- [x] Inventory effective server configuration, existing alert recipients and timer without printing values. Check deployment coordination and pin source manifests.
- [x] Write failing runner tests: only eligible initial order selection, no financial SQL/Recurring/new-order calls, redirects/limits, mode guards, locking, atomic state and independent delivery failures.
- [x] Implement bounded runner and both existing transports. Probe only an existing fresh pending initial order; never use an expired historical order or fabricate a new one.
- [x] Test with fictional fixtures and injected transports, including simulated29 delivery to both channels. Synthetic incident is explicitly labelled TEST and has no financial effects.
- [x] Run affected tests, full offline suite/typecheck/lint as appropriate, independent review and resolve findings.

### Task 3: Coordinated rollout and evidence

- [x] Back up affected config/runtime/state; apply complete-tree safe builder if functions changed. Install only new monitor service/timer; leave billing-worker behavior unchanged.
- [x] Send one clearly labelled test alert through BOTH channels; verify each transport accepted it. Do not equate transport acceptance with user reading.
- [x] Enable timer, verify one bounded normal cycle and durable suppression/retry state. Confirm other containers/registration/payment flags unchanged.
- [x] Publish PR and checks under existing release authority. Record exact deployment/test results and limits in `knowledge/codex-payment-alerts-2026-12-05.md`.

## Release status

Host monitor installed and active; no functions rebuild or application deployment. Source PR388 is open; dedicated Linux/Windows safety checks passed. Merging this PR is separate from the already active host installation.

## Self-review

Reviewed before implementation at user's explicit request. A standalone host monitor avoids rebuilding application functions; this adjustment and at-least-once delivery semantics are recorded in the execution ledger. The monitor detects external errors without treating uncompleted purchases as failures. No transaction mutation is needed. It deliberately does not promise signature checks without eligible orders or monitoring through total server outage.
