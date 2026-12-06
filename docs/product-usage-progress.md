# SDD ledger — plan: docs/superpowers/plans/2026-11-29-product-usage.md

## Current port — 2026-12-04

- Base8d06ae31, isolated archive ss-usage-20261204; preserve current legal/Android/billing code. Prior entries below describe the November implementation, not live collection.
- Owner requested admin statistics for new payment/subscription controls, including tariff views. No real payments performed for this feature.
- Ruling: publish only disabled preparation until the document/365-day retention gap is resolved; enabling registration does not enable collection. Cost: no retroactive click history while collection is off.
- Fresh review findings fixed in one pass: disabled SQL business triggers no-op; actual activation/continuous epoch; no pre-enabled JWT exemption; public mixed controls accepted without opening private events; access/app-lock scopes; current CTA labels and product/cabinet variants; continuous/retained full-day comparison guards.
- Evidence: focused RED→GREEN tests for disabled/activation SQL, public batches, current controls, active CTAs, coverage dates; real PGlite SQL, no production database. Full suite and GitHub results recorded in the release handoff after final run.
- Deferred minors: retired historical action labels remain in the full filter catalogue (but unused profile variants are excluded from zero-fill); approximate users are not an anonymity guarantee. No external analytics provider or new dependency.

Base: origin/main 1dd4e33f; branch codex/product-usage-20261129. Native inline execution; no production writes or deployment.

Pre-flight: tasks 1→2→3 share the event catalogue; tasks 2→4 share aggregate rows; task 4 must use `product_usage`, because existing `usage` is per-person billing usage. Do not replace it.

Ruling: Git Bash skill helpers returned no output and created no workspace on this Windows host. Use this persistent ledger and direct Node test commands instead; completion remains evidence-based.

Ruling: explicitly annotate controls with allowlisted static action identifiers and use one capture listener restricted to those annotations. Never read DOM text/values/URL. This avoids editing hundreds of existing callback bodies (which would risk chat and payment behavior) while preserving explicit opt-in. Unannotated elements produce no events. Tests and coverage inventory must identify missing annotations.

Ruling: use receipt-time attribution, not browser time. Existing business events must not be inferred from frontend clicks. No business payment/auth logic changes until collector and aggregate tests are green.

Task 1: in progress — catalogue, privacy validator and coverage inventory.

Baseline: npm run test:offline → 3407 tests, 0 failures (1877 shared + 57 frontend + 522 TypeScript scripts + 951 JavaScript scripts). Output usage-baseline.log.
Task 1: complete — catalogue tests RED (missing module) → GREEN 3/3; static inventory contains 195 controls in 52 components. CodePad excluded from per-key events to avoid reconstructing codes.
Task 2: in progress — aggregate storage, HLL and collector.
Ruling: no per-user identity in business aggregate storage. Server-confirmed milestones/payments expose counts but no unique-user estimate unless a trusted keyed hash is available; do not invent uniqueness from counts.
Ruling: daily aggregates cannot compare today's elapsed hours to yesterday's elapsed hours. Disable percentage comparison for incomplete periods with an explicit notice, rather than store finer-grained sensitive events or present an unequal comparison as exact.

Task 2: targeted complete — HLL/collector 5/5, reports 5/5; real isolated PostgreSQL migration and rights/dedup/limiter/retention/first-action/payment trigger checks PASS. The full project Supabase DB suite still requires configured local API keys; it is not replaced by the minimal-schema SQL check.
Task 3: implementation in place — explicit static annotations across the user interface (including App/paywall); guide copy and transition are real events. Queue tests verify bounds, identity races and late completion scope. Browser harness PASS at 1280px/390px before final pass.
Task 4: implementation in place — protected product_usage admin action; filters, sort, grouped dates, safe details/CSV and preserved view state across refresh. No raw sketches or individual rows are returned to the browser.
Ruling: initial first-action counters cover new accounts after this migration only; existing profiles are marked already seen. There is no trustworthy way to recover first-ever actions for deleted history, so no historical first-ever claim is made.
Ruling: business successes have counts but no device attribution or user estimate. No provider/payment/auth logic is enabled or changed; narrow SQL triggers emit after a successful write, with exceptions isolated from the business transaction.
Ruling: collection is disabled in the migration and both runtime feature flags; real activation must include documentation review and a daily retention job. Local build uses a dummy public key and is not a production deployment artifact.
Ruling: `data-usage-id`, not `data-usage-action`, avoids an existing test correctly guarding against HTML form `action=`. Existing payment/auth protections were not weakened to accommodate instrumentation.

## Independent final review and one fix pass

usage_final_review returned NOT ready: 1 critical and 10 important findings. No production access or mutation by the reviewer. The subsequent fix pass:

1. Migration collision: 127, not 126; current-main collision test RED→GREEN.
2. False business events: registration from auth.users, not profile repair; payment only on non-applied→applied transition. Real PostgreSQL test reproduces an old order/owner deletion and profile repair, then passes.
3. Route intent: view markers inside access gates, separate access-gate/app-lock, no view behind aria-hidden/inert. Real App/back/public fallback plus denied/covered fixtures tested.
4. Control coverage: native summary added, fixed document/tab/theme/note choices have allowlisted variants, descriptive labels replace «Действие N», shared screen inventory follows UI imports. PIN and initial auth-loading fallback excluded explicitly.
5. Rare/zeros: all-screen/shared catalogue, inactive/disabled payment placeholders excluded, prior-only public actions retained; no zero overview before coverage; «не зафиксировано», not proof of no use.
6. Comparison/CSV: corresponding previous date/detail groups, meaningful primary metric, clipped buckets marked, unsafe/partial baselines unavailable. Shared screen/CSV presentation includes percentages, denominators, ratios, comparison and view/filter/sort metadata. Specific action filter supports copy counts by day.
7. Invalid tuples: actual string types plus screen/action/outcome combinations; mutation test RED→GREEN.
8. Ephemeral state: internal TTL 9 minutes plus mandatory every-minute cleanup independent of traffic/off switch; SQL verifies expiry when disabled.
9. Global budget: source-denied batches no longer debit global admitted requests; real SQL assertion.
10. Tests: API test now read-only; disposable DB asserts exactly +1 after eight concurrent deliveries and drops its own fixtures. Browser includes clipboard rejection, stale admin state, actual observer/back/fallback/denied/covered screens and no draft in payload. HMR disabled: one extra test visit was a development reload, not a production duplicate.

Mobile regression: actual 390px screenshot was 792px wide. Regression check failed; fixed select width/test-toolbar wrapping. Browser now asserts viewport fit; table alone may scroll horizontally. Date-mode switch clears an inapplicable name search, but refresh preserves it (browser RED→GREEN).

Ruling: HLL stays a bounded sparse JSON register map, not a custom dense binary codec — simpler to validate; high-volume storage is less efficient, benchmark before scale-up.
Ruling: compare safe public/detail daily groups; no misleading comparison for incomplete current periods or clipped weeks/months. Cost: some comparisons unavailable.
Ruling: no historical backfill/per-person trail; label changes do not retroactively reclassify old aggregates. Help contacts stay grouped without URL/phone fields.

Final: minor (deferred): mixed key versions yield no unique estimate but no dedicated reason label. Add the reason before v1 key rotation.
Final: minor (deferred): populated 90-day report latency/memory benchmark; the service RPC materializes sketches before edge filtering. Push grouping/filtering into SQL before growth if necessary.
Final: Ruling: live proxy trust, actual key provisioning and cron operation require staging/release checks; wrong deployment invalidates limiter/retention assumptions. Not assumed verified locally.
Final: Ruling: minimal-schema PostgreSQL checks do not establish full-stack Supabase migration compatibility. Configured local/CI DB suite remains a release gate, particularly for auth/payment triggers.

Task 5: final local verification pending the last commands; release NOT performed. Full-stack DB/documents/deployment gates are listed in docs/product-usage-release.md.

Latest-main integration: rebased onto 1de2c325. Preserved upstream free-limit/send-waiting logic, compact theme picker and profile sections while resolving three markup conflicts. Coverage test caught newly added FreeEndPlate and compact theme buttons; annotated both, updated static screen/public admission allowlists. A public-theme acceptance regression failed 400→expected204 before the allowlist fix. Disabled waiting/closed-send controls stay uncounted. No production changes.

Final after integration: offline 3473 PASS, 0 FAIL, 1 opt-in SQL skip (1917 shared + 58 frontend + 539 TS scripts + 959 JS scripts); separate real SQL 2/2 PASS. typecheck PASS, lint 0 errors / 18 warnings in existing upstream components/test fixtures. Build and production-bundle guard PASS with dummy public settings (not deployable). Final local Edge browser PASS 1280×844 and 390×844. Existing strict send/stop markup tests initially rejected inserted attribute placement; moved annotations after their checked attributes, without modifying or weakening those tests; all pass again. Full-stack Supabase/API, live proxy/header trust, secret/cron setup and populated-volume benchmark remain unverified release gates. Mixed-key-version explanation remains a minor deferred UI improvement before rotation. Production collection remains OFF; no push/merge/deploy performed.

Parallel main advanced again: migration 127 is now chat_turns, so product usage moved to 128. The test locates this feature migration by suffix and checks version collisions against current origin/main. Branch base remains 1dd4e33f; latest-main integration/CI is required before release, not silently assumed.

Final pre-integration evidence: offline 3436 PASS, 0 FAIL, one opt-in SQL test skipped in the ordinary run; separately RUN_USAGE_SQL_TESTS=1 → 2/2 PASS against an owned disposable database (including concurrent exact counts/cleanup and business heartbeat). typecheck PASS; lint 0 errors, 17 existing warnings. build PASS with dummy public settings and the production-bundle guard. Browser PASS at 1280 and 390 (actual screenshot width 390, no page overflow), including real observer/back/fallback, gate/hidden screen, clipboard rejection and success, stale auth state, CSV and daily copy filtering. No chat messages, real signups, payments or production writes during QA.

## Reconciliation v2, 06.12.2026

The preceding entries are historical v1 evidence, not today's production-state check. New work is local on `codex/usage-reconciliation-20261206`, includes main c567f64f / PR414, and has not been published or activated. It adds semantic send/copy/voice outcomes, durable message/voice quantities, protected SQL grouping and the five-tab overall/per-tariff dashboard. Current inventory: 83 files / 293 controls / five explicit exclusions. Migrations 185/186 and full Supabase integration are pending release gates. See `knowledge/codex-usage-reconciliation-implementation-2026-12-06.md` for current commits, review fixes, commands, results and deferred checks; do not reuse old v1 test totals as v2 results.
