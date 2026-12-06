# Initial checkout: one hour plus reconciliation grace

Approved by owner on 6 December 2026: implement the proposed payment scheme. No real payment tests or registration changes.

## Intent and approach

An abandoned checkout must not trap a buyer, and missing callbacks must not invite duplicate payment. New initial invoices last 60 minutes. The saved expiry disables resume; two minutes later a fresh provider lookup may close an unpaid invoice. Existing signed deadlines remain unchanged; their checks also receive the two-minute grace.

Alternatives: closing solely by elapsed time can double-charge; retaining the old three-hour referral bypass has the same defect. Use authoritative provider reconciliation instead. Processing, money observed, unknown or unavailable answers remain checking, with existing support/owner monitoring. Only a signed Result fulfils an order.

## Contract

- At 58 minutes a new invoice is resumable if otherwise eligible; at 60 minutes it is not. At expiry+2 minutes an owner read or background worker can reconcile it.
- After grace fresh absence (-3), cancellation (10), or return (60) can close an initial invoice. Earlier observations cannot close it later merely by time. Preserve money-observed monotonicity and checked-at CAS against stale writers.
- Serialize new initial admission per user. An unresolved same-purpose invoice blocks a new key even after expiry; basic/premium share one purpose, messages and minutes each have their own. Replay of a frozen key never inserts an invoice. No changes to renewals, refunds, prices, terms, entitlements, or frozen snapshots.
- Remove time-only first-referral lapse: only authoritative closure releases that claim. Protect older unresolved welcome-discount invoices even if a historical bypass moved first_order_id.
- New-create requests may perform one existing owner-only leased read before admission; no charges, callback forgery, or new worker cycles. Refusals before insertion must not leave a phantom checkout in browser storage.
- Visible checkout expiry polling reads once at expiry, then at grace and bounded one-minute retries. Hidden/disposed tabs leave no timer tail. No exact two-minute promise for a closed browser; background checks retain their current schedule.

## Scope

Database migration, owner reconciliation runtime, client refusal/polling behavior and synthetic regressions. Use current gateway and full functions release safeguards. Do not repair registration consent enforcement in this branch. No notifications sent as tests.
