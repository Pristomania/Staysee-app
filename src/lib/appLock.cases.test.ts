/** The code on the app against other people's eyes (owner's request of 29.11.2026). Run: npx tsx src/lib/appLock.cases.test.ts */
import { AWAY_LOCK_MS, checkAppCode, hasAppCode, hasFingerprint, isAppCode, removeAppCode, saveAppCode, setFingerprint, shouldAskAfterAway, shouldOfferAppCode, skipAppCodeOffer, WRONG_CODE_LIMIT } from './appLock.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

function memory() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

async function main() {
  assert(isAppCode('0000') && isAppCode('4821'), 'four digits');
  for (const bad of ['', '123', '12345', '12a4', ' 1234', '１２３４']) assert(!isAppCode(bad), `not a code: ${bad}`);

  const store = memory();
  assert(!hasAppCode(store, 'anna'), 'none at first');
  assert(await saveAppCode(store, 'anna', '4821'), 'saved');
  assert(hasAppCode(store, 'anna') && !hasAppCode(store, 'boris'), 'belongs to one account on this device');
  assert(![...store.values.values()].some((value) => value.includes('4821')), 'the digits themselves are not kept');
  assert(!(await saveAppCode(store, 'anna', '12')), 'a short code is refused');

  assert((await checkAppCode(store, 'anna', '4821')).state === 'right', 'the right code');
  for (let tried = 1; tried < WRONG_CODE_LIMIT; tried += 1) {
    const answer = await checkAppCode(store, 'anna', '0000');
    assert(answer.state === 'wrong' && answer.left === WRONG_CODE_LIMIT - tried, `wrong ${tried}`);
  }
  assert((await checkAppCode(store, 'anna', '0000')).state === 'exhausted', 'the fifth wrong code');
  assert((await checkAppCode(store, 'anna', '4821')).state === 'exhausted', 'the right code does not help any more, only the password');

  await saveAppCode(store, 'anna', '4821');
  await checkAppCode(store, 'anna', '1111');
  await checkAppCode(store, 'anna', '4821');
  const after = await checkAppCode(store, 'anna', '1111');
  assert(after.state === 'wrong' && after.left === WRONG_CODE_LIMIT - 1, 'a right code starts the count anew');

  removeAppCode(store, 'anna');
  assert(!hasAppCode(store, 'anna') && (await checkAppCode(store, 'anna', '4821')).state === 'none', 'removed');

  assert(WRONG_CODE_LIMIT === 5 && AWAY_LOCK_MS === 5 * 60_000, 'five tries, five minutes away');
  assert(!shouldAskAfterAway(1_000, 1_000 + AWAY_LOCK_MS - 1), 'a short absence');
  assert(shouldAskAfterAway(1_000, 1_000 + AWAY_LOCK_MS), 'five minutes away');
  assert(!shouldAskAfterAway(null, 5), 'never left');

  const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
  assert(!hasAppCode(broken, 'anna') && !(await saveAppCode(broken, 'anna', '4821')), 'a browser that keeps nothing cannot have a code, and says so');
  store.setItem('staysee-app-code:anna', 'rubbish');
  assert((await checkAppCode(store, 'anna', '4821')).state === 'exhausted', 'a spoiled record is not an open door');

  const fresh = memory();
  assert(shouldOfferAppCode(fresh, 'anna'), 'offered to someone new on this device');
  await saveAppCode(fresh, 'anna', '4821');
  assert(!shouldOfferAppCode(fresh, 'anna'), 'not offered when there is a code');
  removeAppCode(fresh, 'anna');
  assert(shouldOfferAppCode(fresh, 'anna'), 'offered again after the code went with a sign-out or five wrong tries');
  skipAppCodeOffer(fresh, 'anna');
  assert(!shouldOfferAppCode(fresh, 'anna') && shouldOfferAppCode(fresh, 'boris'), 'skipped by one account only');
  assert(!shouldOfferAppCode(broken, 'anna'), 'not offered where nothing is kept');

  // The fingerprint (Android app, 04.12.2026): a choice of one account on one device, always behind a code.
  const finger = memory();
  assert(!hasFingerprint(finger, 'anna'), 'off at first');
  assert(!setFingerprint(finger, 'anna', true), 'cannot be on without a code (it is only a quicker way to the same lock)');
  await saveAppCode(finger, 'anna', '4821');
  assert(setFingerprint(finger, 'anna', true) && hasFingerprint(finger, 'anna') && !hasFingerprint(finger, 'boris'), 'on for one account');
  await saveAppCode(finger, 'anna', '1357');
  assert(hasFingerprint(finger, 'anna'), 'a changed code keeps the fingerprint');
  assert(setFingerprint(finger, 'anna', false) && !hasFingerprint(finger, 'anna'), 'switched off');
  setFingerprint(finger, 'anna', true);
  removeAppCode(finger, 'anna');
  assert(!hasFingerprint(finger, 'anna'), 'the fingerprint goes with the code (no code, nothing to open quicker)');
  assert(![...finger.values.keys()].some((key) => key.includes('fingerprint')), 'and leaves nothing behind');
  assert(!hasFingerprint(broken, 'anna') && !setFingerprint(broken, 'anna', true), 'a browser that keeps nothing has no fingerprint, and says so');

  console.log('appLock OK');
}

void main();
