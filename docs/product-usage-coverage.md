# Покрытие статистикой интерфейса

## Сверка 06.12.2026 (ветка реализации, сбор в проде не включён)

База реализации: main 6d10293d; итоговая сверка включает main c567f64f и новую навигацию PR #414. Текущий AST-инвентарь: 83 файла, 293 элемента, пять явных исключений (две аварийные кнопки App и три определения PIN-клавиатуры). Тест теперь отклоняет новые неразмеченные элементы, а не только неизвестные уже размеченные ID.

| Элемент | Экран | Смысл / источник | Результат / единица | Проверка |
|---|---|---|---|---|
| chat.send.click | chat | Кнопка отправки / клиент | клик / количество | definitions + current-coverage |
| ChatScreen.button.20 | chat | Историческая ошибочно подписанная метка | смысл не подтверждён; не склеивается с новым ID | definitions |

Статические определения: productUsageDefinitions.ts; DOM-тексты не читаются. Остальные операционные исходы, серверные количества и версия покрытия добавляются следующими этапами плана. Наличие аннотации не доказывает правильность её смысла или полноту доставки.

Уточнение по реализованному v2: отдельные смысловые ID у диктовки, остановки ответа, биометрического входа, входа по паролю, сохранения/отмены редактирования обзора, раскрытия старой памяти/области её использования и возврата из замка. Старые смешанные позиционные метки помечены историческими. Для PublicLegalLinks проверяются все варианты из реального PUBLIC_LEGAL_LINKS, включая referralRules; публичный экран правил принимается collector без открытия приватных экранов гостям.

Копирование собственного сообщения и ответа Стэйси различается статическим типом. Приглашение: ссылка/текст/передача системному меню, исходы без реферального кода или текста. Передача меню не считается доставкой. Известные отказы прослушивания по лимиту — blocked, не техническая ошибка. В браузере проверены реальные компоненты с подменёнными внешними clipboard/share API, без изменения системного буфера.

Enter в редакторе чата по текущему UX вставляет новую строку. Отдельной отправки Enter из textarea нет; семантическая попытка стоит в общем handleSend после проверок. Клавиатурная активация нативной кнопки не должна создавать дополнительную попытку. Полная регрессия этой клавиатурной активации в авторизованном чате отдельным браузерным сценарием в этом выпуске не выполнена; не объявлять её проверенной.

Реестр нативных кнопок/ссылок/select/checkbox/submit/summary. Источник — scripts/product-usage-inventory.mjs; подписи — статический productUsageControls, варианты — USAGE_VARIANTS; экранные сочетания — usageActionScreens и productUsageControlScreens. Не считывать названия из DOM. Новые компоненты требуют обновления каталога и экранной карты.

Исключения: CodePad (цифры кода никогда не собираются), две аварийные кнопки App.tsx до готовности авторизации, админка, ввод символов/паролей/черновиков, скролл/курсор. Пользовательские беседы/факты используют общий тип действия, без их названий/ID. Нули каталога означают «не зафиксировано», а не показанную всем кнопку; постоянно отключённые платёжные заглушки не входят в редкие действия. Группы в импортах задают допустимые экранные сочетания, условный показ зависит от тарифа/состояния.

Просмотры: только фактически смонтированный экран; закрытый доступ — отдельный access-gate. Покрытый aria-hidden/inert экран не считается открытым до раскрытия. app-lock учитывается отдельно, без цифр. Смена аккаунта отбрасывает очередь и запоздавшие результаты.

Результат отдельно измеряется у copy и серверных этапов; у остальных кнопок прочерк, не ложный успех/ошибка. Форма submit и изменение переключателя — отдельные логические действия, не число физических кликов. Повторы одной беседы/факта не различаются; статические выборы тем/документов/вкладок различаются allowlist-вариантами.


## src/App.tsx

После согласования с main: компактный ThemePicker использует тот же статический ID и варианты на welcome/main/profile. FreeEndPlate.button.1 — «Сообщения закончились · Посмотреть тарифы», chat/main. Новые отключённые состояния отправки повторяют ID отправки, но не собираются (disabled/aria-disabled); остановка ответа сохраняет прежний ID. Реестр ниже описывает исходные элементы до этих добавлений; AST-тест проверяет полный актуальный охват.

Исключено из сбора по причинам выше.

## src/components/ConfirmDeleteButton.tsx

| ID | Подпись | Тип |
|---|---|---|
| ConfirmDeleteButton.button.1 | Подтверждение удаления · Подтвердить удаление | button |
| ConfirmDeleteButton.button.2 | Подтверждение удаления · Отменить удаление | button |
| ConfirmDeleteButton.button.3 | Подтверждение удаления · Открыть подтверждение удаления | button |
| ConfirmDeleteButton.button.4 | Подтверждение удаления · Открыть подтверждение удаления | button |

## src/components/ConfirmedDelete.tsx

| ID | Подпись | Тип |
|---|---|---|
| ConfirmedDelete.button.1 | Удаление · Ещё раз | button |
| ConfirmedDelete.button.2 | Удаление · Отмена | button |
| ConfirmedDelete.button.3 | Удаление · Да, удалить | button |
| ConfirmedDelete.button.4 | Удаление · Начать удаление | button |

## src/components/ConversationAccessGate.tsx

| ID | Подпись | Тип |
|---|---|---|
| ConversationAccessGate.button.1 | Доступ к беседе · Посмотреть тарифы | button |
| ConversationAccessGate.button.2 | Доступ к беседе · Повторить проверку | button |
| ConversationAccessGate.button.3 | Доступ к беседе · К беседам | button |

## src/components/ConversationCrossMemoryToggle.tsx

| ID | Подпись | Тип |
|---|---|---|
| ConversationCrossMemoryToggle.button.1 | Память беседы · Учитывать сквозную память | button |

## src/components/ConversationHubNav.tsx

| ID | Подпись | Тип |
|---|---|---|
| ConversationHubNav.button.1 | Разделы беседы · Перейти в раздел беседы | button |
| ↳ варианты | chat — Беседа; memory — Память; dynamics — Динамика; notes — Заметки | allowlist |

## src/components/ConversationOrderControls.tsx

| ID | Подпись | Тип |
|---|---|---|
| ConversationOrderControls.button.1 | Порядок бесед · Переместить беседу на одну позицию вверх | button |
| ConversationOrderControls.button.2 | Порядок бесед · Переместить беседу на одну позицию вниз | button |
| ConversationOrderControls.button.3 | Порядок бесед · Готово | button |

## src/components/ConversationScopePicker.tsx

| ID | Подпись | Тип |
|---|---|---|
| ConversationScopePicker.button.1 | Выбор беседы · Беседа | button |
| ConversationScopePicker.button.2 | Выбор беседы · Выбрать беседу | button |

## src/components/CrossMemoryToggle.tsx

| ID | Подпись | Тип |
|---|---|---|
| CrossMemoryToggle.button.1 | Сквозная память · Переключить сквозную память | button |

## src/components/DeleteChoices.tsx

| ID | Подпись | Тип |
|---|---|---|
| DeleteChoices.button.1 | Удаление данных · Удалить после скачивания | button |
| DeleteChoices.button.2 | Удаление данных · Скачать ещё раз | button |
| DeleteChoices.button.3 | Удаление данных · Не удалять | button |
| DeleteChoices.button.4 | Удаление данных · Скачать данные перед удалением | button |
| DeleteChoices.button.5 | Удаление данных · Удалить без скачивания | button |
| DeleteChoices.button.6 | Удаление данных · Отмена | button |

## src/components/DeleteRoomSection.tsx

| ID | Подпись | Тип |
|---|---|---|
| DeleteRoomSection.button.1 | Удаление комнаты · Удалить комнату | button |
| DeleteRoomSection.form.2 | Удаление комнаты · Подтвердить удаление комнаты | form |
| DeleteRoomSection.button.3 | Удаление комнаты · Скачать данные комнаты | button |
| DeleteRoomSection.button.4 | Удаление комнаты · Отмена удаления комнаты | button |
| DeleteRoomSection.button.5 | Удаление комнаты · Удалить комнату | button |

## src/components/EmergencyHelpButton.tsx

| ID | Подпись | Тип |
|---|---|---|
| EmergencyHelpButton.button.1 | Экстренная помощь · Открыть экстренную помощь | button |
| EmergencyHelpButton.button.2 | Экстренная помощь · Закрыть экстренную помощь | button |
| EmergencyHelpButton.button.3 | Экстренная помощь · Закрыть экстренную помощь | button |

## src/components/EmergencyHelpContacts.tsx

| ID | Подпись | Тип |
|---|---|---|
| EmergencyHelpContacts.a.1 | Контакты помощи · Открыть контакт экстренной помощи | a |

## src/components/LockedBadge.tsx

| ID | Подпись | Тип |
|---|---|---|
| LockedBadge.button.1 | Закрытая функция · Проверить доступ / посмотреть тарифы | button |

## src/components/LockedPanels.tsx

| ID | Подпись | Тип |
|---|---|---|
| LockedPanels.button.1 | Закрытые разделы · Сквозная память. Доступно после оплаты | button |

## src/components/LowMessagesNotice.tsx

| ID | Подпись | Тип |
|---|---|---|
| LowMessagesNotice.button.1 | Сообщения заканчиваются · Тарифы | button |

## src/components/MemoryV3ItemList.tsx

| ID | Подпись | Тип |
|---|---|---|
| MemoryV3ItemList.button.1 | Факты памяти · Чувствительная запись — показать | button |
| MemoryV3ItemList.button.2 | Факты памяти · Показать ещё | button |

## src/components/MonthSummarySection.tsx

| ID | Подпись | Тип |
|---|---|---|
| MonthSummarySection.button.1 | Итоги месяца · Сделать итоги месяца | button |
| MonthSummarySection.button.2 | Итоги месяца · Итоги от | button |

## src/components/PlanVerificationNotice.tsx

| ID | Подпись | Тип |
|---|---|---|
| PlanVerificationNotice.button.1 | Проверка тарифа · Повторить проверку | button |

## src/components/ThemePicker.tsx

| ID | Подпись | Тип |
|---|---|---|
| ThemePicker.button.1 | Тема оформления · Выбрать оформление | button |
| ↳ варианты | deep — Ночь; light — Тишина; mist — Туман | allowlist |

## src/components/TrialReportCard.tsx

| ID | Подпись | Тип |
|---|---|---|
| TrialReportCard.button.1 | Итоги знакомства · Перейти к тарифам | button |
| TrialReportCard.button.2 | Итоги знакомства · Повторить итоги знакомства | button |

## src/components/UpdateNotice.tsx

| ID | Подпись | Тип |
|---|---|---|
| UpdateNotice.button.1 | Обновление приложения · Обновить приложение | button |

## src/components/appLock/AppLockGate.tsx

| ID | Подпись | Тип |
|---|---|---|
| AppLockGate.button.1 | Блокировка приложения · Забыли код? Войти с паролем | button |
| AppLockGate.button.2 | Блокировка приложения · Пропустить | button |

## src/components/appLock/AppLockSection.tsx

| ID | Подпись | Тип |
|---|---|---|
| AppLockSection.button.1 | Настройка блокировки · Код на вход | button |
| AppLockSection.button.2 | Настройка блокировки · Сменить код | button |
| AppLockSection.button.3 | Настройка блокировки · Выключить код | button |

## src/components/appLock/CodePad.tsx

Исключено из сбора по причинам выше.

## src/components/chat/ImagesConsentCard.tsx

| ID | Подпись | Тип |
|---|---|---|
| ImagesConsentCard.button.1 | Согласие на картинки · Дать согласие на обработку картинок | button |
| ImagesConsentCard.button.2 | Согласие на картинки · Не прикреплять картинку | button |

## src/components/chat/ListenButton.tsx

| ID | Подпись | Тип |
|---|---|---|
| ListenButton.button.1 | Озвучка · Слушать / остановить озвучку | button |

## src/components/chat/MessageFeedback.tsx

| ID | Подпись | Тип |
|---|---|---|
| MessageFeedback.button.1 | Оценка ответа · Ответ подошёл | button |
| MessageFeedback.button.2 | Оценка ответа · Ответ не подошёл | button |
| MessageFeedback.button.3 | Оценка ответа · Написать отзыв | button |
| MessageFeedback.button.4 | Оценка ответа · Отправить отзыв | button |
| MessageFeedback.button.5 | Оценка ответа · Закрыть отзыв | button |

## src/components/chat/ShortMessageNotice.tsx

| ID | Подпись | Тип |
|---|---|---|
| ShortMessageNotice.button.1 | Сокращение сообщения · Дописать | button |
| ShortMessageNotice.button.2 | Сокращение сообщения · Отправить | button |
| ShortMessageNotice.input.3 | Сокращение сообщения · Больше не напоминать | input |

## src/components/chat/SupportReport.tsx

| ID | Подпись | Тип |
|---|---|---|
| SupportReport.button.1 | Сообщение поддержке · Сообщить в поддержку | button |

## src/components/chat/VoiceDictationBar.tsx

| ID | Подпись | Тип |
|---|---|---|
| VoiceDictationBar.button.1 | Диктовка · Остановить голосовой ввод | button |

## src/components/chat/VoiceDownloadConsent.tsx

| ID | Подпись | Тип |
|---|---|---|
| VoiceDownloadConsent.button.1 | Голосовой модуль · Скачать голосовой пакет | button |
| VoiceDownloadConsent.button.2 | Голосовой модуль · Отказаться от загрузки голосового пакета | button |

## src/components/chat/VoiceMinutesNotice.tsx

| ID | Подпись | Тип |
|---|---|---|
| VoiceMinutesNotice.button.1 | Голосовые минуты · Докупить минуты | button |
| VoiceMinutesNotice.button.2 | Голосовые минуты · Позже | button |

## src/components/chat/VoicePreparingBar.tsx

| ID | Подпись | Тип |
|---|---|---|
| VoicePreparingBar.button.1 | Подготовка голоса · Отменить загрузку голосового пакета | button |

## src/components/layout/screenUi.tsx

| ID | Подпись | Тип |
|---|---|---|
| screenUi.button.1 | Навигация · ← | button |

## src/components/legal/PublicLegalLinks.tsx

| ID | Подпись | Тип |
|---|---|---|
| PublicLegalLinks.a.1 | Документы · Открыть документ | a |
| ↳ варианты | terms — Оферта; policy — Политика данных; consent — Согласие; pricing — Тарифы; contacts — Контакты | allowlist |

## src/components/payments/PaymentOutcomeCard.tsx

| ID | Подпись | Тип |
|---|---|---|
| PaymentOutcomeCard.button.1 | Результат оплаты · Перейти к беседам | button |

## src/components/payments/PaymentTestPanel.tsx

| ID | Подпись | Тип |
|---|---|---|
| PaymentTestPanel.button.1 | Проверка оплаты · · ₽ тест без списания | button |
| PaymentTestPanel.summary.2 | Проверка оплаты · Раскрыть подробности | summary |
| PaymentTestPanel.button.2 | Проверка оплаты · Перейти к тестовой оплате | button |
| PaymentTestPanel.button.3 | Проверка оплаты · Восстановить переход к прежнему заказу | button |
| PaymentTestPanel.button.4 | Проверка оплаты · Проверить прежний заказ | button |

## src/components/payments/PurchaseReviewCard.tsx

| ID | Подпись | Тип |
|---|---|---|
| PurchaseReviewCard.button.1 | Условия покупки · Создать тестовый заказ | button |
| PurchaseReviewCard.button.2 | Условия покупки · Отмена | button |

## src/components/screens/ChatScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| ChatScreen.button.1 | Чат · ← | button |
| ChatScreen.button.2 | Чат · Открыть / закрыть поиск | button |
| ChatScreen.button.3 | Чат · Память беседы | button |
| ChatScreen.button.4 | Чат · Открыть динамику | button |
| ChatScreen.button.5 | Чат · Открыть заметки | button |
| ChatScreen.button.6 | Чат · Предыдущее совпадение | button |
| ChatScreen.button.7 | Чат · Следующее совпадение | button |
| ChatScreen.button.8 | Чат · Очистить поиск | button |
| ChatScreen.button.9 | Чат · Понятно | button |
| ChatScreen.button.10 | Чат · Закрыть подсказки | button |
| ChatScreen.button.11 | Чат · Выбрать подсказку начала сообщения | button |
| ChatScreen.button.12 | Чат · Не знаю, с чего начать | button |
| ChatScreen.button.13 | Чат · Убрать картинку | button |
| ChatScreen.button.14 | Чат · Прикрепить файл | button |
| ChatScreen.button.15 | Чат · Начать голосовой ввод | button |
| ChatScreen.button.16 | Чат · Остановить ответ | button |
| ChatScreen.button.17 | Чат · Отправить | button |
| ChatScreen.button.18 | Чат · Скрыть предложение сохранить | button |
| ChatScreen.button.19 | Чат · Открыть память | button |
| ChatScreen.button.20 | Чат · Записать заметку | button |
| ChatScreen.button.21 | Чат · Не сейчас | button |

## src/components/screens/ConversationDynamicsScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| ConversationDynamicsScreen.button.1 | Динамика · Раскрыть запись динамики | button |
| ConversationDynamicsScreen.button.2 | Динамика · Раскрыть раздел динамики | button |
| ConversationDynamicsScreen.button.3 | Динамика · Сохранить изменение записи | button |
| ConversationDynamicsScreen.button.4 | Динамика · Отменить изменение записи | button |
| ConversationDynamicsScreen.button.5 | Динамика · Редактировать запись | button |
| ConversationDynamicsScreen.button.6 | Динамика · Оглянуться за неделю | button |

## src/components/screens/ConversationGuideScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| ConversationGuideScreen.button.1 | Как начать беседу · К ситуациям | button |
| manual.guide.copy | Скопировать | button |
| manual.guide.conversations | К беседам | button |
| ConversationGuideScreen.button.4 | Как начать беседу · К темам | button |
| manual.guide.example | Открыть пример | button |
| manual.guide.example | Открыть пример | button |
| manual.guide.topic | Открыть тему | button |
| manual.guide.example | Открыть пример | button |
| ConversationGuideScreen.button.9 | Как начать беседу · ← Предыдущая тема | button |
| ConversationGuideScreen.button.10 | Как начать беседу · Следующая тема → | button |

## src/components/screens/ConversationNotesScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| ConversationNotesScreen.button.1 | Заметки · Сохранить заметку | button |
| ConversationNotesScreen.button.2 | Заметки · Отменить редактирование | button |
| ConversationNotesScreen.button.3 | Заметки · Редактировать заметку | button |
| ConversationNotesScreen.button.4 | Заметки · Закрыть создание заметки | button |
| ConversationNotesScreen.button.5 | Заметки · Закрыть создание заметки | button |
| ConversationNotesScreen.button.6 | Заметки · Выбрать вид заметки | button |
| ↳ варианты | insight — Открытие; tension — Напряжение | allowlist |
| ConversationNotesScreen.button.7 | Заметки · Сохранить новую заметку | button |
| ConversationNotesScreen.button.8 | Заметки · Создать заметку | button |
| ConversationNotesScreen.button.9 | Заметки · Переключить вид заметок | button |
| ↳ варианты | insight — Открытия; tension — Напряжения | allowlist |
| ConversationNotesScreen.button.10 | Заметки · Записать открытие | button |
| ConversationNotesScreen.button.11 | Заметки · Записать напряжение | button |

## src/components/screens/GreetingScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| GreetingScreen.button.1 | Знакомство · ← | button |
| GreetingScreen.button.2 | Знакомство · Продолжить | button |

## src/components/screens/LoginScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| LoginScreen.button.1 | Вход · Назад | button |
| LoginScreen.form.2 | Вход · Отправить форму входа | form |
| LoginScreen.button.3 | Вход · Показать / скрыть пароль | button |
| LoginScreen.button.4 | Вход · Восстановить пароль | button |
| LoginScreen.button.5 | Вход · Войти | button |
| LoginScreen.button.6 | Вход · Создать своё пространство | button |

## src/components/screens/MainScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| MainScreen.button.1 | Беседы · Контекст | button |
| MainScreen.button.2 | Беседы · Обновить список | button |
| MainScreen.button.3 | Беседы · Посмотреть тарифы | button |
| MainScreen.button.4 | Беседы · Начать беседу | button |
| MainScreen.button.5 | Беседы · Открыть беседу | button |
| MainScreen.button.6 | Беседы · Меню беседы | button |
| MainScreen.button.7 | Беседы · Переименовать | button |
| MainScreen.button.8 | Беседы · Скачать | button |
| MainScreen.button.9 | Беседы · Изменить порядок | button |
| MainScreen.button.10 | Беседы · Удалить | button |
| MainScreen.button.11 | Беседы · Новая беседа | button |
| MainScreen.button.12 | Беседы · Отмена | button |
| MainScreen.button.13 | Беседы · Сохранить | button |

## src/components/screens/MemoryScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| MemoryScreen.button.1 | Память · Добавить | button |
| MemoryScreen.button.2 | Память · Отмена | button |
| MemoryScreen.button.3 | Память · Выбрать раздел нового факта | button |
| MemoryScreen.button.4 | Память · · | button |
| MemoryScreen.button.5 | Память · Сохранить | button |
| MemoryScreen.button.6 | Память · Отмена | button |
| MemoryScreen.button.7 | Память · Изменить | button |
| MemoryScreen.button.8 | Память · Скачать мои данные | button |
| MemoryScreen.button.9 | Память · PDF | button |
| MemoryScreen.button.10 | Память · JSON | button |
| MemoryScreen.button.11 | Память · Отмена | button |
| MemoryScreen.summary.12 | Память · Обо мне | summary |
| MemoryScreen.summary.13 | Память · Старая память беседы | summary |
| MemoryScreen.summary.14 | Память · Старая сквозная память | summary |
| MemoryScreen.button.12 | Память · Сохранить | button |
| MemoryScreen.button.13 | Память · Отмена | button |
| MemoryScreen.button.14 | Память · Добавить в сквозную память | button |
| MemoryScreen.button.15 | Память · Устаревшие записи · | button |
| MemoryScreen.button.16 | Память · Сохранить факт | button |
| MemoryScreen.button.17 | Память · Отменить редактирование факта | button |
| MemoryScreen.button.18 | Память · Редактировать факт | button |

## src/components/screens/PrivacyScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| PrivacyScreen.button.1 | Приватность · Отмена | button |
| PrivacyScreen.button.2 | Приватность · Да, удалить | button |
| PrivacyScreen.button.3 | Приватность · Начать удаление | button |
| PrivacyScreen.button.4 | Приватность · Открыть документ | button |
| ↳ варианты | terms — Оферта; policy — Политика данных; consent — Согласие; disclaimer — Дисклеймер | allowlist |
| PrivacyScreen.a.5 | Приватность · Открыть сведения об источнике | a |

## src/components/screens/ProfileScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| ProfileScreen.button.1 | Контекст · Открыть пункт кабинета | button |
| ↳ варианты | dynamics — Динамика бесед; notes — Записки; memory — Память бесед; guide — Как начать беседу; documents — Документы; terms — Оферта; privacy — Конфиденциальность; policy — Политика данных; consent — Согласие; disclaimer — Дисклеймер | allowlist |
| ProfileScreen.button.2 | Контекст · Тарифы | button |
| ProfileScreen.button.3 | Контекст · Выйти из комнаты | button |

## src/components/screens/RegisterScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| RegisterScreen.button.1 | Регистрация · ← | button |
| RegisterScreen.form.2 | Регистрация · Я принимаю публичную оферту и ознакомлен(а) с политикой обработки персональных данных . Да | form |
| RegisterScreen.button.3 | Регистрация · Показать / скрыть пароль | button |
| RegisterScreen.button.4 | Регистрация · Показать / скрыть повтор пароля | button |
| RegisterScreen.input.5 | Регистрация · Подтвердить возраст 18+ | input |
| RegisterScreen.input.6 | Регистрация · Я принимаю публичную оферту и ознакомлен(а) с политикой обработки персональных данных . | input |
| RegisterScreen.input.7 | Регистрация · Даю согласие на обработку персональных данных , в том числе сведений о моём психологическо | input |
| RegisterScreen.button.8 | Регистрация · Создать комнату | button |
| RegisterScreen.button.9 | Регистрация · Войти | button |

## src/components/screens/ResetPasswordScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| ResetPasswordScreen.button.1 | Восстановление · На экран входа | button |
| ResetPasswordScreen.form.2 | Восстановление · Отправить новый пароль | form |
| ResetPasswordScreen.button.3 | Восстановление · Показать / скрыть новый пароль | button |
| ResetPasswordScreen.button.4 | Восстановление · Сохранить пароль и войти | button |
| ResetPasswordScreen.button.5 | Восстановление · На экран входа | button |

## src/components/screens/TariffsScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| TariffsScreen.button.1 | Тарифы · Оплата скоро | button |
| TariffsScreen.button.2 | Тарифы · Оплата скоро | button |
| TariffsScreen.button.3 | Тарифы · Оплата скоро | button |

## src/components/screens/WelcomeScreen.tsx

| ID | Подпись | Тип |
|---|---|---|
| WelcomeScreen.button.1 | Начало · Войти | button |
| WelcomeScreen.button.2 | Начало · Создать комнату | button |

## src/context/PaywallContext.tsx

| ID | Подпись | Тип |
|---|---|---|
| PaywallContext.button.1 | Предложение тарифа · Посмотреть тарифы | button |
| PaywallContext.button.2 | Предложение тарифа · Пока не выбирать тариф | button |

Всего размечено 198 JSX-элементов в 54 файлах (с исключениями); статические варианты считаются отдельными действиями. Это не число всех нарисованных строк: пользовательские списки могут повторять один элемент много раз.
