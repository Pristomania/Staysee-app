# Payment monitor

## Scope and limits

Checks every five minutes (up to 15 seconds jitter). Reads current functions health, last billing-worker exit status and timer, and count of `paid_unfulfilled` orders. When live creation is enabled, selects at most one recent pending initial checkout with >90 seconds to expiry and opens its existing provider form. PostgreSQL enforces a READ ONLY transaction. No new orders, settlement, Recurring, refunds, callbacks, changes to access or registration.

The form check is **skipped** without an eligible order. It is not proof of working live signatures while no such order exists. A page HTTP200 alone is not success: a recognized form location is required, and embedded error29 is rejection. Unknown templates do not clear a prior incident. A total host outage cannot be detected by this same-host monitor; independent uptime monitoring remains separate.

## Channels and incident policy

- Email: staysee_ai@mail.ru, existing Postbox account; TLS required on port587.
- Telegram: existing owner bot/chat from server-only settings. No new bot, keys or recipients.
- Error29/other explicit provider rejection and unfulfilled paid orders alert immediately. Operational/network/unrecognized-response failures need two consecutive observations.
- Each channel has separate durable attempts and acceptance state. Failed channels retry on later five-minute cycles even if the other channel succeeded. Successful unresolved alerts repeat at most hourly. One recovery is sent after verified health; skipping a form does not recover an incident.
- At-least-once delivery: a process crash after remote acceptance but before local fsync can cause a duplicate. No alert retry can trigger a payment.
- Only fixed messages, Moscow time, allowlisted incident codes and optional order UUID. No payer email, receipt, raw HTML, signed fields, provider query strings, tokens or passwords in state/logs/messages.

## Build and installation

`node scripts/build-payment-monitor.mjs` produces public code artifacts under `.superpowers/payment-monitor-build`: mechanically compiled actual checkout builder for Node18, plus a manifest pinning all input source files (canonical Linux LF) and bundle bytes. The runner compares every source hash with the mounted functions container before signing. A later checkout/dependency change requires rebuilding/reinstalling this monitor bundle; mismatch becomes a monitor incident, never an attempt to silently use stale signing code.

Install root-owned files in `/opt/staysee-payment-monitor` (directory0700; executable code0600/0700 as appropriate), with separate `/opt/staysee-payment-monitor/state`0700. Install service/timer from `deploy/ru-server`. Service writes only its state directory and accesses existing Docker/Node/Python; application env is read into memory, never copied to disk.

Modes:

- `python3 /opt/staysee-payment-monitor/payment-monitor-run.py --check`: configuration booleans only; no provider or notification request.
- `--test-alert`: one clearly labelled test to BOTH channels, no order/form/DB changes; returns sanitized per-channel acceptance.
- `--run`: bounded read-only observation, durable incident policy and deliveries. Exclusive non-blocking lock prevents overlapping runs.

Before enabling, back up any existing target files and verify server deployment coordination. `systemd-analyze verify` both units. Run `--check`, `--test-alert`, then a regular service cycle. Enable only `staysee-payment-monitor.timer`; do not change billing-worker activation or effective app settings. Inspect sanitized `state/last-check.json`, container health and timer status. Roll back by disabling only the new timer and restoring its files; no database rollback exists or is needed.

## Verification

`node --test scripts/payment-monitor.test.mjs` invokes offline Python behavior tests and build-manifest checks. Existing checkout tests independently pin decoded-field signature behavior. Test notifications prove transport acceptance, not that the owner read the message. Opening a form is not a completed payment, accrual or receipt test.
