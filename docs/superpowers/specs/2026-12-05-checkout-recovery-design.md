# Checkout recovery and reminder — approved 05.12.2026

User approved implementing the preceding design plus immediate support guidance, not a delayed appearance: "Проверяем оплату. Если деньги списаны, не оплачивайте повторно. Если статус не обновится в течение 20 минут, напишите в поддержку — поможем разобраться." Link is mailto:staysee_ai@mail.ru with a validated order UUID in subject.

Authenticated users see compact unfinished purchases from the server, not only sessionStorage. Explicit Continue re-signs the SAME saved initial order/invoice, amount/receipt/discount/expiry and returns to the initiating allowed app origin; no new order, acceptance, bonus reservation or charge. Provider processing/unknown checked result and expired orders show checking + support immediately, not a fresh purchase. Only authoritative failed/absent-after-deadline state closes a pending purchase; no client time or hidden-card deletion releases money in flight. Existing expiry/grace/referral fallback unchanged.

Existing local new-checkout controller stays for its proven path; a separate recovery UI handles server discovery and cross-device continuation, with a minimal owner-scoped return reference and explicit owner check immediately before form POST. Historical saved prices are not replaced with the current catalog. Duplicate pending subscription notices are suppressed when server recovery UI owns the purchase.

One logical abandoned-checkout reminder after20minutes, only while an initial order remains payable, no known payment in process, account active and existing marketing consent valid for current confirmed email. Dedupe per order and cap to one per account/day. Recheck eligibility/consent immediately before SMTP; paid/expired/closed/unsubscribed accounts get no reminder. Link opens the app tariffs/order after sign-in, never auto-submits a payment. Use existing worker/outbox/mail; no new credentials or permission to read chats.

Alternatives rejected: browser-only continuation fails other devices; shortening three-hour referral fallback is unrelated and unsafe; automatic cancellation/new-order creation can duplicate money in flight; universal reminders ignore unsubscribe.

No registration opening, new real purchases/refunds, tier changes or provider key/config changes. Deployment/merge approval requested asynchronously after auto-review rejected unapproved main merge; implementation continues independently.
