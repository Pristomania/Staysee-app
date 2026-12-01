/**
 * Guessing passwords (02.12.2026, the owner's rule): the gateway in front of the sign-in service asks the "I am not a robot" check after
 * 3 wrong passwords for an e-mail, and closes the e-mail for 15 minutes after 5 (deploy/smartcaptcha/gateway.mjs). These are the words
 * the person reads, and the way the app recognises the gateway's answers.
 */
export type SignInGuardKind = 'check_needed' | 'check_failed' | 'check_unavailable' | 'closed';

export const SIGN_IN_GUARD_COPY: Record<SignInGuardKind, string> = {
  check_needed: 'Было несколько неудачных попыток входа. Подтвердите, что вы человек, и нажмите «Войти» ещё раз.',
  check_failed: 'Проверка «Я не робот» не прошла. Попробуйте ещё раз.',
  check_unavailable: 'Проверка «Я не робот» сейчас недоступна. Попробуйте через несколько минут.',
  closed: 'Слишком много неудачных попыток. Для защиты вашей беседы вход с этим адресом закрыт на 15 минут. Можно подождать или восстановить пароль.',
};

/** Where the check cannot be shown (the page that deletes the room, the owner's panel): the same case, said as waiting. */
const WAIT_INSTEAD_OF_CHECK = 'Было несколько неудачных попыток. Для защиты подождите 15 минут и попробуйте ещё раз.';

const BY_CODE: Record<string, SignInGuardKind> = {
  captcha_required: 'check_needed',
  captcha_failed: 'check_failed',
  captcha_unavailable: 'check_unavailable',
  too_many_attempts: 'closed',
};

/**
 * supabase-js puts the gateway's `error_code` into `code`, and for 502/503/504 hides it and keeps the text (the gateway writes the
 * same word in `msg`), so both are read.
 */
export function signInGuardKind(error: unknown): SignInGuardKind | null {
  if (!error || typeof error !== 'object') return null;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code === 'string' && BY_CODE[code]) return BY_CODE[code];
  if (typeof message === 'string' && BY_CODE[message]) return BY_CODE[message];
  return null;
}

/** The text for the answer of the gateway, or null when the failure is an ordinary one (a wrong password, a deleted room). */
export function signInGuardMessage(error: unknown, canShowCheck: boolean): string | null {
  const kind = signInGuardKind(error);
  if (!kind) return null;
  if (!canShowCheck && (kind === 'check_needed' || kind === 'check_failed')) return WAIT_INSTEAD_OF_CHECK;
  return SIGN_IN_GUARD_COPY[kind];
}
