# Payment failure alerts — approved scope, 05.12.2026

## Intent

Owner approved both error detection and periodic form checks, with notifications to staysee_ai@mail.ru AND existing owner Telegram. Prevent silent recurrence of Robokassa error 29. No payments, account changes, registration changes or provider key rotation.

## Approach

Application errors alone cannot observe failures on the external provider page. Use a bounded server-side monitor alongside existing billing services, reusing existing owner channels. It reads billing health and checks form preparation for a recent, unexpired, pending initial order when one exists. It never creates an order merely for monitoring, calls Recurring, pays, cancels, refunds or marks an order failed. Without an eligible order, report form check as skipped, not passed. A standalone availability request is not proof of working payment signatures.

Alternatives: application logging alone misses provider-page failures; periodic artificial live orders pollute financial records; test-only forms cannot establish working live credentials. None replaces the combined monitor.

## Operational decisions proposed by implementer

- Run every 5 minutes, with a single-flight lock and bounded requests.
- Alert confirmed provider error 29 immediately. Alert uncertain/network/parser failures only after two consecutive samples; never label them payment rejection.
- Check existing server payment failures without treating abandoned pending orders as incidents. Do not copy raw logs into alerts.
- Persist incident and channel delivery state separately: successful Telegram must not suppress retries of a failed email, or vice versa. Repeat unresolved incident no more than hourly; send one recovery after a verified healthy check.
- Text includes time, allowlisted incident code, optional validated order UUID, impact and next action. No payer email, conversation, receipt, URL query, signatures, tokens or raw provider body.
- Use fixed HTTPS provider hosts, bounded response size and redirect allowlist. Reject unexpected templates as unknown, never healthy.
- Owner email and Telegram transports already exist in ownerAlert.ts/providerAlert.ts; no new recipient or token.

## Limits

This detects failures, not settlement correctness. It must not claim continuous signature coverage while no eligible order exists. A monitor hosted on the application server cannot report its own complete outage; independent external heartbeat is a separate scope. No deployment until tests, independent review and coordinated rollout succeed.
