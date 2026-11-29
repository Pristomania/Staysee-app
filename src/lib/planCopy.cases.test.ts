/**
 * Run: npx tsx src/lib/planCopy.cases.test.ts
 * The words the person reads about a plan: the label of a locked thing, the cards of the tariffs screen.
 */

import { PLANS } from './plans.ts';
import { betaDiscount, subscriptionConsent, SUBSCRIPTION_NOTE, LOCKED_LABEL, PACK_TITLE, PAYWALL_GO, PAYWALL_LATER, PAYMENT_STATUS_LINE, packPriceLine, packRows, priceLine, planRows, BETA_NOTE, VOICE_PACK_TITLE, voicePackPriceLine, voicePackRows } from './planCopy.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

// "Without extra words": exactly these.
assert(LOCKED_LABEL === 'Доступно после оплаты', LOCKED_LABEL);
assert(PAYWALL_GO === 'Перейти к оплате', PAYWALL_GO);
assert(PAYWALL_LATER === 'Позже', PAYWALL_LATER);

assert(priceLine(PLANS.free) === '0 ₽', priceLine(PLANS.free));
assert(priceLine(PLANS.basic) === '2 490 ₽ за 30 дней', priceLine(PLANS.basic));
assert(priceLine(PLANS.premium).replace(/\s/g, ' ') === '4 900 ₽ за 30 дней', priceLine(PLANS.premium));
// The beta discount (owner, 30.11.2026).
const deal = (id: 'basic' | 'premium') => JSON.stringify(betaDiscount(PLANS[id])).replace(/\u00a0/g, ' ');
assert(betaDiscount(PLANS.free) === null, 'no discount on the free plan');
assert(deal('basic') === JSON.stringify({ badge: '−30% на время беты', oldPrice: '3 550 ₽', after: 'После беты: 3 550 ₽' }), deal('basic'));
assert(deal('premium') === JSON.stringify({ badge: '−30% на время беты', oldPrice: '6 990 ₽', after: 'После беты: 6 990 ₽' }), deal('premium'));

const text = (id: 'free' | 'basic' | 'premium') => planRows(PLANS[id]).map((row) => `${row.included ? '+' : '-'} ${row.text}`);

// free: what it has is listed first, what it does not have is shown as locked, not hidden
const free = text('free');
assert(free[0] === '+ 30 сообщений, новые через 3 месяца после последнего', free[0]);
assert(free.includes('+ 1 беседа'), 'free: one conversation');
for (const locked of ['Сквозная память', 'Динамика бесед', 'Прикрепление файлов', 'Голосовой ввод']) {
  assert(free.includes(`- ${locked}`), `free: ${locked} is shown as locked`);
}

const basic = text('basic');
assert(basic[0] === '+ 300 сообщений на 30 дней', basic[0]);
assert(basic.includes('+ 3 беседы'), 'basic: three conversations');
for (const has of ['Сквозная память', 'Динамика бесед', 'Прикрепление файлов', 'Голосовой ввод: 60 минут распознавания в месяц']) {
  assert(basic.includes(`+ ${has}`), `basic: ${has}`);
}

const premium = text('premium');
assert(premium[0] === '+ 700 сообщений на 30 дней', premium[0]);
assert(premium.includes('+ 6 бесед'), 'premium: six conversations');
// The month summary is the premium plan's; the other cards show it closed.
assert(premium.includes('+ Итоги месяца') && basic.includes('- Итоги месяца') && free.includes('- Итоги месяца'), 'the month summary row');
// The minutes of voice are named; listening belongs to premium.
assert(premium.includes('+ Голосовой ввод и «Слушать»: 120 минут в месяц'), 'premium voice and listening');
// No message length on the cards (owner, 30.11.2026).
assert(![...free, ...text('basic'), ...text('premium')].some((row) => /знаков/.test(row)), 'no message length');

assert(/Оплата скоро/.test(PAYMENT_STATUS_LINE), PAYMENT_STATUS_LINE);

// The bought messages: what they cost, when they are spent, how long they live, for whom.
assert(PACK_TITLE === 'Докупить сообщения', PACK_TITLE);
assert(packPriceLine() === '990 ₽ за 100 сообщений', packPriceLine());
const pack = packRows();
assert(pack.includes('Тратятся после сообщений вашего тарифа'), 'pack: spent after the plan');
assert(pack.includes('Действуют 12 месяцев'), 'pack: twelve months');
assert(pack.includes('Подходят к любому тарифу, и к бесплатному'), 'pack: any plan');
assert(![PACK_TITLE, packPriceLine(), ...pack].some((line) => /\$|потол|себестоим/i.test(line)), 'pack: nothing about the hidden money');

assert(VOICE_PACK_TITLE === 'Докупить минуты голоса' && voicePackPriceLine() === '390 ₽ за 60 минут', voicePackPriceLine());
assert(voicePackRows().join() === 'Тратятся после минут вашего тарифа,Действуют 12 месяцев,Для тарифов с голосовым вводом', voicePackRows().join());
assert(/бета-тестирование/.test(BETA_NOTE) && /уже оплаченный период/.test(BETA_NOTE), BETA_NOTE);

// A paid plan is a subscription (owner, 30.11.2026).
assert(SUBSCRIPTION_NOTE === 'Подписка: списание каждые 30 дней, отключить можно в любой момент.', SUBSCRIPTION_NOTE);
const consent = subscriptionConsent(PLANS.basic).replace(/\u00a0/g, ' ');
assert(consent === 'Даю согласие на автоматические списания: 2 490 ₽ каждые 30 дней за тариф «Базовый» с банковской карты, которой плачу сейчас, пока не отключу подписку. Принимаю условия оферты.', consent);
let freeRefused = false;
try { subscriptionConsent(PLANS.free); } catch { freeRefused = true; }
assert(freeRefused, 'nothing to subscribe to on the free plan');

console.log('All planCopy cases passed.');
