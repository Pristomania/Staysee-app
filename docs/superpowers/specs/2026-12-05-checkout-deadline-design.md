# One checkout deadline, verified closure

Настя asks to align invoice/card/internal lifetime around58minutes and finish the pending authorised PR396 release. A missing Result callback is not absence of payment. Existing provider OpStateExt lookup must establish absence before closure.

Use58minutes for NEW live initial invoices in both the immutable DB snapshot and provider ExpirationDate. Do not rewrite existing signed invoices. Refresh open checkout UI at its saved expiry, then perform bounded owned reconciliation; never call the all-purpose billing worker from a browser request. Unknown/processing/paid-without-valid-Result stays checking with support and cannot offer another payment. Only definitive provider absence AFTER the stored expiry or explicit final failure closes an order. Preserve existing late-callback handling (including paid_unfulfilled/manual resolution), amount validation and refund/referral fences.

Rejected: fake closing a60minute provider invoice at58, treating no callback as no money, browser-based final financial decisions, or triggering renewal dispatch to check one order.

On-demand checks use a service-only own-account claim/token lease/cooldown and at most one read-only provider lookup per request; tokens never reach the client. Worker fallback checks expired initial orders without the extra15minute delay. Frontend timer is visible-only, bounded6refreshes/order at15s spacing; terminal state stays server-authoritative. Existing reminder20minute age and consent requirements remain, using saved invoice expiry.

Scope excludes real purchases/refunds, changes of paid entitlements, registration, bank payout configuration, Android routing. PR396 stays a separate coordinated release after this repair; preserve migration180for it. New deadline migration182 follows181 without editing applied migrations.
