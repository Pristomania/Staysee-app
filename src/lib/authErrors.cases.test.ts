/**
 * What the person reads when the sign-in service says no. Run: npx tsx src/lib/authErrors.cases.test.ts
 * The English phrases below are the ones the running service really contains (read from its program, 05.12.2026).
 */
import { mapResetPasswordError, mapSignUpError } from './authErrors.ts';
import { ROOM_COPY } from './roomCopy.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
function same(actual: unknown, expected: unknown, msg: string): void {
  assert(actual === expected, `${msg}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
}

const MAIL_NOT_SENT = 'Не получилось отправить письмо. Попробуйте ещё раз чуть позже.';
const CLOSED = 'Регистрация сейчас закрыта.';

// A closed registration says so (acceptance 05.12.2026: the person was told to try another e-mail).
for (const answer of ['Signups not allowed for this instance', 'signup_disabled', 'Email signups are disabled', 'Signup is disabled']) {
  same(mapSignUpError(answer), CLOSED, `closed registration: ${answer}`);
}

// A second request to the same address inside a minute: the wait, in numbers the person can use.
const repeat = 'For security purposes, you can only request this after 45 seconds.';
same(mapSignUpError(repeat), 'Письмо уже отправлено, проверьте почту. Новое можно запросить через 45 сек.', 'sign-up: repeated request');
same(mapResetPasswordError(repeat), 'Письмо уже отправлено, проверьте почту. Новое можно запросить через 45 сек.', 'reset: repeated request');
same(mapResetPasswordError('For security purposes, you can only request this after 1 second.'), 'Письмо уже отправлено, проверьте почту. Новое можно запросить через 1 сек.', 'one second');

// The hourly limit of the service keeps its plain texts.
same(mapSignUpError('email rate limit exceeded'), 'Слишком много попыток. Подождите несколько минут.', 'sign-up: hourly limit');
same(mapResetPasswordError('email rate limit exceeded'), 'Слишком много запросов. Подождите 5–10 минут и попробуйте снова.', 'reset: hourly limit');

// A letter that could not be sent: nothing to fix for the person, so only «later». No provider, no setting, no English.
for (const answer of ['Error sending recovery email', 'Error sending confirmation email', 'Redirect URL is not allowed', 'smtp: connection refused', 'something nobody has seen before', 'Error sending magic link email']) {
  const text = mapResetPasswordError(answer);
  same(text, MAIL_NOT_SENT, `reset: ${answer}`);
}
same(mapSignUpError('Error sending confirmation email'), MAIL_NOT_SENT, 'sign-up: the letter was not sent');
for (const text of [
  mapResetPasswordError('Error sending recovery email'), mapResetPasswordError('url is not allowed'), mapResetPasswordError('???'),
  mapSignUpError('Error sending confirmation email'), mapSignUpError('Signups not allowed for this instance'), mapSignUpError(repeat),
]) {
  assert(!/supabase|smtp|authentication|url configuration|localhost|custom|settings/i.test(text), `no provider or setting in: ${text}`);
  assert(!/[A-Za-z]{4,}/.test(text), `no English in: ${text}`);
}

// «Email address … is invalid» holds the word «mail»: it used to be taken for a sending failure.
same(mapResetPasswordError('Email address "x@y" is invalid'), 'Некорректный email. Проверьте опечатки.', 'reset: invalid address');
same(mapSignUpError('Unable to validate email address: invalid format'), 'Некорректный email. Проверьте опечатки.', 'sign-up: invalid address');

// What was already right stays as it was.
same(mapSignUpError('auth_timeout'), 'Сервер не ответил вовремя. Проверьте интернет и попробуйте снова.', 'timeout');
same(mapSignUpError('User already registered'), ROOM_COPY.roomExistsEmail, 'already registered');
same(mapSignUpError('Password should be at least 8 characters (weak)').startsWith('Пароль слишком простой.'), true, 'weak password');
same(mapSignUpError('captcha verification process failed'), 'Не удалось подтвердить проверку «Я не робот». Пройдите её ещё раз.', 'sign-up: captcha');
same(mapSignUpError('signup_consents_required'), 'Обновите страницу и подтвердите обязательные согласия перед созданием комнаты.', 'sign-up: missing or stale consent');
same(mapSignUpError('signup_consents_unavailable'), 'Регистрация временно недоступна. Попробуйте позже.', 'sign-up: policy unavailable');
same(mapSignUpError('Database error saving new user'), 'Не удалось создать комнату. Попробуйте позже.', 'sign-up: journal rollback');
same(mapResetPasswordError('captcha verification process failed'), 'Не удалось подтвердить проверку «Я не робот». Пройдите её ещё раз.', 'reset: captcha');
same(mapSignUpError('some other thing'), 'Не получилось создать комнату. Попробуйте другой email или войдите, если уже регистрировались.', 'unknown sign-up error');

console.log('authErrors cases passed');
