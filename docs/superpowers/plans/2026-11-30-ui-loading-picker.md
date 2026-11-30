# UI Loading and Conversation Picker Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline in the existing isolated worktree. One fresh whole-branch review after implementation.

**Goal:** Fix nested conversation-list scrolling/closing and replace technical loading notices without weakening access controls.
**Architecture:** Keep native details and browser touch/keyboard behavior. Limit shared layout wheel handling to the nearest scrollable region. Share loading presentation across three existing gates while preserving their state machines.
**Tech Stack:** React/TypeScript, native DOM, Node SSR tests, existing browser fixtures through Vite.
**Spec:** docs/superpowers/specs/2026-11-30-ui-loading-picker-design.md

## Global Constraints

Only picker/layout/loading UI and tests/docs. No database, RPC, auth, entitlement-cache/expiry, network timeout or payment changes. No production traffic during fixture tests. No dependency installation needed. Existing linked worktree reused, feature branch from a1d3a97. No publication or main merge in this implementation step.

## Review Focus

- Scrollbar pointer focus must not collapse native details; outside click and Tab exit must still dismiss.
- Nested scrolling at both boundaries must not jump the background; textarea/select behavior stays native.
- Pointer on SVG/descendants, empty/one/100 options, repeated opening, Escape and selection remain sound.
- Theme and reduced-motion support must not expose protected content or delay actual refusals/errors.
- Retry/loading transitions must clear obsolete slow states and preserve the existing access guards and cache tests.

## Task 1: Picker and nested scrolling

**Files:** src/components/ConversationScopePicker.tsx; src/components/layout/StickyScreenLayout.tsx; tests/browser/ui-loading-picker.{html,tsx}.
**Interfaces:** Existing picker props unchanged; existing StickyScreenLayout props unchanged. Fixture mounts both actual components with synthetic conversations; no backend.

- [x] Add failing browser cases: open/scrollbar-like focus change remains open; wheel changes list scroll only; outside pointer, Escape, Tab exit and selection close; 100th item selectable; list boundaries contain wheel; empty and one-option cases.
- [x] Run fixture against baseline; expected RED on scrollbar focus and nested wheel.
- [x] Replace blanket blur dismissal with outside-pointer and keyboard-exit handling. Route wheel to nested scrollable container before main/dock; retain native form controls.
- [x] Run browser cases and manual native scrollbar/wheel checks; expected all PASS. Run full offline suite and commit scoped fix.

## Task 2: Neutral themed loading presentation

**Files:** new src/components/LoadingNotice.tsx; ConversationAccessGate.tsx; PlanVerificationNotice.tsx; payments/BillingCheckNotice.tsx; scripts/{conversation-access-gate,plan-verification-notice,billing-check-notice}.test.ts; shared loading SSR test; existing recovery browser fixture.
**Interfaces:** Existing gate/notice props and authorization semantics unchanged. Shared presentation takes failed/busy/fullscreen/delayed/retry/back options; owns its slow-display timer, no requests. ThemeProvider supplies colors.

- [x] Add/adjust tests first: no private children during unverified access; ordinary loading has themed background/status but no retry/payment text; failures retry without payment CTA; existing remembered-yes/denial/expiry cases remain. Expected RED for old technical wording and green background.
- [x] Implement common loading appearance and integrate all three consumers. Keep cache/guards/deadline logic intact. Update obsolete presentation expectations, never drop permission assertions.
- [x] Browser-check slow wait, error/retry, cache opening and three themes; run existing recovery regressions to ensure no auth regression. Denial remains covered by gate state tests; no real account denial induced.
- [x] Run full offline suite, lint, typecheck, build and browser tests; commit. One independent whole-change reviewer, fix Important/Critical findings with RED/GREEN, ledger minor findings. User subsequently approved PR, merge and automated publication after successful checks; follow deploy workflow to completion.
