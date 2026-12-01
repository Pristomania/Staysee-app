// The code on the app (29.11.2026) as the whole app wires it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r/g, '');

describe('the code on the app', () => {
  it('covers everything the app shows', () => {
    const app = read('src/App.tsx');
    assert.match(app, /<AppLockGate\n\s+userId=\{user\?\.id \?\? null\}/);
    assert.match(app, /<CodedApp>\n\s+<PaywallProvider>\n\s+<AppContent \/>\n\s+<\/PaywallProvider>\n\s+<\/CodedApp>/);
  });

  it('keeps the device code on ordinary sign-out; only explicit recovery resets it', () => {
    const auth = read('src/context/AuthContext.tsx');
    const signOut = auth.slice(auth.indexOf('async function signOut('), auth.indexOf('function completePasswordRecovery'));
    assert.match(signOut, /options\.resetAppCode && leaving/);
    for (const file of ['src/App.tsx','src/components/screens/ProfileScreen.tsx']) assert.match(read(file), /await signOut\(\{ resetAppCode: true \}\)/);
    const signIn = auth.slice(auth.indexOf('async function signIn('), auth.indexOf('async function signUp('));
    assert.match(signIn, /appLockSession\.open\(signedIn\.id\)/);
  });

  it('is offered on entry, but never over the screen of a new password', () => {
    assert.match(read('src/App.tsx'), /offer=\{!passwordRecoveryPending && currentScreen !== 'reset-password'\}/);
  });

  it('is offered in the cabinet, and five wrong tries are explained on the sign-in screen', () => {
    assert.match(read('src/components/screens/ProfileScreen.tsx'), /<AppLockSection\n\s+userId=\{user\.id\}/);
    assert.match(read('src/components/screens/LoginScreen.tsx'), /peekAppCodeNotice\(\) \? APP_CODE_EXHAUSTED_COPY : null/);
  });
});
