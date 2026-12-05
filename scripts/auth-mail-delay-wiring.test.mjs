// The two screens that ask for a sign-in letter tell the person when the letter will be late (queue, migration 175).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../src/components/screens/${name}`, import.meta.url), 'utf8');
const register = read('RegisterScreen.tsx');
const recovery = read('PasswordRecoveryScreen.tsx');

test('registration asks about the delay only after the letter was requested, and keeps the old text when nothing is late', () => {
  const branch = register.slice(register.indexOf("result.status === 'confirm_email'"));
  assert.match(branch, /mailDelayNotice\(await fetchMailDelayMinutes\(\(name\) => supabase\.rpc\(name\)\)\)/);
  assert.ok(branch.indexOf('fetchMailDelayMinutes') < branch.indexOf('setInfo('), 'asked before the text is set');
  assert.match(branch, /На \$\{email\.trim\(\)\} отправлено письмо для подтверждения\. После перехода по ссылке можно войти\./);
  assert.match(branch, /\$\{delay\}/);
  assert.ok(register.indexOf('signUp(email') < register.indexOf('fetchMailDelayMinutes('), 'never asked before the request itself');
});

test('password recovery asks about the delay after a successful request, clears it on a new request, and keeps the old text when nothing is late', () => {
  const submit = recovery.slice(recovery.indexOf('async function submit'));
  assert.match(submit, /setDelayNotice\(''\)/, 'a new request starts without the old notice');
  assert.match(submit, /setDelayNotice\(mailDelayNotice\(await fetchMailDelayMinutes\(\(name\) => supabase\.rpc\(name\)\)\)\)/);
  assert.ok(submit.indexOf('resetPasswordForEmail') < submit.indexOf('fetchMailDelayMinutes'), 'asked after the request');
  assert.ok(submit.indexOf('fetchMailDelayMinutes') < submit.indexOf('setSent(true)'), 'the notice is ready when the confirmation appears');
  assert.ok(!/if \(failure\) setError[^\n]*\n[^\n]*fetchMailDelayMinutes/.test(submit), 'a refused request is not followed by a delay notice');
  assert.match(recovery, /Если для этого адреса есть аккаунт, мы отправили ссылку для восстановления пароля\. Проверьте также папку «Спам»\./);
  assert.match(recovery, /ссылка для восстановления пароля уже в очереди\. \$\{delayNotice\}/);
});

test('the delay answer does not depend on the account: the screens never pass the address to it', () => {
  for (const source of [register, recovery]) {
    assert.doesNotMatch(source, /rpc\('auth_email_delay_hint',/);
    assert.doesNotMatch(source, /auth_email_delay_hint[^)]*email/i);
  }
});
