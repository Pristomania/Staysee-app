/**
 * What the app says when the gateway asks the "I am not a robot" check at a password sign-in, or closes the e-mail (02.12.2026).
 * Run: npx tsx src/lib/signInGuard.cases.test.ts
 */
import { SIGN_IN_GUARD_COPY, signInGuardKind, signInGuardMessage } from './signInGuard';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

// supabase-js gives the code of the gateway's answer in `code` (400, 429); for 502/503/504 it hides it and keeps the text in `message`.
const answer = (code: string, status = 400) => Object.assign(new Error(code), { code, status });
const unreadable503 = Object.assign(new Error('captcha_unavailable'), { status: 503, name: 'AuthRetryableFetchError' });

// ── The answers are told apart by code, and by the text when the code is hidden ──
assert(signInGuardKind(answer('captcha_required')) === 'check_needed', 'captcha_required asks the check');
assert(signInGuardKind(answer('captcha_failed')) === 'check_failed', 'captcha_failed says the check did not pass');
assert(signInGuardKind(answer('too_many_attempts', 429)) === 'closed', 'too_many_attempts is the closed e-mail');
assert(signInGuardKind(unreadable503) === 'check_unavailable', 'a hidden 503 is read by its text');

// ── An ordinary wrong password, other errors and non-errors are left alone ──
assert(signInGuardKind(answer('invalid_credentials')) === null, 'a wrong password is not the gateway');
assert(signInGuardKind(new Error('room_deleted')) === null, 'a deleted room is not the gateway');
assert(signInGuardKind(null) === null, 'no error, no kind');
assert(signInGuardKind('captcha_required') === null, 'a bare string is not an error');
assert(signInGuardMessage(answer('invalid_credentials'), true) === null, 'a sign-in that failed for another reason gets no text here');

// ── Where the check can be shown: ask for it; where it cannot: say to wait ──
const asked = signInGuardMessage(answer('captcha_required'), true) ?? '';
assert(asked === SIGN_IN_GUARD_COPY.check_needed && /нажмите «Войти»/.test(asked), 'the sign-in screen asks the check');
const waiting = signInGuardMessage(answer('captcha_required'), false) ?? '';
assert(/15 минут/.test(waiting) && !/нажмите «Войти»/.test(waiting), 'a screen with no check says to wait');
assert(/15 минут/.test(signInGuardMessage(answer('captcha_failed'), false) ?? ''), 'a failed check on such a screen also says to wait');

// ── The closed e-mail says how long and what can be done ──
const closed = signInGuardMessage(answer('too_many_attempts', 429), true) ?? '';
assert(/15 минут/.test(closed) && /восстановить пароль/.test(closed), 'the closed e-mail says how long and what to do');

console.log('signInGuard.cases.test.ts — all passed');
