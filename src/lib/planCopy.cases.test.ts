/**
 * Run: npx tsx src/lib/planCopy.cases.test.ts
 * The words the person reads about a plan: the label of a locked thing, the cards of the tariffs screen.
 */

import { PLANS } from './plans.ts';
import { betaDiscount, subscriptionConsent, SUBSCRIPTION_NOTE, LOCKED_LABEL, PACK_TITLE, PAYWALL_GO, PAYWALL_LATER, PAYMENT_STATUS_LINE, packPriceLine, packRows, priceLine, BETA_NOTE, VOICE_PACK_TITLE, voicePackPriceLine, voicePackRows } from './planCopy.ts';
import { planCard } from '../../supabase/functions/_shared/planCards.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

// "Without extra words": exactly these.
assert(LOCKED_LABEL === 'Доступно после оплаты', LOCKED_LABEL);
// The button of the notice on everything closed by the plan is «Повысить» and takes to the tariffs (owner, 03.12.2026).
assert(PAYWALL_GO === 'Повысить', PAYWALL_GO);
assert(PAYWALL_LATER === 'Позже', PAYWALL_LATER);

assert(priceLine(PLANS.free) === '0 ₽', priceLine(PLANS.free));
assert(priceLine(PLANS.basic).replace(/\s/g, ' ') === '2 490 ₽ / 30 дней', priceLine(PLANS.basic));
assert(priceLine(PLANS.premium).replace(/\s/g, ' ') === '4 900 ₽ / 30 дней', priceLine(PLANS.premium));
// The beta discount (owner, 30.11.2026).
const deal = (id: 'basic' | 'premium') => JSON.stringify(betaDiscount(PLANS[id])).replace(/\u00a0/g, ' ');
assert(betaDiscount(PLANS.free) === null, 'no discount on the free plan');
assert(deal('basic') === JSON.stringify({ badge: '−30% на время беты', oldPrice: '3 550 ₽', after: 'После беты: 3 550 ₽' }), deal('basic'));
assert(deal('premium') === JSON.stringify({ badge: '−30% на время беты', oldPrice: '6 990 ₽', after: 'После беты: 6 990 ₽' }), deal('premium'));

// The cards (the owner's texts of 30.11.2026); the plans are named as the cards everywhere.
assert([PLANS.free.label, PLANS.basic.label, PLANS.premium.label].join() === 'Знакомство,Стэйси тебя помнит,Стэйси тебя знает', 'the names of the plans');
const spaced = (list: string[]) => list.map((line) => line.replace(/\u00a0/g, ' '));
const free = planCard('free');
const basic = planCard('basic');
const premium = planCard('premium');
assert([free, basic, premium].map((card) => card.title).join() === 'Знакомство,Стэйси тебя помнит,Стэйси тебя знает', 'the names of the cards');
assert([free, basic, premium].map((card) => card.value).join() === 'Для знакомства,Для поддержки,Для глубокого участия', 'what each is for');
assert(spaced(free.features).join() === 'Память текущей беседы,30 сообщений,1 беседа', free.features.join());
assert(free.excluded.join() === 'Память между беседами,Итоги недели и месяца,Изображения и документы,Диктовка и прослушивание,Приоритетный доступ', free.excluded.join());
assert(free.button === 'Попробовать Стэйси' && free.volume.length === 0, 'free: the button, no volume');
assert(free.footnote === 'Если покупок ещё не было, следующие 30 сообщений становятся доступны через 3 месяца после последнего сообщения.', String(free.footnote));
assert(planCard('free', { freeRenewable: false }).footnote === null, 'no promise to a person who has bought something');
assert(spaced(basic.volume).join() === '300 сообщений,3 беседы,30 изображений,10 документов,100 минут диктовки', basic.volume.join());
assert(basic.excluded.join() === 'Итоги месяца,Прослушивание ответов,Выбор голоса', basic.excluded.join());
assert(basic.button === 'Выбрать тариф' && premium.button === 'Выбрать Премиум', 'the buttons');
assert(basic.features[0] === 'Больше памяти внутри беседы' && basic.features[basic.features.length - 1] === 'Приоритетный доступ при высокой нагрузке', basic.features.join());
assert(spaced(premium.volume).join() === '700 сообщений,6 бесед,70 изображений,30 документов,240 минут на диктовку и прослушивание вместе', premium.volume.join());
assert(premium.excluded.length === 0, 'premium has everything');
for (const line of ['Максимум памяти внутри беседы', 'Помнит больше деталей продолжительного разговора', 'Итоги месяца: важные изменения и повторяющиеся темы', 'Можно слушать ответы Стэйси']) {
  assert(premium.features.includes(line), `premium: ${line}`);
}
// Only what is true: the minutes are one pool, a remembered fact can be looked at, removed or switched off (not edited),
// and a paid plan is a subscription.
const everything = [free, basic, premium].flatMap((card) => [...card.features, ...card.volume, ...card.excluded, card.footnote ?? '']).join(' ');
assert(!/минут[а-я]* прослушивания|изменить|Разовая оплата|списаний нет|знаков/.test(everything), everything);
assert(basic.footnote === SUBSCRIPTION_NOTE && premium.footnote === SUBSCRIPTION_NOTE, 'the subscription is said under both paid plans');
// What a card says it has or lacks follows the plan.
assert(!PLANS.basic.features.monthSummary && basic.excluded.includes('Итоги месяца') && PLANS.premium.features.monthSummary, 'the month summary is premium only');
assert(!PLANS.free.features.crossMemory && !free.features.some((line) => /между беседами/.test(line)), 'free promises no memory between conversations');

assert(/Оплата скоро/.test(PAYMENT_STATUS_LINE), PAYMENT_STATUS_LINE);

// The bought messages: what they cost, when they are spent, how long they live, for whom.
assert(PACK_TITLE === 'Докупить сообщения', PACK_TITLE);
assert(packPriceLine() === '990 ₽ за 100 сообщений', packPriceLine());
const pack = packRows();
assert(pack.includes('Тратятся после сообщений вашего тарифа'), 'pack: spent after the plan');
assert(pack.includes('Действуют 12 месяцев'), 'pack: twelve months');
assert(pack.includes('Подходят к любому тарифу, и к тарифу «Знакомство»'), 'pack: any plan');
assert(![PACK_TITLE, packPriceLine(), ...pack].some((line) => /\$|потол|себестоим/i.test(line)), 'pack: nothing about the hidden money');

assert(VOICE_PACK_TITLE === 'Докупить минуты голоса' && voicePackPriceLine() === '390 ₽ за 60 минут', voicePackPriceLine());
assert(voicePackRows().join() === 'Голосовые минуты позволяют надиктовать текст вместо набора на клавиатуре. Отправка этого текста расходует сообщение отдельно. Сообщения в голосовой пакет не входят,Тратятся после минут вашего тарифа,Действуют 12 месяцев,Для тарифов с голосовым вводом,На тарифе «Стэйси тебя знает» тратятся и на диктовку, и на прослушивание ответов', voicePackRows().join());
assert(/бета-тестирование/.test(BETA_NOTE) && /уже оплаченный период/.test(BETA_NOTE), BETA_NOTE);

// A paid plan is a subscription (owner, 30.11.2026).
assert(SUBSCRIPTION_NOTE === 'Формат: подписка, списание каждые 30 дней, отключить можно в любой момент.', SUBSCRIPTION_NOTE);
const consent = subscriptionConsent(PLANS.basic).replace(/\u00a0/g, ' ');
assert(consent === 'Даю согласие на автоматические списания: 2 490 ₽ каждые 30 дней за тариф «Стэйси тебя помнит» с банковской карты, которой плачу сейчас, пока не отключу подписку. Принимаю условия оферты.', consent);
let freeRefused = false;
try { subscriptionConsent(PLANS.free); } catch { freeRefused = true; }
assert(freeRefused, 'nothing to subscribe to on the free plan');

console.log('All planCopy cases passed.');
