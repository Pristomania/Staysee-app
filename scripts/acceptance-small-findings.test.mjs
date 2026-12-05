// Small findings of the acceptance of 05.12.2026 (the deleted room's message with the date).
// Source-level wiring: the section needs the whole application to render.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const section = readFileSync(new URL('../src/components/DeleteRoomSection.tsx', import.meta.url), 'utf8');
const profile = readFileSync(new URL('../src/components/screens/ProfileScreen.tsx', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');

test('after the room is deleted the sign-in screen is given the day the address opens again, before the person is signed out', () => {
  const submit = section.slice(section.indexOf('async function handleSubmit'));
  const refused = submit.indexOf('if (!result.ok)');
  const remember = submit.indexOf('rememberRoomDeletedNotice(result.purgeAfter)');
  const signOut = submit.indexOf('await onDeleted()');
  assert.ok(refused > 0 && remember > refused, 'only after the database accepted the deletion');
  assert.ok(signOut > remember, 'noted before the sign-out takes the person away');
  assert.match(section, /import \{ rememberRoomDeletedNotice \} from '\.\.\/lib\/roomDeletedNotice';/);
});

test('the way from the deleted room to that message is still there: sign out, first screen, sign-in screen with the notice', () => {
  const handler = profile.slice(profile.indexOf('async function handleRoomDeleted'));
  assert.ok(handler.indexOf('await signOut()') > 0 && handler.indexOf("replaceNavigation('welcome')") > handler.indexOf('await signOut()'));
  assert.match(app, /currentScreen === 'welcome' && \(hasAuthCallbackNotice\(\) \|\| hasRoomDeletedNotice\(\)\)/);
  assert.match(app, /replaceNavigation\('login'\)/);
});
