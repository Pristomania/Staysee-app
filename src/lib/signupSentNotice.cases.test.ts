/**
 * The «Проверьте почту» step after registration. Run: npx tsx src/lib/signupSentNotice.cases.test.ts
 */
import {
  SIGNUP_SENT_TTL_MS,
  forgetSignupSentNotice,
  peekSignupSentNotice,
  rememberSignupSentNotice,
  signupSentCopy,
} from './signupSentNotice.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
function same(actual: unknown, expected: unknown, msg: string): void {
  assert(JSON.stringify(actual) === JSON.stringify(expected), `${msg}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
}
function makeStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); }, removeItem: (k) => { map.delete(k); } };
}

const EMAIL = 'person@example.invalid';

// The note is given to the sign-in screen once it is made, and is read without being used up.
{
  const storage = makeStorage();
  rememberSignupSentNotice({ email: EMAIL, delay: '' }, storage, 1000);
  same(peekSignupSentNotice(storage, 1001), { email: EMAIL, delay: '' }, 'the note is there');
  same(peekSignupSentNotice(storage, 1002), { email: EMAIL, delay: '' }, 'reading it does not use it up');
  forgetSignupSentNotice(storage);
  same(peekSignupSentNotice(storage, 1003), null, 'forgotten');
  assert(storage.map.size === 0, 'nothing is left in the storage');
}

// A delayed letter keeps the sentence about the delay.
{
  const storage = makeStorage();
  const delay = 'Сейчас писем много. Письмо придёт с задержкой — примерно через 45 минут. Повторять запрос не нужно — оно придёт само.';
  rememberSignupSentNotice({ email: EMAIL, delay }, storage, 1000);
  same(peekSignupSentNotice(storage, 1001), { email: EMAIL, delay }, 'the delay stays with the note');
}

// It is not kept for ever: 12 hours at the latest. A stale or damaged note is thrown away, never shown.
{
  const storage = makeStorage();
  rememberSignupSentNotice({ email: EMAIL, delay: '' }, storage, 1000);
  same(peekSignupSentNotice(storage, 1000 + SIGNUP_SENT_TTL_MS), { email: EMAIL, delay: '' }, 'still there at exactly 12 hours');
  same(peekSignupSentNotice(storage, 1000 + SIGNUP_SENT_TTL_MS + 1), null, 'gone after 12 hours');
  assert(storage.map.size === 0, 'the stale note is removed');
  const key = 'staysee:signup-sent-notice:v1';
  for (const broken of ['{', 'null', '[]', '"x"', JSON.stringify({ email: EMAIL, delay: '', at: 5000 }), JSON.stringify({ email: 'not an address', delay: '', at: 1000 }),
    JSON.stringify({ email: EMAIL, delay: 5, at: 1000 }), JSON.stringify({ email: EMAIL, delay: '', at: 1000, extra: 1 }), JSON.stringify({ email: EMAIL, delay: '' })]) {
    storage.map.set(key, broken);
    same(peekSignupSentNotice(storage, 2000), null, `a broken note is not shown: ${broken}`);
  }
}

// Only an address that looks like an address is kept, so the card never shows anything else.
{
  const storage = makeStorage();
  for (const email of ['', 'x', 'a b@c.d', 'a@b', '<script>@x.y', 'a@b.c\nBcc: x@y.z', `${'a'.repeat(250)}@b.cd`]) {
    rememberSignupSentNotice({ email, delay: '' }, storage, 1000);
    assert(storage.map.size === 0, `not kept: ${JSON.stringify(email)}`);
  }
  rememberSignupSentNotice({ email: EMAIL, delay: 'x'.repeat(401) }, storage, 1000);
  assert(storage.map.size === 0, 'a huge sentence is not kept');
}

// Blocked storage never stops the registration or the sign-in screen.
{
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
  rememberSignupSentNotice({ email: EMAIL, delay: '' }, blocked, 1000);
  same(peekSignupSentNotice(blocked, 1001), null, 'nothing to show');
  forgetSignupSentNotice(blocked);
  same(peekSignupSentNotice(null, 1001), null, 'no storage at all');
  rememberSignupSentNotice({ email: EMAIL, delay: '' }, null, 1000);
}

// What the card says: the title, the address, the next step; and for a delayed letter the time instead of the «Spam» hint.
{
  const plain = signupSentCopy({ email: EMAIL, delay: '' });
  same(plain.title, 'Проверьте почту', 'title');
  same(plain.lines, [
    `Мы отправили письмо на ${EMAIL}.`,
    'Откройте его и нажмите «Подтвердить почту». Потом войдите здесь: адрес уже подставлен, останется ввести пароль.',
    'Письма нет? Загляните в папку «Спам».',
  ], 'a letter that went out');
  const delay = 'Сейчас писем много. Письмо придёт с задержкой — примерно через 45 минут. Повторять запрос не нужно — оно придёт само.';
  const late = signupSentCopy({ email: EMAIL, delay });
  same(late.lines, [
    `Письмо для подтверждения отправим на ${EMAIL}.`,
    delay,
    'Когда оно придёт, откройте его и нажмите «Подтвердить почту». Потом войдите здесь: адрес уже подставлен, останется ввести пароль.',
  ], 'a delayed letter');
  assert(!late.lines.join(' ').includes('Спам'), 'a delayed letter is not sent looking in «Spam»');
}

console.log('signupSentNotice cases passed');
