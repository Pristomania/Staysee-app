# SDD ledger — plan: docs/superpowers/plans/2026-12-01-receipts-and-offer.md

Base: origin/main `3862e62`, branch `codex/receipt-access-prep-20261201`.

Ruling: подготовить один чек полного расчёта за доступ с лимитом — Настя явно исключила порционные продажи; письмо ФНС № ЗГ-3-20/13522@ даёт условное основание для ИП и услуг — цена ошибки: неприменимый порядок учёта, поэтому рабочее подключение и публикация исключены, фактическое признание реализации остаётся непроверенным.

Ruling: добавить только чистый генератор для будущего боевого заказа — безопасная техническая часть не требует менять старые чеки или рабочую конфигурацию — цена ошибки: дополнительные требования придётся учесть при интеграции, генератор сам по себе не обеспечивает оплату.

Pre-flight: новый генератор не имеет общего изменяемого состояния с тестовым протоколом; согласия, авторизация и режим оплаты остаются обязанностью будущего вызывающего обработчика.

Ruling: сохранять ledger в docs — Bash-помощник sdd-workspace уже установлен как неработающий в этой Windows-среде в предыдущей задаче; не повторять неудачный запуск — цена ошибки: ручное ведение журнала вместо автоматического.

Baseline: `npm run test:offline` → 3462/3462, 0 failures.

Preparation task: complete. New tests RED against absent implementation/stub, then GREEN. Initial targeted14/14; whole suite3469/3469.

Final review: fresh read-only `/root/review_access_receipts`, gpt-6.2-astra high. No Critical; Important: C1 control validation; accounting timing versus activation; duplicate exact offer drafts. One fix pass:

- C1 validation: test `rejects C1 control characters inside a saved receipt name` RED (Missing expected exception) → GREEN after rejecting127..159. Final targeted15/15; whole suite3470/3470.
- Accounting timing: draft now distinguishes receipt of confirmed money from potentially delayed access grant. Applicability remains conditional on actual accounting records; no operational accounting assertion added. Prose reviewed directly, not tested with source-grep assertions.
- Single text: only `docs/ROBOKASSA_ACCESS_RECEIPTS.md` contains current proposed clauses; obsolete variants removed from spec.
- Completion boxes maintained with task status; no deferred minor.

Final: Ruling: integration behaviors set aside by reviewer remain outside this preparation — no production caller exists, so recurring, duplicate callback handling, historical order reopening, fiscal-status delivery and document publication cannot be claimed verified here — price of error: premature launch could double-charge or misreport receipts, therefore no merge/deploy or payment enablement.

Additional verification: app typecheck does not cover server shared modules. Direct compilation together with Node tests could not run (`TS2688`: repository has no `@types/node`); no dependency added. Compiling the helper alone exposed `TS2339` (`Array.from` inferred unknown after runtime array narrowing). Fixed by a local explicitly typed name after the runtime string guard; standalone strict compilation is GREEN. Runtime Node tests remain covered by `tsx` and the full suite.

Final: app typecheck passed; lint0 errors/18 existing warnings. Application build with offline public placeholders passed; new helper is intentionally not an application bundle dependency. Canonical offer/hashes, historical receipts and payment switch unchanged.

Final review scope rulings: accounting applicability and real register entries are not established by this preparation; no additional mandatory letter to FNS or accountant consultation has been invented. The outstanding condition is factual compatibility with the actual accounting method, not permission to skip it because the owner keeps accounts herself. Consumer-refund/legal wording remains proposed, not a complete legal opinion.
