import { PLANS, monthsPhrase, PACK, VOICE_PACK, type Plan } from './plans';
import { pluralMessages } from './messageCounter';

/** What stands on every closed thing. No extra words. */
export const LOCKED_LABEL = 'Доступно после оплаты';
export const PAYWALL_GO = 'Перейти к оплате';
export const PAYWALL_LATER = 'Позже';

/** Said on the tariffs (owner's decision of 29.11.2026). */
export const BETA_NOTE = 'Идёт бета-тестирование. После его окончания цены и объём ресурсов в тарифах могут измениться. Изменения не затрагивают уже оплаченный период и купленные пакеты.';

/** Until the payment service is connected the button of a paid plan cannot take money, and says so. */
export const PAYMENT_STATUS_LINE = 'Оплата скоро будет доступна.';

const group = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** "0 ₽", "2 490 ₽ / 30 дней". */
export function priceLine(plan: Plan): string {
  if (plan.priceRub === 0 || plan.periodDays === null) return '0 ₽';
  return `${group(plan.priceRub)} ₽ / ${plan.periodDays} дней`;
}

export interface BetaDiscount {
  /** "−30% на время беты" */
  badge: string;
  /** The price after the beta, shown crossed out. */
  oldPrice: string;
  after: string;
}

/** The beta discount of a plan, or null. No count of people and no dates (owner's decision of 30.11.2026). */
export function betaDiscount(plan: Plan): BetaDiscount | null {
  const after = plan.priceAfterBetaRub;
  if (!after || after <= plan.priceRub) return null;
  return {
    badge: `−${Math.round((1 - plan.priceRub / after) * 100)}% на время беты`,
    oldPrice: `${group(after)} ₽`,
    after: `После беты: ${group(after)} ₽`,
  };
}

export { SUBSCRIPTION_NOTE } from './planCards';

/**
 * What the person agrees to beside the payment button of a plan: a separate box, not ticked in advance, that says how
 * much, how often, for what and until when, with the offer. The checkout shows exactly this text.
 */
export function subscriptionConsent(plan: Plan): string {
  if (!plan.priceRub || plan.periodDays === null) throw new Error('no_subscription');
  return `Даю согласие на автоматические списания: ${group(plan.priceRub)} ₽ каждые ${plan.periodDays} дней за тариф «${plan.label}» с банковской карты, которой плачу сейчас, пока не отключу подписку. Принимаю условия оферты.`;
}

/** The card of the bought messages on the tariffs page. */
export const PACK_TITLE = 'Докупить сообщения';

/** "590 ₽ за 100 сообщений". */
export function packPriceLine(): string {
  return `${group(PACK.priceRub)} ₽ за ${PACK.messages} ${pluralMessages(PACK.messages)}`;
}

/** The card of the bought voice on the tariffs page. */
export const VOICE_PACK_TITLE = 'Докупить минуты голоса';

export function voicePackPriceLine(): string {
  return `${group(VOICE_PACK.priceRub)} ₽ за ${VOICE_PACK.seconds / 60} минут`;
}

export function voicePackRows(): string[] {
  return [
    'Голосовые минуты позволяют надиктовать текст вместо набора на клавиатуре. Отправка этого текста расходует сообщение отдельно. Сообщения в голосовой пакет не входят',
    'Тратятся после минут вашего тарифа',
    `Действуют ${monthsPhrase(VOICE_PACK.validMonths)}`,
    'Для тарифов с голосовым вводом',
    `На тарифе «${PLANS.premium.label}» тратятся и на диктовку, и на прослушивание ответов`,
  ];
}

/** What the person should know before buying: when they are spent, how long they live, for whom. */
export function packRows(): string[] {
  return [
    'Тратятся после сообщений вашего тарифа',
    `Действуют ${monthsPhrase(PACK.validMonths)}`,
    'Подходят к любому тарифу, и к тарифу «Знакомство»',
  ];
}
