# Financial activation is a separate owner-approved operation

Current build: PAYMENT_AVAILABLE=false; mode disabled/create/result/worker0, DBfalse,false, signupclosed. Do not start the timer to test mail. No retry loop exists in the runner.

Before enabling money: agree the effective offer, publish identical source/hash/pinned pages/app and register the approved effective terms; set working Result URL and ensure the signed live callback path reaches the handler; review receipt/refund terms. Then one owner-executed real purchase, grant, receipt, cancellation and refund acceptance.

Only after accepted real-payment testing may an operator install the prepared service/timer under /etc/systemd/system and the runner under root:root0700 /opt/staysee-billing. Make the runner root-owned0600; Python reads it. Create root-owned0600 worker-approved containing exactly APPROVED_AFTER_REAL_PAYMENT_TEST=1 only at that separate activation. Enable the timer explicitly, not during code rollout. The prepared files alone never enable a timer or flags.

Worker requires its existing64hex bearer and ROBOKASSA_MODE=live/ROBOKASSA_BILLING_WORKER_ENABLED=1. The dispatcher must allow this slug to reach its own bearer check (currently it requires JWT and is deliberately not open). Do not remove general JWT verification. Do not expose a worker that omits its own authentication check. Open only the exact slug during approved activation. The Result handler uses its separate signature check.

--check reads readiness only and does not invoke HTTP/SQL/SMTP. --run refuses missing approval or disabled operational flags. No redirects, no public keys in argv/files/logs. The fixed HTTPS endpoint is checked by standard TLS. A failed/uncertain run is not automatically repeated by systemd; the application reconciles committed attempts on a later regular cycle with its SQL locks/idempotency rules.

The timer is every15minutes with up to15seconds jitter. It is not a promise of second-exact charge time. queue_billing_notices provides advance reminders within2days; higher prices require successful delivery and10days. Cancellation must stop current and pending renewal chains. Essential notices do not depend on advertising permission.
