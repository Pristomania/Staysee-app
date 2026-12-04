# Compact previous subscription

Direct user specification: replace the oversized ended subscription card with “Предыдущая подписка: <plan>” and a “Продлить” button, then the ordinary tariff cards. Subscription/refund terms belong below the actual current tariff, not in history settings.

Use a compact unboxed row only for historical/ended records whose own renewal is off. Leave current, pending, failed and live-renewal warnings/controls intact. The renewal button selects the same existing checkout product; it must never enable renewal or create/debit a payment automatically. Hide it for ineligible products and another pending auto-renewal. All owner, exact-access matching, server pricing and consent checks remain unchanged. Current legal footer renders once, beneath the verified current card, including the free current tier. Empty settings with no cancellation action disappear. Frontend only; preserve registration and all financial records/configuration.

Verification: RED→GREEN SSR for compact history, no historical technical dates/settings, preserved paid access/cancellation, ineligible/other-pending guard and one pinned current legal footer; full offline tests, types/lint/build/smoke; independent read-only review; authorized normal publication and public bundle verification. No real payment needed.
