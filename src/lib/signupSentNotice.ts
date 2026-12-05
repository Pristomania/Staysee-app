/**
 * The step after «Создать пространство»: the sign-in screen with a clear «Проверьте почту» card and the address filled in.
 *
 * Before, the person stayed on the filled registration form: the button went grey, the captcha was cleared and a line of small text
 * about the sent letter stood among the fields (acceptance 05.12.2026: "it looked as if nothing had happened"). Now the registration hands
 * this note to the sign-in screen and goes there.
 *
 * Kept in the tab's own storage so that a phone which reloads the page while the person reads the letter still shows the card. It holds
 * only the address (typed by the person on this device) and the sentence about a delay; never a password. It is forgotten as soon as
 * somebody is signed in, when the person starts a new registration, and after 12 hours at the latest.
 */

const STORAGE_KEY = 'staysee:signup-sent-notice:v1';
export const SIGNUP_SENT_TTL_MS = 12 * 60 * 60 * 1000;

type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface SignupSentNotice {
  email: string;
  /** The ready sentence about a delayed letter (lib/authMailDelay.ts), or '' when the letter goes out at once. */
  delay: string;
}

function tabStorage(): StoragePort | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

const validEmail = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 254 && /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(value);

export function rememberSignupSentNotice(notice: SignupSentNotice, storage: StoragePort | null = tabStorage(), now: number = Date.now()): void {
  if (!validEmail(notice.email) || typeof notice.delay !== 'string' || notice.delay.length > 400) return;
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify({ email: notice.email, delay: notice.delay, at: now }));
  } catch {
    // The card is a courtesy: without it the person is still on the sign-in screen.
  }
}

/** The note waiting for the sign-in screen, without using it up (a screen may read it twice while it is built). */
export function peekSignupSentNotice(storage: StoragePort | null = tabStorage(), now: number = Date.now()): SignupSentNotice | null {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Record<string, unknown>;
    const fresh = Number.isSafeInteger(value.at) && (value.at as number) <= now && now - (value.at as number) <= SIGNUP_SENT_TTL_MS;
    if (!value || Object.keys(value).sort().join(',') !== 'at,delay,email' || !fresh || !validEmail(value.email) || typeof value.delay !== 'string' || value.delay.length > 400) {
      storage?.removeItem(STORAGE_KEY);
      return null;
    }
    return { email: value.email, delay: value.delay };
  } catch {
    return null;
  }
}

export function forgetSignupSentNotice(storage: StoragePort | null = tabStorage()): void {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

/** What the card says: a title and short lines. The next step is named, because the letter is what the person must do next. */
export function signupSentCopy(notice: SignupSentNotice): { title: string; lines: string[] } {
  const next = 'нажмите «Подтвердить почту». Потом войдите здесь: адрес уже подставлен, останется ввести пароль.';
  if (notice.delay) {
    return {
      title: 'Проверьте почту',
      lines: [`Письмо для подтверждения отправим на ${notice.email}.`, notice.delay, `Когда оно придёт, откройте его и ${next}`],
    };
  }
  return {
    title: 'Проверьте почту',
    lines: [`Мы отправили письмо на ${notice.email}.`, `Откройте его и ${next}`, 'Письма нет? Загляните в папку «Спам».'],
  };
}
