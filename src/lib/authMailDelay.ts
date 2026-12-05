/**
 * "The letter will be late" for the screens after «register» and «forgot password».
 *
 * A sign-in letter over our sending limit waits in a queue (migration 175). The sign-in service still answers "sent", so the screen asks
 * the database one more thing: is anything waiting, and for about how many minutes (auth_email_delay_hint). The answer is the same for
 * everyone and holds no address, so it says nothing about any account.
 *
 * A failure of this question must never spoil registration or recovery: no answer is the same as "no delay".
 */

type RpcAnswer = PromiseLike<{ data: unknown; error: unknown }>;

/** 0 = no delay to tell about (or no answer). Otherwise the minutes the last waiting letter may wait. */
export async function fetchMailDelayMinutes(rpc: (name: 'auth_email_delay_hint') => RpcAnswer, timeoutMs = 2500): Promise<number> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await Promise.race([
      Promise.resolve(rpc('auth_email_delay_hint')),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    if (!answer || answer.error) return 0;
    const minutes = answer.data;
    return typeof minutes === 'number' && Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440 ? minutes : 0;
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

// Only 1 to 3 hours are ever said (from 3 hours on the notice speaks of «several hours»).
const hoursWord = (hours: number): string => (hours === 1 ? 'час' : 'часа');

/** One sentence: how late the letter will be. Minutes are rounded up, because "about" must not promise less than the queue needs. */
export function mailDelayClause(minutes: number): string {
  if (minutes <= 5) return 'Письмо придёт с небольшой задержкой — через несколько минут.';
  const rounded = Math.ceil(minutes / 5) * 5;
  if (rounded < 60) return `Письмо придёт с задержкой — примерно через ${rounded} минут.`;
  if (minutes < 180) {
    const hours = Math.ceil(minutes / 60);
    return `Письмо придёт с задержкой — примерно через ${hours} ${hoursWord(hours)}.`;
  }
  return 'Письмо придёт с большой задержкой — в течение нескольких часов.';
}

/** The whole notice for the screen. Empty when nothing is late. Asking again would only lengthen the queue, so the person is told not to. */
export function mailDelayNotice(minutes: number): string {
  if (!Number.isInteger(minutes) || minutes < 1) return '';
  return `Сейчас писем много. ${mailDelayClause(minutes)} Повторять запрос не нужно — оно придёт само.`;
}
