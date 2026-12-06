# Product Usage Reconciliation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Execution is inline in the existing isolated worktree; do not delegate implementation or run a parallel deployment.

**Goal:** Give the owner trustworthy overall and per-tariff statistics for the actual app, including message sending, voice resources, copying, purchase actions and measurement quality, without collecting conversation contents or individual journeys.

**Architecture:** Extend the existing first-party aggregate collector, explicit UI annotations and protected admin report. Preserve client/server source distinctions, server-authoritative resource quantities and existing financial accounting. Build bounded database report aggregation instead of loading the entire daily journal into Edge/browser memory.

**Tech Stack:** React/TypeScript, PostgreSQL/Supabase migrations and RPC, Deno Edge functions, Node/tsx tests, PGlite/DB tests, existing browser fixtures.

**Spec:** `docs/superpowers/specs/2026-12-06-product-usage-reconciliation-design.md`.

## Execution status, 06.12.2026

Tasks 1–5 implemented and independently reviewed; Important findings fixed RED→GREEN. Final tree includes Claude navigation PR #414 / main c567f64f. The original task checklists below are the execution brief; commit/test evidence and deviations are recorded in `knowledge/codex-usage-reconciliation-implementation-2026-12-06.md`. Task 6 local verification is recorded there; full Supabase integration CI, publication and activation are separate pending gates, not silently marked complete. Textarea Enter stays newline; the full authenticated focused-button keyboard scenario is the one deferred minor.

## Global Constraints

- No messages, replies, audio, clipboard contents, conversation/file names, parameterized URLs, personal facts or individual event timelines in analytics.
- Preserve existing privacy thresholds and restrictions on topic/example detail in tables, totals, exports and comparisons. Never reconstruct a suppressed group by subtraction.
- Keep `VITE_PRODUCT_USAGE`, `STAYSEE_PRODUCT_USAGE` and `product_usage_meta.enabled` unchanged during development. A production activation requires its own configuration/privacy check; this plan is not permission to open registration or change payments.
- No real purchases or paid model/voice API calls for verification. Use synthetic fixtures.
- Preserve payments, message/voice charging, tariff entitlements, existing financial journals and technical account privileges.
- Overall counts/seconds reconcile with mutually exclusive tariff groups; estimated people do not add across tariffs/days. Tier is trusted at operation time, not the current tier at report time.
- Mic clicks are not minutes; generated audio duration is not proof of listening. Separate UI launches/outcomes from authoritative resource quantities.
- Default last 30 days, Moscow calendar dates, maximum requested report period 90 days. Mark partial current days, disabled periods, missing coverage and unknown device explicitly.
- Analytics failure must not block chat, voice, copy or payments. Do not retry the business operation because telemetry failed.
- Extend existing files where cohesive; extract report/math helpers rather than expanding `UsageSection.tsx` into another monolith.

## Review Focus

1. A user upgrades or gets a refund while voice/chat work runs: report its frozen trusted tier, without changing entitlement enforcement.
2. The button handler and capture observer must not double-count one human attempt. Textarea Enter stays newline; focused native-button keyboard activation follows click. The full authenticated Enter/Space browser scenario remains a minor deferred check.
3. Voice is stopped, chunked, retried or completed through fallback: retain actual resource consumption, never multiply user operations by chunks.
4. A tariff/device/date filter or CSV exposes a small sensitive group indirectly: preserve the same suppression boundary everywhere.
5. Collection is off, browser delivery is lost, the report hits a bound or device is unknown: no misleading zero, success claim or exact user count.

---

## Task 1: Fresh baseline and semantic UI catalogue

**Files:**
- Modify: `scripts/product-usage-inventory.mjs`, `scripts/product-usage-current-coverage.test.ts`.
- Modify: `supabase/functions/_shared/productUsageControls.ts`, `productUsageControlScreens.ts`, `productUsageCatalog.ts`.
- Create: `supabase/functions/_shared/productUsageDefinitions.ts`, `scripts/product-usage-definitions.cases.test.ts`.
- Update: `docs/product-usage-coverage.md`.

**Interfaces:** Export `UsageDefinition` with `label`, `group`, `source: 'client' | 'server'`, `outcomes`, `unit: 'count' | 'seconds'`, `semanticVersion`, and `USAGE_DEFINITIONS: Record<string, UsageDefinition>`. Existing labels remain supported where semantics are unchanged. Never silently relabel old incorrect data as new send statistics.

- [ ] Inspect ancestor/repository instructions, current dirty files and latest `origin/main`; record the base. On 06.12.2026 the read-only fetch found `6d10293d`, with migration 184 latest. This is not a permanent migration-number reservation.
- [ ] Preserve unrelated work and incorporate fresh main only after checking overlapping files. Do not stage dirty legal/pricing files or historical reports as part of this feature.
- [ ] Run baseline: `node node_modules/tsx/dist/cli.mjs --test scripts/product-usage-current-coverage.test.ts scripts/product-usage-client.cases.test.ts`. Existing baseline is 5/5; repeat after integration.
- [ ] Write failing tests: send has a send definition, not note creation; unannotated interactive elements fail unless explicitly exempted; all variants/screens resolve; PIN key controls and emergency App controls remain exempt; new semantic IDs do not inherit old positional history.
- [ ] Run `node node_modules/tsx/dist/cli.mjs --test scripts/product-usage-current-coverage.test.ts scripts/product-usage-definitions.cases.test.ts` and confirm the semantic regression fails before implementation.
- [ ] Implement the static registry and explicit bounded exemptions. Audit current desktop/mobile/free/basic/premium/locked/pending/error controls against meaning, not only ID existence. Keep a documented legacy mapping for old IDs; introduce a new ID/version for the mislabeled send action.
- [ ] Repeat tests and inventory; update the coverage table with action, screen, source, outcomes, unit, fixture/test and intentional exceptions.
- [ ] Commit only this task's files.

## Task 2: Correct client attempts, outcomes and safe dispatch

**Files:**
- Modify: `src/components/ChatScreen.tsx`, `src/components/chat/CopyMessageButton.tsx`, `ListenButton.tsx`, `VoiceDictationBar.tsx`.
- Modify: `src/hooks/useVoiceDictation.ts`, `src/lib/productUsage/runtime.ts`, `client.ts` and shared event catalogue/definitions.
- Modify: current billing/referral/guide components only where the Task 1 inventory proves a missing or incorrect event.
- Create: `scripts/product-usage-operation-events.cases.test.ts` and focused pure operation helpers in `src/lib/productUsage/operations.ts`.
- Extend: `scripts/product-usage-client.cases.test.ts`, `tests/browser/product-usage.tsx`.

**Interfaces:** Keep `trackUsage(event)` and `captureUsageScope()` as the session-safe entry points. Add a finite `UsageOutcome` value `cancelled`; only explicitly declared actions can emit attempts/results. No client-supplied duration, tariff, account ID, provider response or free-form reason. Use `chat.send.attempt`, `chat.send.blocked`, `chat.copy`, `voice.dictation.operation`, `voice.listen.operation` as semantic actions; map human labels in the definitions. DOM click and logical operation events are distinct metrics.

- [ ] Write failing tests: the common button send path emits one attempt; DOM capture does not add a second attempt; closed send emits a limit/tariff transition but no send attempt; clipboard success/refusal is tracked without text; late promise after account change is dropped; cancellation is not an error. Do not introduce send-on-Enter behavior as part of analytics.
- [ ] Run `node node_modules/tsx/dist/cli.mjs --test scripts/product-usage-client.cases.test.ts scripts/product-usage-operation-events.cases.test.ts` and confirm failures at the missing behavior.
- [ ] Instrument the common send entry, not every request retry. Capture operation scope before async work; retain queue limits, short-lived batching, disabled-state behavior and no-persistence policy.
- [ ] Instrument copy outcome and voice lifecycle at user-operation boundaries. A cached audio replay counts a new play action, not new generated seconds; chunks/fallback do not count as separate launches.
- [ ] Add payment/guide/referral actions proved missing by inventory, without duplicate capture events or changes to payment behavior. A share result is not claimed as delivery or referral conversion.
- [ ] Repeat tests and fixture assertions with collection on/off, failed delivery, account switching and browser clipboard refusal. Confirm packets contain only approved enum fields.
- [ ] Commit only this task's files.

## Task 3: Authoritative message and voice quantities

**Files:**
- Create: one new migration under `supabase/migrations/` with a currently free number/timestamp checked immediately before committing; do not reuse or rename applied 128/180–184.
- Modify: `supabase/functions/_shared/voice/service.ts`, `supabase/functions/voice/index.ts` only for optional trusted analytics context propagation.
- Extend: `supabase/functions/_shared/voice/service.cases.test.ts`, `tests/db/productUsage.dbtest.ts`, `scripts/product-usage-sql.test.mjs`.

**Interfaces:** Add server-only aggregate actions `server.message.saved`, `server.voice.dictation.seconds`, `server.voice.speech.seconds`. Store duration in integer milliseconds or exact numeric seconds (choose one canonical persisted unit in the migration and expose numeric seconds in the report); never truncate each chunk to whole minutes. Use the existing durable message insertion and settled voice-cost records as exactly-once source points, not HTTP completion/retry callbacks. Any trusted operation-tier snapshot is optional business-neutral metadata, unavailable for client forgery.

- [ ] Inspect fresh message persistence, `record_voice_cost` and `ai_usage_logs` ACL/settlement definitions before choosing triggers. Verify which rows are authoritative and durable; record the exact insertion/settlement interface in the migration comments. Do not count estimates, rejected requests or fallback exceptions as spent seconds.
- [ ] Write failing DB tests: user-message insert counts once, assistant insert does not, duplicate request does not create another count, old first-message milestone still works, disabled collection writes no analytics.
- [ ] Write failing tests: dictation plus two TTS chunks sum exact duration, fallback and partial cancellation retain actual settled resource use; duplicate settlement does not count twice; upgrade/refund during operation preserves its analytics tier; telemetry failure leaves the existing business result intact.
- [ ] Run targeted DB/SQL and voice tests and confirm missing-counter failures, not fixture setup failures.
- [ ] Implement aggregate recording at durable source points with failure-isolated writes and trusted operation tier. Do not alter quota deduction, model/provider selection or resource accounting. Aggregate dimensions contain no persistent person/conversation/operation identifiers.
- [ ] Prohibit direct client writes and execution of server recording helpers; use explicit SECURITY DEFINER search paths and least grants. Store source/metric coverage start separately from old click coverage; no retrospective guesses.
- [ ] Run tests including old migration order, repeat callbacks, account deletion, collection toggles, malformed values and ACL checks. Commit.

## Task 4: Bounded report, simultaneous tariffs and quality metadata

**Files:**
- Extend the Task 3 migration or a separate coordinated migration if already committed/applied; never edit applied SQL.
- Modify: `supabase/functions/_shared/productUsageReport.ts`, `adminGuard.ts`, `supabase/functions/admin-api/index.ts`.
- Create: `supabase/functions/_shared/productUsageReportV2.ts` and its `*.cases.test.ts`.
- Extend: `tests/db/productUsage.dbtest.ts`, existing report tests.

**Interfaces:** Add `UsageParams.view: 'overview' | 'actions' | 'tiers' | 'purchase' | 'quality'`. Define `UsageMetricV2` with semantic action, period, optional tariff, source, unit, attempts/completions/errors/cancelled, numeric resource seconds, estimated users/null and coverage state. Unsupported fields are null, not zero. Return `UsageReportV2` with current/previous bounded rows, overall and tariff totals, quality metadata and explicit completeness status. Existing v1 report remains usable until the matching new frontend is deployed.

The new protected RPC `admin_product_usage_v2(p_since date, p_until date, p_filters jsonb)` validates a finite filter schema, filters and unions sketches by compatible version in SQL, then returns bounded grouped results (maximum 10,000 rows, explicit error if exceeded). It must not return all daily raw sketches to Edge. Default view excludes topic/example; private detail keeps the old unfiltered whole-period threshold boundary and is unavailable for tariff/device/daily slicing. Use a protected SQL aggregate over `product_usage_merge` where HLL union is required; do not sum estimates.

- [ ] Write failing tests: overall actions/seconds equal tariff sums including visitor/unknown; one person upgrading is not two overall users; SKU is not user tariff; incompatible versions give no fabricated people estimate; unknown device is not zero usage under a phone filter.
- [ ] Write failing tests: 90-day boundary, malformed/unbounded filters, partial today, unavailable coverage, mixed source units, SQL bounds, private detail cannot be recovered through tariff rows/CSV/comparison totals.
- [ ] Run report/guard tests to confirm the new contract fails before implementation.
- [ ] Implement SQL grouping and protected report conversion. Keep auth/admin checks; limit response size and query time. Rates use comparable measured outcomes only, cancellations/unknowns separate. Purchase figures come from the existing financial journal, never inferred from clicks.
- [ ] Test synthetic high-cardinality data above normal expected volume; assert bounded response and explicit overflow, no success with truncated or zero-filled results. Verify no public/authenticated execution/direct-table grant leak.
- [ ] Run old v1 and new v2 tests; commit.

## Task 5: Owner-facing admin screens and consistent CSV

**Files:**
- Modify: `src/admin/sections/UsageSection.tsx`, `src/lib/productUsage/viewModels.ts` and admin request types where required.
- Create: focused components under `src/admin/sections/usage/` for overview, action table, tariff comparison and quality state.
- Extend: `scripts/product-usage-view-models.cases.test.ts`, `tests/browser/product-usage.tsx`, `scripts/check-product-usage-browser.mjs`.

**Interfaces:** `UsageSection` owns shared period/filter state and requests v2. Pure `presentUsageRowV2(row, options)` and `usageCsvV2(rows, meta)` consume the same sanitized report/formatting definitions. Tarif comparison shows all tariff columns alongside overall totals; CSV explicitly marks total versus tariff rows. Unit-specific columns are visible only where meaningful.

- [ ] Write failing view-model/browser tests for the five tabs: «Обзор», «Разделы и кнопки», «По тарифам», «Покупка и ограничения», «Качество данных».
- [ ] Assert default 30-day dates, date/amount sorting, search, partial-day warning, non-additive user explanation, approximate people label, resource versus playback label, unknown-device state, collection off versus measured zero and no-data/error states.
- [ ] Run targeted tests to confirm missing UI/model behavior.
- [ ] Implement compact theme-aware desktop/mobile views with shared filters and no horizontal page overflow. Show only defined metrics; no universal misleading “successful actions” KPI. Purchase view links to the financial report without claiming person-level funnel conversion.
- [ ] Use the same privacy-sanitized rows for UI and CSV; retain formula-injection escaping and include time zone/filters/units/coverage/version in export metadata.
- [ ] Run fixtures at 390px and desktop with synthetic tariffs, private groups and unavailable metadata. Confirm no console errors and that filter changes cannot show stale successful results as current.
- [ ] Commit.

## Task 6: Whole-feature review and release preparation

**Files:**
- Update: `docs/product-usage-release.md`, `docs/product-usage-coverage.md`, `docs/product-usage-progress.md`.
- Create: `knowledge/codex-usage-reconciliation-implementation-2026-12-06.md` (actual execution date may differ; state it explicitly inside the report).

- [ ] Reconcile every spec section against completed tests and inventory; explicitly list deferred/unsupported metrics rather than claiming all future questions are supported.
- [ ] Run `npm run typecheck`, `npm run lint`, `npm run test:offline`, `npm run test:db`, `npm run build`, and `node scripts/check-product-usage-browser.mjs` using the existing fixture instructions. If full DB infrastructure is unavailable locally, report the missing check and use authorized isolated CI, not production data.
- [ ] Check fresh main and migration-number availability again; preserve new Claude changes. Verify full functions manifest compatibility and old/new admin-client interoperability.
- [ ] Obtain independent final code/security review through the applicable review skill; address findings and rerun affected tests. No real money/API use.
- [ ] Prepare an explicit release checklist: migration → compatible full backend → frontend → read-only smoke. Do not silently activate any analytics/registration/payment flags. Describe which statistics start only at activation and cannot be backfilled.
- [ ] Record commits, tests, unresolved checks and actual publication/activation state separately. The current task authorization is implementation; do not label a local build as deployed.

## Plan self-review

The six tasks cover the catalogue, all-button reconciliation, operation outcomes, message/resource quantities, tariff comparison, date/export behavior, privacy, bounded queries and quality disclosure. Review-focus cases map respectively to Tasks 3–4, 1–2, 2–3, 4–5 and 2–5. Business financial journals remain the authority for payments; unsupported individual retention and journeys are explicitly out of scope. Implementation order is sequential because registry/schema/report/UI contracts depend on one another.
