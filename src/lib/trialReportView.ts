import type { MessageCounter } from './messageCounter';

/**
 * «Твои итоги и открытия» stands in the conversation when the free messages are out: nothing is left, and the person
 * has bought nothing. Whom it is really due to, the server decides (migration 125).
 */
export function showsTrialReport(tier: string, counter: Pick<MessageCounter, 'unlimited' | 'available' | 'renewalDisabled'> | null): boolean {
  return tier === 'free' && !!counter && !counter.unlimited && counter.available === 0 && !counter.renewalDisabled;
}

export const TRIAL_REPORT_COPY = {
  title: 'Твои итоги и открытия',
  intro: 'Вот что Стэйси уже поняла о тебе',
  weekly: 'После подключения тарифа такая динамика будет доступна каждую неделю.',
  connect: 'Подключить тариф',
  making: 'Стэйси собирает твои итоги. Это займёт около минуты.',
  failed: 'Не получилось собрать итоги.',
  again: 'Попробовать ещё раз',
} as const;
