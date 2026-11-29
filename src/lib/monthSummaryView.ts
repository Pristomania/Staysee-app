/** «Итоги месяца» on the screen, without the network: the meaning of the server's answers, the words, the layout. */

export type MonthAnswer =
  | { state: 'available' | 'running' | 'failed' | 'too_many' | 'refused' | 'done' | 'not_due' }
  | { state: 'wait'; nextAt: string }
  | { state: 'too_little'; needed: number };

// 'done' and 'not_due' belong to the report at the end of the free messages.
const PLAIN = ['available', 'running', 'failed', 'too_many', 'done', 'not_due'] as const;

/** Anything the screen does not know is «refused»: it never shows a summary as being made when nothing is. */
export function parseMonthAnswer(status: number, body: unknown): MonthAnswer {
  const row = body && typeof body === 'object' ? body as Record<string, unknown> : {};
  if (status === 200 || status === 202) {
    const plain = PLAIN.find((state) => state === row.state);
    if (plain) return { state: plain };
    if (row.state === 'wait' && typeof row.nextAt === 'string') return { state: 'wait', nextAt: row.nextAt };
    if (row.state === 'too_little' && typeof row.needed === 'number') return { state: 'too_little', needed: row.needed };
  }
  return { state: 'refused' };
}

export function monthNote(answer: MonthAnswer, timeZone?: string): { canStart: boolean; text: string | null } {
  switch (answer.state) {
    case 'available':
      return { canStart: true, text: null };
    case 'running':
      return { canStart: false, text: 'Готовлю итоги. Это занимает несколько минут, экран можно закрыть.' };
    case 'wait': {
      const day = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone }).format(new Date(answer.nextAt));
      return { canStart: false, text: `Следующие итоги можно сделать с ${day}.` };
    }
    case 'too_little':
      return { canStart: false, text: `Пока мало материала. Итоги появятся, когда за 30 дней в этой беседе наберётся хотя бы ${answer.needed} ваших сообщений.` };
    case 'failed':
      return { canStart: true, text: 'Не получилось сделать итоги. Попробуйте ещё раз.' };
    case 'too_many':
      return { canStart: false, text: 'Сегодня сделать итоги больше не получится. Попробуйте завтра.' };
    default:
      return { canStart: true, text: 'Сейчас не получается. Попробуйте позже.' };
  }
}

export interface SummaryBlock {
  kind: 'heading' | 'item' | 'text';
  parts: Array<{ text: string; bold: boolean }>;
}

/** The few marks the model writes: headings, list items and bold words. Nothing else is interpreted. */
export function summaryBlocks(content: string): SummaryBlock[] {
  return content.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const item = /^[-*•]\s+(.*)$/.exec(line);
    const body = heading?.[1] ?? item?.[1] ?? line;
    const parts = body.split('**').map((text, index) => ({ text, bold: index % 2 === 1 })).filter((part) => part.text);
    return { kind: heading ? 'heading' : item ? 'item' : 'text', parts };
  });
}
