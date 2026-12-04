# Existing checkout recovery

Existing `robokassa-subscription` POST gains two authenticated operations:

- `{operation:"list-checkouts",orderId?:uuid}` → own bounded immutable order metadata. Optional ID allows a known closed/applied order to be verified; foreign IDs return nothing.
- `{operation:"resume-checkout",orderId:uuid}` → same initial saved order/form, signed by the existing checkout builder. No create/cancel/reserve/grant RPC. Requires live-create readiness, active owner, unexpired resumable state and fixed allowed return origin.

Migration173 supplies service-only READ-ONLY recovery RPCs and private metadata helper. Initial never-checked orders and provider -3/5 may resume while unexpired. Checked-unknown/processing/100, expired and renewal orders cannot reopen. Only recorded authoritative dispatch failure is closed; client clocks never decide closure. Late signed payment uses existing terminal/idempotency fences unchanged.

The frontend validates saved metadata/form/receipt independent of today's catalog, checks current owner immediately before POST and saves only an owner-scoped order/invoice reference in sessionStorage. Deep link `?billing_order=uuid` opens tariffs after sign-in; neither link nor provider return auto-pays, accepts consent or proves settlement. The database/typed payment-status RPC remains authoritative.

Checking copy and mailto support are visible immediately, with advice to contact support after20minutes. No20minute rendering timer. Local pending journals are forgotten only after a same-owner server `closed` observation; late status responses cannot resurrect them. Pending auto-renew cancellation remains available in compact settings, not a second large pending card.

Reminder event `checkout_reminder`: after20minutes, only while >5minutes remain, still-payable initial order and matching confirmed-email marketing consent. At most one campaign per account/day; per-order outbox dedupe. Worker checks consent/order again before recipient lookup and immediately before SMTP; obsolete leased reminders are acknowledged without sending. Transport uncertainty retains existing at-least-once outbox semantics, so a rare accepted-before-crash duplicate is possible. No blanket reminders to non-consenting users.

Rollout: back up/CAS existing sources and complete runtime/config, pause billing timer briefly, apply migration transaction, install all5 changed/added shared runtime files using complete-tree safe builder; recreate functions only with unchanged effective env, then restore billing timer. Router/new public route not needed. Keep registration closed and all existing charge flags unchanged. Frontend release follows backend readiness. No real payment/customer reminder is intentionally generated during tests.
