import { PASSWORD_MIN_LENGTH } from './passwordRules';
import { ROOM_COPY } from './roomCopy';

const AUTH_REQUEST_TIMEOUT_MS = 25_000;

/** Reject if Supabase Auth does not respond (stuck spinner on forms). */
export function withAuthTimeout<T>(promise: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error('auth_timeout'));
    }, AUTH_REQUEST_TIMEOUT_MS);
    promise
      .then((value) => {
        window.clearTimeout(timer);
        resolve(value);
      })
      .catch((err) => {
        window.clearTimeout(timer);
        reject(err);
      });
  });
}

/**
 * The service answers a second request for a letter to the same address within a minute with
 * «For security purposes, you can only request this after 45 seconds». The person sees the wait, in their own words.
 */
function repeatRequestText(message: string): string | null {
  const seconds = /you can only request this after (\d{1,4}) seconds?/i.exec(message)?.[1];
  return seconds ? `Письмо уже отправлено, проверьте почту. Новое можно запросить через ${Number(seconds)} сек.` : null;
}

/** The letter could not be sent (the mail service refused or did not answer): nothing the person can fix, only try again later. */
const MAIL_NOT_SENT_TEXT = 'Не получилось отправить письмо. Попробуйте ещё раз чуть позже.';

/** User-facing text for sign-up errors. */
export function mapSignUpError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('signup_consents_required') || m.includes('signup_consents_invalid')) {
    return 'Обновите страницу и подтвердите обязательные согласия перед созданием комнаты.';
  }
  if (m.includes('signup_consents_unavailable')) return 'Регистрация временно недоступна. Попробуйте позже.';
  if (m.includes('database error saving new user')) return 'Не удалось создать комнату. Попробуйте позже.';

  if (message === 'auth_timeout') {
    return 'Сервер не ответил вовремя. Проверьте интернет и попробуйте снова.';
  }
  const repeat = repeatRequestText(message);
  if (repeat) return repeat;
  if (m.includes('rate limit') || m.includes('too many')) {
    return 'Слишком много попыток. Подождите несколько минут.';
  }
  if (m.includes('already registered') || m.includes('already been registered')) {
    return ROOM_COPY.roomExistsEmail;
  }
  if (m.includes('password') && (m.includes('weak') || m.includes('short'))) {
    return `Пароль слишком простой. Используйте не менее ${PASSWORD_MIN_LENGTH} символов.`;
  }
  if (m.includes('invalid') && m.includes('email')) {
    return 'Некорректный email. Проверьте опечатки.';
  }
  // The closed registration answers «Signups not allowed for this instance» (code signup_disabled); with the e-mail way switched
  // off it is «Email signups are disabled». The old check wanted both «signup» and «disabled» and missed the first one, so the
  // person was told to try another e-mail (acceptance 05.12.2026).
  if (m.includes('signups not allowed') || m.includes('signup_disabled') || (m.includes('signup') && m.includes('disabled'))) {
    return 'Регистрация сейчас закрыта.';
  }
  if (m.includes('captcha')) {
    return 'Не удалось подтвердить проверку «Я не робот». Пройдите её ещё раз.';
  }
  if (m.includes('error sending') || m.includes('smtp')) {
    return MAIL_NOT_SENT_TEXT;
  }

  return 'Не получилось создать комнату. Попробуйте другой email или войдите, если уже регистрировались.';
}

/** User-facing text for errors of the letter that resets a password. Nothing here names a provider or a setting. */
export function mapResetPasswordError(message: string): string {
  const m = message.toLowerCase();

  const repeat = repeatRequestText(message);
  if (repeat) return repeat;
  if (m.includes('rate limit') || m.includes('too many')) {
    return 'Слишком много запросов. Подождите 5–10 минут и попробуйте снова.';
  }
  // Before the catch-all below: «Email address … is invalid» holds the word «mail» too and used to be taken for a sending failure.
  if (m.includes('invalid') && m.includes('email')) {
    return 'Некорректный email. Проверьте опечатки.';
  }
  if (m.includes('captcha')) {
    return 'Не удалось подтвердить проверку «Я не робот». Пройдите её ещё раз.';
  }

  // A failing mail service, a refused address of the site, an unknown answer: the person can do one thing, try again later.
  // The service's own English wording is not shown.
  return MAIL_NOT_SENT_TEXT;
}
