# SDD ledger — plan: docs/superpowers/plans/2026-12-01-recurring-backend.md

Baseline: existing isolated worktree; new branch codex/robokassa-server-subscriptions-20261201 from d9221f3, origin/main e4d2ccf merged. Existing generated-file stat dirt has no logical diff, preserved. Main includes153, new136 timestamp follows it. Offline baseline green (full output output/recurring-backend-baseline.log).

Ruling: use manual ledger because Windows Bash SDD helper previously failed; record task boundaries here — cost: manual bookkeeping, no testing shortcut.

Ruling: user asked to proceed without more design questions; settled scope from supplied TЗ, implement inline and leave production disabled — cost: technical decisions require review, not additional user interruptions.

Pre-flight: Task1 snapshot/receipt fields consumed by Task2 signer and Task3 worker; same exact persisted receipt, parent invoice and separate internal phase required. Public status purchase_kind remains new_period/upgrade, not renewal. Task3 consumes cancellation lock owned by Task1; session-level worker lock and xact cancellation lock must use same user key.

Ruling: price changes without delivered10-day notice block automatic charging, rather than charge stale or higher price — cost: potential missed renewal until notice/reconsent, preferred to unauthorised debit.

Ruling: no grant from OpStateExt net OutSum; only signed ResultURL grants — cost: missing callback needs provider replay/operator action, avoids charging/granting wrong amount.

Task1: complete. Six real SQL tests RED on missing create_billing_checkout → GREEN6/6 using PGlite+vector and migrations through135/150. Bundle-failure injection verified rollback of the tariff and a durable two-channel alert. Full offline suite green (output/recurring-task1-suite.log). The first full run correctly failed the existing deletion-table inventory: added the two financial journals to the explicit retained list; no deletion implementation changed. Auth deletion nulls owner IDs, room deletion/suspension disable renewals. Historical orders/receipts unchanged.

Ruling: add pinned dev-only PGlite/vector/postgres packages for repeatable SQL acceptance instead of relying on an absent ignored tmp runtime — cost: larger development installation. npm audit reports21 existing/transitive advisories; no blanket audit fix or unrelated upgrade applied.
