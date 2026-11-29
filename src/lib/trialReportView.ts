import type { MessageCounter } from './messageCounter';

type Counter = Pick<MessageCounter, 'unlimited' | 'available' | 'renewalDisabled'> | null;

/** A free person who has bought nothing and is counted: the only one the end of the free messages concerns. */
const onTrial = (tier: string, counter: Counter): counter is NonNullable<Counter> =>
  tier === 'free' && !!counter && !counter.unlimited && !counter.renewalDisabled;

/**
 * «Твои итоги и открытия» stands in the conversation when the free messages are out: nothing is left, and the person
 * has bought nothing. Whom it is really due to, the server decides (migration 125).
 */
export function showsTrialReport(tier: string, counter: Counter): boolean {
  return onTrial(tier, counter) && counter.available === 0;
}

/** The message about to be sent is the last free one. */
export function isLastFreeMessage(tier: string, counter: Counter): boolean {
  return onTrial(tier, counter) && counter.available === 1;
}

/**
 * Nothing more can be sent: the free messages are out, or the last one has just been sent and the counter has not been
 * read again yet. A payment changes the tier and everything opens.
 */
export function freeIsOver(tier: string, counter: Counter, lastSent: boolean): boolean {
  return showsTrialReport(tier, counter) || (lastSent && onTrial(tier, counter));
}

export const TRIAL_REPORT_COPY = {
  title: 'Твои итоги и открытия',
  intro: 'Вот что Стэйси уже поняла о тебе',
  weekly: 'После подключения тарифа такая динамика будет доступна каждую неделю.',
  connect: 'Подключить тариф',
  making: 'Стэйси собирает твои итоги. Это займёт около минуты.',
  failed: 'Не получилось собрать итоги.',
  ended: 'Чтобы продолжить беседу, подключи тариф.',
  tariffs: 'Тарифы',
  closed: 'Сообщения закончились',
  again: 'Попробовать ещё раз',
} as const;
