import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import { expandLegalMarkdown, loadLegalDocs } from './lib/legal-documents.mjs';
import { buildLegalFiles } from './build-legal-content.mjs';

it('expands current tariff data in every marker, the premium plan too', () => {
  const plans = {
    free: {label: 'Free fixture', priceRub: 0, messages: 7, renewAfterIdleMonths: 2, maxConversations: 1},
    basic: {label: 'Basic fixture', priceRub: 1234, messages: 83, periodDays: 14, maxConversations: 2},
    premium: {label: 'Premium fixture', priceRub: 5678, messages: 91, periodDays: 21, maxConversations: 4},
  };
  const htmlSource = expandLegalMarkdown('{{PUBLIC_TARIFFS}}\n{{PUBLIC_TARIFFS}}', plans, {priceRub: 321, messages: 17, validMonths: 9});
  assert.equal(htmlSource.split('Basic fixture').length - 1, 2);
  assert.ok(htmlSource.includes('| 83 | 14 дней'));
  assert.ok(htmlSource.includes('| 17 | 9 месяцев'));
  assert.doesNotMatch(htmlSource, /₽/, 'the offer names no price');
  assert.ok(htmlSource.includes('| 91 | 21 дней'));
  assert.ok(!htmlSource.includes('{{'));
  assert.equal(expandLegalMarkdown('Без таблицы', plans, {}), 'Без таблицы');
});

it('hashes exactly the expanded offer the person reads, not its source template', () => {
  const docs = loadLegalDocs();
  const source = readFileSync(new URL('../docs/legal/ОФЕРТА-StaySee-2026-06-28.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const meta = JSON.parse(/export const OFFER_META = (\{[\s\S]*?\});/.exec(buildLegalFiles()['src/content/legal/offer.ts'])[1]);
  assert.equal(meta.sha256, createHash('sha256').update(docs.offer).digest('hex'));
  assert.notEqual(meta.sha256, createHash('sha256').update(source).digest('hex'));
  assert.doesNotMatch(docs.offer, /₽/);
  assert.ok(docs.offer.includes('| Пакет голоса |'));
  assert.doesNotMatch(docs.offer, /знаков/);
  assert.ok(docs.offer.includes('одна запись до 5 минут'));
});

it('uses the actual feature flags and renewal limits instead of promising disabled features', () => {
  const plans = {
    free: {label: 'Free', priceRub: 0, messages: 7, renewAfterIdleMonths: 8, maxConversations: 2, features: {}, voiceInput: 'none'},
    basic: {label: 'Basic', priceRub: 12, messages: 9, periodDays: 15, maxConversations: 1, features: {crossMemory: false, conversationDynamics: true, fileAttachments: false}, voiceInput: 'none'},
    premium: {label: 'Premium', priceRub: 13, messages: 10, periodDays: 15, maxConversations: 1, features: {}, voiceInput: 'none'},
  };
  const doc = expandLegalMarkdown('{{PUBLIC_TARIFFS}}\n{{FREE_RENEW_PERIOD}}\n{{FREE_ROOMS}}', plans, {priceRub: 3, messages: 5, validMonths: 7});
  assert.ok(doc.includes('сквозная память: недоступна'));
  assert.ok(doc.includes('вложения: недоступны'));
  assert.ok(doc.includes('8 месяцев'));
  assert.ok(doc.includes('2 беседы'));
  assert.ok(!doc.includes('{{'));
});

it('the offer says what the owner decided on 30.11.2026', () => {
  const offer = loadLegalDocs().offer.replace(/ /g, ' ');
  // 1.8 was published on 01.12.2026 as the draft of the recurring-payments kit; this text is another one and has its own number (03.12.2026).
  assert.match(offer, /\*\*Редакция:\*\* 1\.9/);
  assert.match(offer, /\| Стэйси тебя знает \| 700 \| 30 дней с подтверждения оплаты \| 6 бесед;/);
  // Owner, 30.11.2026: no prices and no daily limits in the offer; the prices change with ten days' notice.
  assert.doesNotMatch(offer, /₽|Стоимость \||За 24 часа|за сутки не более/);
  assert.match(offer, /изменять тарифы с уведомлением за 10 дней/);
  assert.match(offer, /«Итоги месяца» по беседе, не чаще раза в 30 дней/);
  assert.match(offer, /голосовой ввод и озвучивание ответов «Слушать»: 240 минут в месяц на то и другое/);
  assert.match(offer, /оформить его повторно нельзя/);
  assert.match(offer, /Чтобы перейти на тариф дешевле, нужно отключить подписку/);
  assert.match(offer, /С тарифа «Стэйси тебя помнит» можно перейти на тариф «Стэйси тебя знает»/);
  assert.match(offer, /использовано не более 3 \(трёх\) диалоговых пар/);
  assert.match(offer, /Диалоговая пара[^.]*одно сообщение Пользователя и ответ Сервиса на него/);
  // 02.12.2026 (the owner: the middle way): after the three days the refund is considered, minus the costs actually borne; it is never refused outright.
  assert.match(offer, /возврат за неиспользованную часть оплаченного срока[^.]*\./);
  assert.doesNotMatch(offer, /диалоговых сеансов/);
  assert.match(offer, /кризисной поддержки МЧС: \*\*\+7 \(495\) 989-50-50\*\*/);
  assert.match(offer, /\*\*112\*\* или \*\*103\*\*/);
  assert.doesNotMatch(offer, /2000-122/);
  // The free plan keeps saying that it has no dynamics: the report after the free messages stays a surprise.
  assert.match(offer, /\| Знакомство \|[^\n]*динамика: недоступна/);
});

it('the paid plans are a subscription with automatic charges, the packs are bought once (owner, 30.11.2026)', () => {
  const docs = loadLegalDocs();
  const offer = docs.offer.replace(/ /g, ' ');
  assert.doesNotMatch(offer, /Автоматическое списание денежных средств не производится/);
  assert.match(offer, /Платный тариф предоставляется по подписке с автоматическими списаниями/);
  assert.match(offer, /отдельной отметкой, не проставленной заранее/);
  assert.match(offer, /каждые 30 \(тридцать\) дней/);
  assert.match(offer, /отказаться от автоматических списаний[^.]*отключить подписку в Приложении или написать на \*\*Staysee_ai@mail\.ru\*\*/);
  assert.match(offer, /Если списание не прошло, следующий срок не начинается/);
  assert.match(offer, /Дополнительные пакеты сообщений и минут голоса покупаются разово/);
  assert.match(offer, /Новая цена подписки применяется к списаниям после окончания этого срока/);
  assert.match(offer, /Подписка на платный тариф оплачивается только банковской картой/);
  assert.match(offer, /в том числе при каждом автоматическом списании/);
  assert.match(offer, /списания за тариф «Стэйси тебя помнит» прекращаются/);
  assert.match(offer, /При удалении учётной записи подписка отключается/);
  // The consent and the policy name the data of the payments and the subscription; the card itself never reaches us.
  for (const doc of [docs.consent, docs.privacy]) {
    assert.match(doc, /согласии на автоматические списания|согласия на автоматические списания/);
    assert.match(doc, /банковской карты Оператор не получает/);
  }
  assert.match(docs.consent, /\*\*Редакция:\*\* 1\.10/);
  assert.match(docs.privacy, /\*\*Редакция:\*\* 1\.13/);
});

it('the offer and the policy say «in Russia» and name no provider; the named list stays in the consent (owner, 02.12.2026)', () => {
  const docs = loadLegalDocs();
  const names = /Cloud\.ru|Бегет|Облачные технологии|Foundation Models|Yandex|Яндекс|SmartCaptcha|Postbox|Object Storage|Supabase/;
  assert.doesNotMatch(docs.offer, names, 'the offer names no provider');
  assert.doesNotMatch(docs.privacy, names, 'the policy names no provider');
  // The law asks the consent to name who the processing is handed to; Robokassa is the payment page the person sees anyway.
  for (const provider of ['ООО «Бегет»', 'Cloud.ru', 'Yandex Cloud Postbox', 'SmartCaptcha', 'Object Storage', 'AI Studio', 'ООО «ВК»']) {
    assert.ok(docs.consent.includes(provider), `the consent names ${provider}`);
  }
  // 152-FZ art. 9 part 1: the consent is a separate document, not a clause of the offer.
  assert.match(docs.offer, /Согласие на обработку персональных данных[^.]*отдельным документом/);
  assert.doesNotMatch(docs.offer, /даёт согласие на следующую передачу/);
  // Consumer law (art. 16 of the law on consumer rights): no clause the courts would void outright (owner: the middle way, 02.12.2026).
  assert.doesNotMatch(docs.offer, /Несоблюдение претензионного порядка|не возвращается за неиспользованный период|Продолжение использования сервиса после публикации|по любым основаниям ограничена/);
  assert.match(docs.offer, /Исполнитель рассмотрит возврат за неиспользованную часть оплаченного срока/);
  assert.match(docs.privacy, /Лица, которым поручена обработка, перечислены в Согласии/);
  assert.match(docs.privacy, /\| Поставщик инфраструктуры \| Россия \|/);
  // 152-FZ art. 9 part 4 item 6 (the consent for special categories, art. 10 part 2 item 1): the name AND the address of everyone the processing is handed to.
  // Checked against the official pages on 02.12.2026: beget.com/ru/details, yandex.cloud/ru/about, the policy of Cloud.ru of 27.11.2026.
  assert.match(docs.consent, /ООО «Бегет»\*\* \(адрес: 195112, г\. Санкт-Петербург, пл\. Карла Фаберже, д\. 8Б, офис 726А\)/);
  assert.match(docs.consent, /ООО «Облачные технологии»\*\* \(Cloud\.ru, Foundation Models; адрес: 123100, г\. Москва, ул\. 2-я Звенигородская, д\. 28\)/);
  // Support is Staysee_ai@mail.ru, VKontakte and Telegram (owner, 02.12.2026); the mailbox is run by ООО «ВК» (help.mail.ru user agreement of 02.07.2026).
  assert.match(docs.consent, /ООО «ВК»\*\* \(адрес: 125167, г\. Москва, Ленинградский проспект, д\. 39, стр\. 79\)/);
  for (const doc of [docs.offer, docs.privacy, docs.consent]) assert.doesNotMatch(doc, /gmail/, 'no old support mailbox');
  assert.match(docs.privacy, /Staysee_ai@mail\.ru/);
  assert.match(docs.privacy, /vk\.com\/staysee_ai/);
  assert.match(docs.consent, /ООО «Яндекс\.Облако» \(адрес: 119021, г\. Москва, ул\. Льва Толстого, д\. 16, помещ\. 528\)/);
});
