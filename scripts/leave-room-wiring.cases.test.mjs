// «Выйти из комнаты» asks where to leave (04.12.2026): only this device, or every device. Before, one press closed the sessions of the
// account everywhere (supabase-js signs out globally by default), so leaving on a phone threw the same person out on the computer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r/g, '');

describe('leaving the room', () => {
  it('lets the sign-out say its scope; the other callers (a deleted room, the password fallback) still leave everywhere', () => {
    const auth = read('src/context/AuthContext.tsx');
    assert.match(auth, /signOut: \(options\?: \{ resetAppCode\?: boolean; scope\?: 'local' \| 'global' \}\) => Promise<void>;/);
    const signOut = auth.slice(auth.indexOf('async function signOut('), auth.indexOf('function completePasswordRecovery'));
    assert.match(signOut, /options: \{ resetAppCode\?: boolean; scope\?: 'local' \| 'global' \} = \{\}/);
    assert.match(signOut, /await supabase\.auth\.signOut\(\{ scope: options\.scope \?\? 'global' \}\);/);
  });

  it('asks first, and offers this device, every device and a way back', () => {
    const section = read('src/components/LeaveRoomSection.tsx');
    assert.match(section, /signOut\(\{ scope: 'local' \}\)/);
    assert.match(section, /signOut\(\{ scope: 'global' \}\)/);
    for (const key of ['leaveRoomWhere', 'leaveRoomHere', 'leaveRoomEverywhere', 'leaveRoomCancel']) {
      assert.match(section, new RegExp(`ROOM_COPY\.${key}`));
    }
    assert.match(section, /ROOM_COPY\.leaveRoom\b/, 'the closed row keeps its old words');
    assert.doesNotMatch(section, /signOut\(\)/, 'a press never leaves without a scope');
  });

  it('shows the closed row brighter than its neighbours: the accent colour of the theme for the words and the icon (owner, 04.12.2026)', () => {
    const section = read('src/components/LeaveRoomSection.tsx');
    const closed = section.slice(section.indexOf('if (!open)'), section.indexOf('const plain'));
    assert.ok(closed.includes('<LogOut className={`w-4 h-4 ${theme.btnText}`}'), 'the icon in the accent colour, not faded');
    assert.ok(closed.includes('<span className={`${theme.btnText} text-sm font-normal`}>{ROOM_COPY.leaveRoom}</span>'), 'the words in the accent colour');
    assert.ok(closed.includes('${theme.btnBorderHover}'), 'the edge answers a hover like the other main buttons');
    assert.doesNotMatch(closed, /textSecondary/, 'no dim words in the closed row');
  });

  it('is the one way to leave in the cabinet, in the same place as the old button', () => {
    const profile = read('src/components/screens/ProfileScreen.tsx');
    assert.match(profile, /<LeaveRoomSection cardClass=\{card\} \/>/);
    assert.doesNotMatch(profile, /onClick=\{\(\) => void signOut\(\)\}/, 'the direct button is gone');
    assert.match(profile, /await signOut\(\);\n\s+replaceNavigation\('welcome'\)/, 'a deleted room still leaves everywhere');
  });

  it('has the words in the one place of the room texts, plain', () => {
    const copy = read('src/lib/roomCopy.ts');
    assert.match(copy, /leaveRoomWhere: 'Где выйти\?'/);
    assert.match(copy, /leaveRoomHere: 'Только на этом устройстве'/);
    assert.match(copy, /leaveRoomEverywhere: 'На всех устройствах'/);
    assert.match(copy, /leaveRoomCancel: 'Отмена'/);
  });
});
