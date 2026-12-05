// After «Создать пространство»: the second screen (sign-in with «Проверьте почту») and the invitation code that travels by itself
// (acceptance 05.12.2026, two confirmed faults). Source-level wiring: the screens need the whole application to render.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const register = src('components/screens/RegisterScreen.tsx');
const login = src('components/screens/LoginScreen.tsx');
const app = src('App.tsx');
const auth = src('context/AuthContext.tsx');
const wallet = src('components/payments/ReferralWallet.tsx');
const registry = readFileSync(new URL('../supabase/functions/_shared/productUsageControls.ts', import.meta.url), 'utf8');

test('registration hands the note to the sign-in screen and goes there, instead of staying on the form', () => {
  const branch = register.slice(register.indexOf("result.status === 'confirm_email'"));
  const remember = branch.indexOf('rememberSignupSentNotice({ email: email.trim(), delay })');
  const go = branch.indexOf("navigateTo('login', { replace: true })");
  assert.ok(remember > 0, 'the note is remembered');
  assert.ok(go > remember, 'the note is ready before the screen changes');
  assert.ok(branch.indexOf('fetchMailDelayMinutes') < remember, 'the delay is known before the note is made');
  assert.doesNotMatch(register, /setInfo|\binfo\b\s*&&/, 'no small line under the form any more');
  assert.doesNotMatch(register, /отправлено письмо для подтверждения/, 'the old small text is gone from the form');
});

test('the sign-in screen shows the card with the address filled in, and gives way to the «Почта подтверждена» line', () => {
  assert.match(login, /useState\(\(\) => \(peekAuthCallbackNotice\(\) \? null : peekSignupSentNotice\(\)\)\)/);
  assert.match(login, /useState\(sentNotice\?\.email \?\? ''\)/);
  assert.match(login, /\{sentNotice \? <SignupSentCard notice=\{sentNotice\} \/> : \(/);
  assert.ok(login.includes('useEffect(() => { if (!sentNotice) forgetSignupSentNotice(); }, [sentNotice]);'), 'the note is over once the link from the letter was followed');
  const create = login.slice(login.indexOf('LoginScreen.button.6'));
  assert.match(create.slice(0, 200), /forgetSignupSentNotice\(\); setSentNotice\(null\); navigateTo\('register'\)/, 'a new registration starts clean');
});

test('the invitation code is taken from the browser, travels with the sign-up and is forgotten once the account exists', () => {
  assert.match(register, /readReferralInvitation\(window\.localStorage\)/);
  assert.match(register, /\}, captchaToken, invitation\);/, 'the code is the last argument of signUp');
  assert.ok(register.indexOf('forgetReferralInvitation(window.localStorage)') > register.indexOf('captchaToken, invitation'), 'forgotten after the sign-up');
  assert.match(auth, /\.\.\.signUpInvitationMetadata\(invitationCode\)/);
  assert.match(auth, /\.\.\.\(Object\.keys\(metadata\)\.length \? \{ data: metadata \} : \{\}\)/, 'nothing is sent when there is nothing to send');
  assert.match(auth, /invitationCode\?: string \| null\) => Promise<SignUpResult>/);
});

test('the link is kept in the browser itself, and is forgotten when somebody is signed in', () => {
  assert.match(app, /captureReferralInvitation\(window\.location\.search,window\.localStorage\)/);
  assert.doesNotMatch(app, /captureReferralInvitation\([^)]*sessionStorage/, 'a closed tab must not lose the link');
  assert.match(app, /useEffect\(\(\)=>\{if\(!user\)return;forgetSignupSentNotice\(\);try\{forgetReferralInvitation\(window\.localStorage\);\}catch/);
});

test('the wallet has no field for a code and no button to accept an invitation', () => {
  assert.doesNotMatch(wallet, /<input/i, 'no input field at all');
  assert.doesNotMatch(wallet, /Принять приглашение|код приглашения|claimReferral|claim_referral|onClaim/i);
  assert.doesNotMatch(registry, /ReferralWallet\.summary\.3|ReferralWallet\.button\.4/, 'the removed controls are not in the list of controls');
  for (const id of ['ReferralWallet.button.1', 'ReferralWallet.button.2']) {
    if (wallet.includes(`data-usage-id="${id}"`)) assert.ok(registry.includes(id), `${id} stays registered`);
  }
});
