# Product Usage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Общая статистика всех пользовательских разделов и кнопок во вкладке «Использование», без персональной истории.

**Execution status:** Local implementation and verification completed; see docs/product-usage-progress.md for evidence and review rulings. The original step checkboxes below are the planning baseline, not a release-completion declaration. Full-stack compatibility and live activation are still gated in docs/product-usage-release.md; no production deployment performed.

**Architecture:** Явный каталог событий, ограниченная очередь браузера, защищённый приём и атомарные суточные агрегаты. Только агрегаты и объединяемые эскизы уникальных пользователей; существующий admin-api выдаёт сводки.

**Tech Stack:** React/TypeScript, Supabase Edge Functions/PostgreSQL, существующие Node offline tests и DB tests. Без внешнего счётчика и новых сторонних зависимостей.

**Spec:** docs/superpowers/specs/2026-11-29-product-usage-design.md

## Global Constraints

- Только общая статистика; без user_id/email/IP/переписки/черновиков/названий бесед в аналитическом хранилище.
- До входа нет подсчёта уникальных людей. Вошедшие — оценка с пометкой «≈», не сумма дневных уникальных.
- Диапазон до 90 дней; границы суток Москва; хранение агрегатов 365 дней.
- Технические аккаунты исключены по умолчанию. Тариф/метка определяются сервером.
- Ошибка статистики не блокирует приложение, очередь не переживает смену аккаунта.
- Код другого агента и существующие untracked output/security audit files не трогать.
- Не менять боевую базу и не выкладывать без отдельного согласования.
- Перед кодом обновить origin/main и создать codex/product-usage-20261129 на актуальной основе: локальный main bb0dd596 устарел, текущая аудиторская ветка c1815f8 не годится как основа новой миграции.
- До включения подтвердить предложенные 365 дней хранения и защиту малых групп по темам/примерам; оценка уникальных не означает гарантированную анонимность.

## Review Focus

- Clipboard отказал: считаем ошибку, не успех; текст не попадает в транспорт.
- StrictMode, возврат назад, auth redirect: нет ложных дублей открытия экрана.
- Повтор batch/callback и конкуренция: счётчики не удваиваются и не теряются.
- Новый пользователь в той же вкладке: буфер прошлого пользователя удаляется.
- Нет данных или истёк вход администратора: не показывать выдуманные нули.

### Task 1: Каталог и карта покрытия

**Files:** Create src/lib/productUsage/catalog.ts, scripts/product-usage.cases.test.ts, docs/product-usage-coverage.md.

**Interfaces:** ProductUsageEvent — только screen/action/outcome и разрешённые статические идентификаторы. parseUsageEvent(input: unknown): ProductUsageEvent | null.

- [ ] Перечислить каждый экран/модальное окно/кнопку актуального приложения; указать event_id либо исключение с причиной. Отдельно отличить попытки от результатов и общие этапы от настоящей воронки.
- [ ] Написать тесты: неизвестный event, лишние/private поля, неизвестный guide id, корректные события, все публичные экраны.
- [ ] Запустить `node --import tsx --test scripts/product-usage.cases.test.ts`, убедиться в ожидаемом FAIL до реализации.
- [ ] Реализовать строгий каталог/валидатор; повторить тест до PASS.

### Task 2: Агрегаты и приём

**Files:** Create supabase/functions/_shared/productUsage.ts, productUsage.cases.test.ts, supabase/functions/product-usage/index.ts, tests/db/productUsage.dbtest.ts, migration с новым свободным номером.

**Interfaces:** Один bounded batch на приём. Сервер формирует измерения day/screen/action/outcome/tier/device/technical и статические guide ids. SQL запись атомарна и доступна service_role; идентификатор человека используется только до агрегации.

- [ ] Написать FAIL-тесты строгой валидации, anonymous/authenticated/invalid-token путей, лимита пакета и размера, серверного тарифа/метки, запрета логирования payload.
- [ ] Проверить реализацию объединяемого эскиза на фиксированных векторах: пустой, повтор одного человека, объединение одинаковых/пересекающихся наборов. HMAC-SHA256 v1, p=12, small-range correction, sparse/dense переход, атомарный register-max merge. Проверить ротацию ключа без ложного объединения и статистическую погрешность, не полагаясь только на собственную реализацию как оракул.
- [ ] Реализовать обработчик с лимитами, краткой дедупликацией batch_id и агрегатами. Ошибочный токен не превращать в anonymous событие.
- [ ] Добавить DB тесты запрета anon/authenticated, admin-only чтения, конкуренции и дедупликации, границ МСК, очистки 365 дней.
- [ ] Запустить чистые unit tests и DB tests в изолированной тестовой базе, без production. Если база недоступна, явно оставить DB verification незавершённой.

### Task 3: Клиент и покрытие приложения

**Files:** Create src/lib/productUsage/client.ts, src/components/ProductUsageObserver.tsx; Modify App.tsx и обработчики из coverage inventory; tests в scripts/product-usage-client.cases.test.ts и browser harness.

**Interfaces:** trackUsage(event: ProductUsageEvent): void — не бросает ошибки и не ждёт сети; lifecycle API сбрасывает очередь при смене сессии.

- [ ] Написать FAIL-тесты ограниченной очереди, offline/timeout, отсутствия localStorage/private data, выхода/смены аккаунта, повторов отправки.
- [ ] Реализовать клиент и наблюдатель экрана. Подключить каталог к каждому элементу из inventory, не использовать текст DOM/общий автоперехват кликов.
- [ ] Копирование: попытка, success только после clipboard promise, error при отказе; «К беседам» — отдельный переход. Не считать это отправкой сообщения.
- [ ] У остальных действий success только после подтверждённого результата; платежи только из идемпотентного серверного подтверждения. Не включать реальные платежи.
- [ ] Реализовать отдельный серверный путь агрегации: первые достижения через атомарные бизнес-маркеры; оплата через одноразовый переход payment_orders в applied. Тесты повторной доставки, paid_unfulfilled, удалённой и повторно созданной беседы, ошибки аналитики без отмены бизнес-операции.
- [ ] Проверить browser harness: StrictMode, назад, auth redirects, clipboard error, offline, телефон; сверить coverage inventory без пропусков.

### Task 4: Вкладка админки

**Files:** Create src/admin/sections/UsageSection.tsx, src/lib/productUsage/viewModels.ts; Modify AdminApp.tsx, adminTypes.ts, adminGuard.ts; add unit/browser/DB tests.

**Interfaces:** Новое allowlisted действие admin-api usage, параметры since/until/screen/tier/device/include_technical; ответ только агрегаты, без персональных строк.

- [ ] Написать FAIL-тесты диапазона до 90 дней, всех фильтров, технических аккаунтов по умолчанию, admin/password проверки, пустого/ошибочного ответа.
- [ ] Реализовать SQL read RPC и admin action, объединение эскизов по диапазону и фильтрам, фиксированные русские названия событий.
- [ ] Проверить source technical через account_labels.cost_class, receipt-time атрибуцию, отсутствие private полей в логах и подавление строк тем/примеров с оценкой менее 5 пользователей.
- [ ] Реализовать вкладку согласно эскизу спецификации; приблизительные уникальные подписать, этапы не выдавать за связанную воронку.
- [ ] Добавить пресеты дат, группировку день/неделя/месяц, таблицу по датам, сортировку каждого числового столбца ASC/DESC со стабильным tie-break, поиск по каталогу и топ-10/все. Unit tests: переход месяца/года и недели, неполный интервал, нулевые действующие действия, фильтры не сбрасываются при обновлении.
- [ ] Добавить сравнение равных периодов и доли с подписанными знаменателями. Тесты: предыдущий ноль → нет базы, текущий день → равный прошедший интервал, success/error одной операции, менее 20 завершений → мало данных, уникальные объединяются, а не суммируются.
- [ ] Реализовать CSV текущего отфильтрованного отчёта с метаданными периода/часового пояса/обновления. Тесты: подавленные малые группы не раскрываются экспортом, формулы CSV нейтрализованы, нет индивидуальных/private полей, сортировка совпадает с экраном.
- [ ] Проверить таблицу и состояния loading/empty/error/stale-auth на desktop и телефоне; повторить tests.

### Task 5: Полная проверка и подготовка выпуска

**Files:** Update coverage inventory, spec/plan checklist; отдельный отчёт о реализации и проверках в docs/.

- [ ] Сверить действующие документы о данных с фактическими полями аналитики; отметить необходимые согласования до включения.
- [ ] Запустить `npm run test:offline`, `npm run typecheck`, `npm run lint`, `npm run build`, targeted browser и изолированные DB tests. Не скрывать недоступные проверки.
- [ ] Проверить diff на секреты, свободный текст, случайные изменения, новые публичные RPC и конкурирующие миграции; сделать финальное ревью.
- [ ] Подготовить порядок выкладки: база/закрытые RPC → collector/admin → UI → smoke только технического аккаунта. Откат сборщика не должен затронуть чат/оплату.
- [ ] Отчитаться что реализовано/проверено/не проверено. Не заявлять наличие статистики в бою до отдельной выкладки.
