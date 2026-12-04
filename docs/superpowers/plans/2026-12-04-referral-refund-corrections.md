# Referral refund corrections Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Automatically correct unspent conditional renewal discounts, preserve known payment amounts, show persistent notices and account for service losses.
**Architecture:** Add migration 170 after existing prepared migrations. Keep payment snapshots immutable; use an owner-locked correction transaction, per-reservation subsidy obligations and idempotent expense journal. Owner notices and admin expenses are separate from financial ledger deltas.
**Tech Stack:** PostgreSQL, TypeScript/React, Node/PGlite.
**Spec:** docs/superpowers/specs/2026-12-04-referral-refund-corrections-design.md

## Global Constraints
- No production changes, no signup opening, no real payments, no modifications to legal source documents.
- Preserve older reserved-discount guarantees; enable conditional selection only with new published rules version/hash.
- Do not create user debt or silently change frozen money/receipt/provider requests; no base-price fence bypass.
- Owner-only persistent dismissals; no friend identifiers. Amounts in integer kopecks.

## Review Focus
- Replayed and cumulative partial refunds must not multiply compensation or notifications.
- In-flight/unknown payment results must preserve exact debit and subsidy obligation.
- Definitive cancellation releases only customer-funded points, not invalidated subsidy.
- Callback/refund/reserve lock ordering and user deletion must not leak notices or strand cost history.
- A notice remains bound to its affected cycle after renewal and cannot be dismissed by another owner.

### Task 1: SQL correction and accounting
**Files:** new supabase/migrations/20261204214000_170_referral_refund_corrections.sql; scripts/lib/referral-test-db.mjs; new scripts/referral-refund-corrections.test.mjs.
**Interfaces:** get_my_referral_notices(offset,limit), dismiss_my_referral_notice(id); internal refund correction; admin_referral_expenses(admin,since,until,limit,offset).
- [ ] Write literal tests for partial/full/unspent/reserved/spent/frozen/legacy cases, idempotency, permissions and expense lifecycle.
- [ ] Run node --test scripts/referral-refund-corrections.test.mjs; observe meaningful failures.
- [ ] Implement additive SQL and run referral integration suite; commit only own files.

### Task 2: Owner notifications and admin report
**Files:** referralClient.ts; referralHttp.ts; robokassa-referral/index.ts; ReferralWallet.tsx; new ReferralNotices.tsx; ReferralsSection.tsx; API/tests/browser fixture.
**Interfaces:** api.notices(offset,signal), api.dismissNotice(id,signal); referralNoticeText(n) binds due/paid amount to affected order; admin expense report.
- [ ] Write malformed/owner/session-safe/dismissal/copy behavior tests and observe failures.
- [ ] Implement owner banner and explicit close with pending/error states, conditional consent copy and blocked selection pending legal version.
- [ ] Add actual admin expense totals/list with dates, no foreign identifiers to owner UI.
- [ ] Owner refinement: compact expandable balance row; purchase checkbox inside each checkout, struck current gross and larger discounted price; renewal net amount inside subscription-management card. Verify toggling by real browser DOM.
- [ ] Run offline suite, typecheck/lint/build and browser fixture. Fresh independent review; fix important findings by RED→GREEN. Record limitations and leave PR unmerged/unpublished.

## Execution record

### Дополнение: отправка приглашения
- [x] Сначала тесты: персональный код в фиксированном URL, payload системного меню, отсутствие API, отмена и ошибки.
- [x] Реализовать Web Share по прямому клику, отдельное копирование ссылки и явный fallback копирования текста.
- [x] Проверить типы, тесты, браузерный вид; не отправлять приглашения реальным получателям и не менять production.
- По уточнению владельца: красный текст и отдельная служебная рамка уведомления (тонкая красноватая граница, полоса слева, лёгкий фон и Info). Обычные карточки приложения не меняются.

- Task1 implemented: migration170, refund/cost lifecycle, rules fence, notifications, admin financial report. New11 SQL tests passed, including later own refunds and retained notice after payment.
- Task2 implemented: owner API, persistent dismissible banners, compact independent balance, checkout checkbox/strike price and renewal amount, expense UI. Four fictional states are in the browser fixture.
- Fresh independent review completed with3 Important findings; fixes recorded in knowledge/codex-referral-refund-corrections-2026-12-04.md. No second review requested.
- All4 offline groups3990/3990; regular runner hit the Windows absolute-argument length limit, so groups used relative filenames. Types/lint/build/smoke passed; actual multi-session Docker test unavailable (daemon not running).
- Ruling: preserve known provider/order sums and legacy promises; expense protected discounts instead of creating user debt.
- Ruling: legal version/hash fields stay NULL until approved docs are synchronized; do not activate the program.
- Ruling: financial corrections survive content wiping but owner notices cascade with Auth; costs anonymize.
- Ruling: no additional review claim for production grants, legal validity, real bank finality, native devices or actual independent-session locking. No production changes.
- Retain this managed worktree and preview server; do not delete the user's preview or shared work.
