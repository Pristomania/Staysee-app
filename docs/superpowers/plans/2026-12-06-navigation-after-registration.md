# Navigation after registration, «Личный кабинет» and the tour — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new person lands on the list of conversations, is walked through it screen by screen, can reach «Личный кабинет» from the list and from a conversation, and can always see how to come back; the cabinet shows «Тарифы и лимиты» as a row that opens the existing «Тарифы» screen.

**Architecture:** Pure logic stays in `src/lib/*` with `*.cases.test.ts` tests (run with `tsx`); screens only wire it. One new tour part (`cabinet`), a time window and a payment mark for restoring a section after a reload, a visible-text option on the back arrow, one tiny «where did Tariffs come from» fact in `AppContext`.

**Tech Stack:** React + TypeScript (Vite), tests by `tsx` (`src/**/*.cases.test.ts`, `scripts/*.test.mjs` with `node:test`), eslint, `npm run typecheck`.

**Spec:** `docs/superpowers/specs/2026-12-06-navigation-after-registration-design.md` (revision 3, approved by the owner on 06.12.2026).

## Global Constraints

- The product word is **«Личный кабинет»** everywhere the person sees «Контекст» today (`ROOM_COPY.contextTitle`, the aria-label of the button on the list, the tour text). «Мой уголок», «Комната», «Пространство» are not used.
- Visible back words: in the cabinet **«К беседам»**; on «Тарифы» **«В личный кабинет»** when Tariffs was opened from the cabinet (other origins: see Task 4). Other screens keep their arrow unchanged.
- The row in the cabinet is named exactly **«Тарифы и лимиты»**; it never expands, it opens `tariffs`.
- Tour texts (≤ `TOUR_TEXT_MAX_CHARS` = 64, verbatim): `Начните здесь: нажмите «Начать беседу»`, `Личный кабинет: тариф, записки, память, документы`, `Здесь всё, что может понадобиться`, `Отсюда можно вернуться к беседам`.
- Restore of a section on a page load: within **30 minutes** (`RESTORE_WINDOW_MS`) of the last time the page was hidden; **«Тарифы» without any time limit** when the person left for the payment page. Otherwise the list of conversations.
- The phrase `, в том числе сведений о моём психологическом состоянии, которые я могу сообщить в беседах` is removed from the registration checkbox; the sentence ends after «персональных данных.»; documents and the policy are not changed.
- Nothing on the server, no migrations, no function deploys. `tsc` must be clean **also** with `npx tsc --noEmit -p tsconfig.app.json --types vite/client` (CI has no `@types/node`; tests read files with the untyped dynamic import used in `src/lib/conversationNaming.cases.test.ts`).
- New interactive elements carry `data-usage-id` and an entry in `supabase/functions/_shared/productUsageControls.ts` (and a variant in `productUsageCatalog.ts` for `CabinetRow`); the existing test `scripts/product-usage-current-coverage.test.ts` must stay green.

## Review Focus

- Page loaded 5 min after the cabinet was hidden → cabinet; 35 min after → list; page loaded after leaving for payment, any time later, history state `tariffs` → Tariffs; a `tariffs` state without the payment mark and older than 30 min → list.
- A closed or throwing `sessionStorage` never breaks the start: no marks means the list.
- The walk must not end in the moment between pressing «Далее» on a «back» step and the arrival of the previous screen (the screen is still the old one for a frame).
- Accounts whose stored tour state has no `cabinet` key (`{"list":true,"chat":true}`): they get the cabinet part once; a fresh account gets list → (chat) → cabinet each once; «Закрыть» ends all three.
- Tariffs opened from the chat, the list or the cabinet shows a back label that tells the truth; unknown origin gives «Назад».
- A long label next to the arrow must not push the title off a 390 px screen (the title truncates, the label does not wrap).

---

### Task 1: Restore a section by time, and the payment mark

**Files:**
- Modify: `src/lib/bootScreen.ts`, `src/App.tsx` (only if the call site needs it), `src/lib/billingBrowser.ts`
- Test: `src/lib/bootScreen.cases.test.ts`, `scripts/first-visit-tour-wiring.test.mjs` is untouched; add a wiring assertion to `scripts/cabinet-wiring.cases.test.mjs`

**Interfaces:**
- Produces in `bootScreen.ts`:
  `export const RESTORE_WINDOW_MS: number` (30 × 60 × 1000);
  `export interface BootMarks { leftAt: number | null; leftForPayment: boolean }`;
  `export interface MarkStore { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }`;
  `export function readBootMarks(store: MarkStore): BootMarks` (a throwing or garbage store gives `{ leftAt: null, leftForPayment: false }`);
  `export function noteLeft(store: MarkStore, now: number): void` and `export function noteLeftForPayment(store: MarkStore): void` (both swallow storage errors);
  `export function bootStateToShow(state: unknown, marks: BootMarks, now: number): AppHistoryState | null`;
  `export function markLeavingForPayment(): void` (uses `window.sessionStorage`, safe when absent).
- Keeps `restorableBootState`, `RESTORABLE_SCREENS`, `takeBootScreen()` with their current meaning.

- [ ] **Step 1: Failing tests** in `bootScreen.cases.test.ts`: `bootStateToShow` for a `profile` state with `leftAt = now - 5 min` → restored; `now - 35 min` → `null`; `leftAt = null` → `null`; `tariffs` state with `leftForPayment` and `leftAt = now - 3 days` → restored; `profile` state with `leftForPayment` and an old `leftAt` → `null` (the payment mark opens Tariffs only); a non-restorable screen (`chat`) with a fresh `leftAt` → `null`; `readBootMarks` over a store that throws and over `"abc"` → no marks; `noteLeft` then `readBootMarks` round-trips. Add to `cabinet-wiring.cases.test.mjs`: `billingBrowser.ts` source calls `markLeavingForPayment()` before `HTMLFormElement.prototype.submit.call(form)`.
- [ ] **Step 2: Run** `node ../verify-main-263d322/node_modules/tsx/dist/cli.mjs src/lib/bootScreen.cases.test.ts` — expect FAIL (missing exports).
- [ ] **Step 3: Implement** the functions above in `bootScreen.ts`. Storage keys `staysee-left-at` and `staysee-left-for-payment` in `sessionStorage`. At module load: compute `pending = bootStateToShow(window.history.state, readBootMarks(store), Date.now())` **before** registering the listeners, then register `pagehide` and `visibilitychange` (when hidden) listeners that call `noteLeft`. `takeBootScreen()` also removes the payment mark when it hands the state out.
- [ ] **Step 4: Wire the payment mark:** in `billingBrowser.ts` `submitForm`, call `markLeavingForPayment()` right before the form is submitted.
- [ ] **Step 5: Run** the two tests — expect PASS. Run `npx tsc --noEmit -p tsconfig.app.json --types vite/client`.
- [ ] **Step 6: Commit** `feat(boot): restore a section only within 30 minutes, Tariffs after leaving for payment`.

### Task 2: The walk: parts, targets and the end of a walk (pure logic)

**Files:**
- Modify: `src/lib/firstVisitTour.ts`
- Test: `src/lib/firstVisitTour.cases.test.ts`, `scripts/first-visit-tour-wiring.test.mjs` (MARKS)

**Interfaces:**
- `TourPart = 'list' | 'chat' | 'cabinet'`; `TourState` gains `cabinet: boolean`; `TOUR_TARGETS` gains `'start'` and `'cabinet-back'`.
- `journeyFor('list', access)` → targets `['theme','size','start','cabinet']`, all on `main`, none with `go`; `journeyFor('cabinet', access)` → `['cabinet-sections','cabinet-back']`, both on `profile`; `journeyFor('chat', …)` unchanged.
- `partToStart('profile', state)` → `'cabinet'` when `!state.cabinet`; `main`/`chat` as before.
- `export function walkLeftBehind(stops: readonly TourStop[], screen: string): boolean` — true when no stop of the walk is on `screen`.
- `readTourState`: a stored object without `cabinet` gives `cabinet: false`; no stored value gives all `false`; closed/garbage storage and `markTourClosed` give all `true`.

- [ ] **Step 1: Failing tests:** update the first case of `firstVisitTour.cases.test.ts` to the new list (targets and screens, texts verbatim from Global Constraints, `go` absent), add `cabinet` journey, `partToStart` rows for `profile`, `readTourState` with `{list:true,chat:true}` → `cabinet:false`, `markTourPartDone(…,'cabinet')`, closed → `cabinet:true`, and `walkLeftBehind` cases: list walk on `chat` → true, on `main` → false; chat walk on `conversation-notes` → false (the transient after «back»), on `main` → true; cabinet walk on `profile` → false, on `conversation-notes` → true. Update `MARKS` in the wiring test: `start` → `MainScreen.tsx`, `'cabinet-back'` → `ProfileScreen.tsx`.
- [ ] **Step 2: Run** both tests — expect FAIL.
- [ ] **Step 3: Implement** the interfaces. `STOP.cabinet` text `Личный кабинет: тариф, записки, память, документы` without `go`; `STOP.start` on `main` target `start`; `cabinetSections` moves to the new part with text `Здесь всё, что может понадобиться`; `STOP.cabinetBack`.
- [ ] **Step 4: Run** both tests — the wiring test still fails on the missing marks (they come in Task 3); the logic test passes.
- [ ] **Step 5: Commit** `feat(tour): list walk ends at the cabinet button, new cabinet part, walkLeftBehind`.

### Task 3: The walk on the screens: marks, the end of a walk, the visible back label

**Files:**
- Modify: `src/components/FirstVisitTour.tsx`, `src/components/screens/MainScreen.tsx`, `src/components/layout/screenUi.tsx`, `src/components/screens/ProfileScreen.tsx`
- Test: `scripts/first-visit-tour-wiring.test.mjs`, `scripts/cabinet-wiring.cases.test.mjs`

**Interfaces:**
- `ScreenBackHeader` gains optional `backText?: string` (visible words next to the arrow; the button becomes `w-auto px-3`, the label is `whitespace-nowrap`, the title keeps `min-w-0 truncate`; `aria-label` = `backText ?? backLabel`) and `backTour?: string` (written as `data-tour`).
- `FirstVisitTour`: when a walk is running and `walkLeftBehind(run.stops, screen)`, the walk ends (`setRun(null)`, `hitRef` and view cleared) so the part of the new screen can begin.

- [ ] **Step 1: Failing tests:** wiring test — `MainScreen.tsx` has `data-tour="start"` on **both** «Начать беседу» (empty list) and «Новая беседа» (bottom of the list) buttons (count ≥ 2), `ProfileScreen.tsx` passes `backTour="cabinet-back"` and `backText="К беседам"` to `ScreenBackHeader`, `screenUi.tsx` renders `backText`, `FirstVisitTour.tsx` calls `walkLeftBehind`.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement.** `MainScreen`: add `data-tour="start"` to the two create-room buttons (they never show together). `ProfileScreen`: pass the two props. `FirstVisitTour`: add the effect described above next to the existing «go» effect; no other behaviour changes.
- [ ] **Step 4: Run** the wiring tests, typecheck (both forms), eslint on the touched files — expect clean (the repo has 2 old warnings in `ChatScreen.tsx`, no new ones).
- [ ] **Step 5: Commit** `feat(tour): marks for the new steps, visible back words, a walk ends when the person goes elsewhere`.

### Task 4: Names and honest back labels

**Files:**
- Create: `src/lib/backLabels.ts`
- Modify: `src/lib/roomCopy.ts`, `src/components/screens/MainScreen.tsx`, `src/context/AppContext.tsx`, `src/components/screens/TariffsScreen.tsx`
- Test: `src/lib/backLabels.cases.test.ts`, `src/lib/roomCopy.cases.test.ts` (existing), `scripts/cabinet-wiring.cases.test.mjs`

**Interfaces:**
- `export const CABINET_BACK_TEXT = 'К беседам'`; `export function tariffsBackText(cameFrom: string | null): string` → `'profile'` → `В личный кабинет`, `'chat'` → `К беседе`, `'main'` → `К беседам`, anything else (including `null`) → `Назад`.
- `AppContext` value gains `tariffsCameFrom: Screen | null`, set inside `applyNavigate` to the screen the person was on when `screen === 'tariffs'` is entered (state, so Tariffs re-renders; not changed by other navigation).
- `ROOM_COPY.contextTitle` becomes `'Личный кабинет'` (key unchanged).

- [ ] **Step 1: Failing tests:** `backLabels.cases.test.ts` for the four mappings plus `null`; `roomCopy` test for `contextTitle`; wiring: `MainScreen.tsx` button has `aria-label="Личный кабинет"`, a `title`, and a visible `Личный кабинет` span with classes `hidden sm:inline`; `TariffsScreen.tsx` passes `backText={tariffsBackText(` to `ScreenBackHeader`; `AppContext.tsx` mentions `tariffsCameFrom`. Fix any existing test that still expects «Контекст» (`scripts/cabinet-wiring.cases.test.mjs` comment only).
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement.** Main button: icon plus the wide-screen text (my call: phones keep the icon, the walk lights it with words). `TariffsScreen`: `backText={product ? undefined : tariffsBackText(tariffsCameFrom)}`; `ProfileScreen` uses `CABINET_BACK_TEXT` for `backText` (replace the literal from Task 3).
- [ ] **Step 4: Run** tests, typecheck (both), eslint.
- [ ] **Step 5: Commit** `feat(nav): «Личный кабинет», honest back labels`.

### Task 5: A way into the cabinet from a conversation

**Files:**
- Modify: `src/components/screens/ChatScreen.tsx`, `src/components/chat/MobileChatActions.tsx`, `supabase/functions/_shared/productUsageControls.ts`
- Test: `scripts/cabinet-wiring.cases.test.mjs`

**Interfaces:**
- `leaveChatFor(screen: 'conversation-notes' | 'memory' | 'conversation-dynamics' | 'profile')`.
- `MobileChatActions` prop `onCabinet: () => void`; first row of the «⋯» panel «Личный кабинет» (`User` icon, `data-usage-id="MobileChatActions.button.cabinet"`).
- `ChatScreen` wide header: a button with the `User` icon, `aria-label` and `title` «Личный кабинет», `data-usage-id="ChatScreen.button.cabinet"`, placed after the memory button.

- [ ] **Step 1: Failing tests (wiring):** `ChatScreen.tsx` contains `leaveChatFor('profile')` at least twice (header button and the menu prop) and `aria-label="Личный кабинет"`; `MobileChatActions.tsx` contains the row text and `onCabinet`; both ids exist in `USAGE_CONTROLS`; the existing rows keep their own `data-tour` marks (the tour wiring test stays green).
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement** as above; registry labels `Чат · Открыть личный кабинет`.
- [ ] **Step 4: Run** the wiring tests, `scripts/product-usage-current-coverage.test.ts`, typecheck (both), eslint.
- [ ] **Step 5: Commit** `feat(chat): a way into «Личный кабинет» from a conversation`.

### Task 6: «Тарифы и лимиты» in the cabinet

**Files:**
- Modify: `src/components/screens/ProfileScreen.tsx`, `src/components/CabinetRow.tsx`, `supabase/functions/_shared/productUsageCatalog.ts`
- Test: `scripts/cabinet-wiring.cases.test.mjs`

**Interfaces:** `CabinetRow` variant map gains `'Тарифы и лимиты': 'tariffs'`; `productUsageCatalog.ts` `CabinetRow.button.1` gains `tariffs: 'Тарифы и лимиты'`.

- [ ] **Step 1: Failing tests (wiring):** `ProfileScreen.tsx` no longer contains `<UsageSummary` nor the «Тарифы» underlined button; it contains a `CabinetRow` titled `Тарифы и лимиты` that calls `navigateTo('tariffs')` and is the first row inside `data-tour="cabinet-sections"`; `TariffsScreen.tsx` still contains `<UsageSummary`.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement:** remove the top card, add the row first in the section (icon `Gauge`), delete the imports and variables that became unused (`UsageSummary`, `renewalLine`, `counter`, `currentPlan`).
- [ ] **Step 4: Run** tests, typecheck (both), eslint (no unused-var errors).
- [ ] **Step 5: Commit** `feat(cabinet): «Тарифы и лимиты» row replaces the limits card`.

### Task 7: The consent checkbox

**Files:**
- Modify: `src/components/screens/RegisterScreen.tsx`
- Test: `scripts/cabinet-wiring.cases.test.mjs` (or the nearest existing register wiring test)

- [ ] **Step 1: Failing test:** `RegisterScreen.tsx` does not contain `психологическом состоянии`; it still links `document="consent"` with the text `согласие на обработку персональных данных`.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement:** the sentence after the link becomes `.` (a full stop right after the link, no comma).
- [ ] **Step 4: Run** the test, eslint.
- [ ] **Step 5: Commit** `fix(register): drop the repeated words about the psychological state from the checkbox`.

### Task 8: Whole check, release, memory

- [ ] **Step 1:** `npm run test:offline` (all green), `npm run typecheck`, `npx tsc --noEmit -p tsconfig.app.json --types vite/client`, `npx eslint` on every touched file.
- [ ] **Step 2:** Push, open the PR with the 🤖 line, confirm no Deploy StaySee is running, merge, watch the new Deploy StaySee run to `success` (verify, verify-linux-build, deploy).
- [ ] **Step 3:** Update the status line of the design document («выложено»), write the memory note, tell the owner plainly what was and was not checked in a live browser.
