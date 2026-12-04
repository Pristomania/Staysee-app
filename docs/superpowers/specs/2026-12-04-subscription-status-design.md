# Subscription presentation consistency

User request: check similar misleading payment/subscription states, fix and publish without changing money or entitlements.

Approach: distinguish the subscription journal from the authoritative current entitlement. Rewording only one label leaves the same false promise in cancellation dialogs and failed-renewal cards. Changing accounting to match a stale label would be wrong. Use the existing verified PlanContext purchase term and current tier to decide whether this exact subscription still grants access; never infer active access merely from a date's presence or device clock.

Current paid period, including cancelled renewal or failed renewal, keeps the paid-until text. Historical/refunded/expired/replaced records use past/neutral wording with no benefit promise. Pending/unconfirmed payments never claim paid access. Unknown or mismatched entitlement reads stay neutral. Auto-renewal controls reflect the actual server flag independently of access; cancelling remains possible even after expiry if it is still enabled. Pending subscriptions are described independently and do not inherit another subscription's paid date. Existing full-price, consent, bonus and financial logic is unchanged.

No registration opening, payments, refunds or account/tier writes. Frontend-only deployment through the normal checked workflow.
