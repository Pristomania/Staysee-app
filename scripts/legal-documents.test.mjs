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
  assert.ok(htmlSource.includes('1 234 ₽ | 83 | 14 дней'));
  assert.ok(htmlSource.includes('321 ₽ | 17 | 9 месяцев'));
  assert.match(htmlSource, /5\s678 ₽ \| 91 \| 21 дней/);
  assert.ok(!htmlSource.includes('{{'));
  assert.equal(expandLegalMarkdown('Без таблицы', plans, {}), 'Без таблицы');
});

it('hashes exactly the expanded offer the person reads, not its source template', () => {
  const docs = loadLegalDocs();
  const source = readFileSync(new URL('../docs/legal/ОФЕРТА-StaySee-2026-06-28.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const meta = JSON.parse(/export const OFFER_META = (\{[\s\S]*?\});/.exec(buildLegalFiles()['src/content/legal/offer.ts'])[1]);
  assert.equal(meta.sha256, createHash('sha256').update(docs.offer).digest('hex'));
  assert.notEqual(meta.sha256, createHash('sha256').update(source).digest('hex'));
  assert.match(docs.offer, /2\s490 ₽/);
  assert.match(docs.offer, /990 ₽/);
  assert.ok(docs.offer.includes('| Пакет голоса |'));
  assert.match(docs.offer, /сообщение до 2\s000 знаков/);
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
  assert.match(offer, /\*\*Редакция:\*\* 1\.6/);
  assert.match(offer, /\| Премиум \| 4 990 ₽ \| 700 \| 30 дней с подтверждения оплаты \| 6 бесед;/);
  assert.match(offer, /«Итоги месяца» по беседе, не чаще раза в 30 дней/);
  assert.match(offer, /голосовой ввод и озвучивание ответов «Слушать»: 120 минут в месяц на то и другое/);
  assert.match(offer, /За 24 часа можно отправить не более 200 сообщений на тарифе «Базовый», не более 1 000 на тарифе «Премиум» и не более 50 без действующего платного тарифа\./);
  assert.match(offer, /К одному сообщению можно прикрепить не более 3 картинок, за сутки не более 20\./);
  assert.match(offer, /повторно купить его или перейти на тариф дешевле нельзя/);
  assert.match(offer, /С тарифа «Базовый» можно перейти на тариф «Премиум»/);
  assert.match(offer, /использовано не более 3 \(трёх\) диалоговых пар/);
  assert.match(offer, /Диалоговая пара[^.]*одно сообщение Пользователя и ответ Сервиса на него/);
  assert.match(offer, /при использовании более 3 диалоговых пар/);
  assert.doesNotMatch(offer, /диалоговых сеансов/);
  assert.match(offer, /кризисной поддержки МЧС: \*\*\+7 \(495\) 989-50-50\*\*/);
  assert.match(offer, /\*\*112\*\* или \*\*103\*\*/);
  assert.doesNotMatch(offer, /2000-122/);
  // The free plan keeps saying that it has no dynamics: the report after the free messages stays a surprise.
  assert.match(offer, /\| Бесплатный \|[^\n]*динамика: недоступна/);
});

