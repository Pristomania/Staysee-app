/**
 * The code on the app (owner's request of 29.11.2026): four digits that keep a person's conversations from someone who
 * picks up their unlocked phone. It lives on that device only. It is not a defence against somebody who can look into
 * the browser's storage: the sign-in itself is kept there. After five wrong tries only the password lets the person in.
 */
export const WRONG_CODE_LIMIT = 5;
/** After this long without the app in front, or without a touch, the code is asked again. */
export const AWAY_LOCK_MS = 5 * 60_000;

export type CodeStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

interface Record_ {
  salt: string;
  hash: string;
  wrong: number;
}

const ITERATIONS = 120_000;
const keyOf = (userId: string) => `staysee-app-code:${userId}`;

export const isAppCode = (code: string): boolean => /^[0-9]{4}$/.test(code);

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string) => new Uint8Array((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));

async function digest(code: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations: ITERATIONS, hash: 'SHA-256' }, key, 256);
  return toHex(new Uint8Array(bits));
}

function read(store: CodeStore, userId: string): Record_ | 'none' | 'spoiled' {
  let raw: string | null;
  try {
    raw = store.getItem(keyOf(userId));
  } catch {
    return 'none';
  }
  if (raw === null) return 'none';
  try {
    const value = JSON.parse(raw) as Partial<Record_>;
    if (typeof value.salt !== 'string' || typeof value.hash !== 'string' || !Number.isInteger(value.wrong)) return 'spoiled';
    return value as Record_;
  } catch {
    return 'spoiled';
  }
}

export const hasAppCode = (store: CodeStore, userId: string): boolean => read(store, userId) !== 'none';

/** false when the code is not four digits or this browser keeps nothing (then there is no lock to promise). */
export async function saveAppCode(store: CodeStore, userId: string, code: string): Promise<boolean> {
  if (!isAppCode(code)) return false;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const record: Record_ = { salt: toHex(salt), hash: await digest(code, salt), wrong: 0 };
  try {
    store.setItem(keyOf(userId), JSON.stringify(record));
    return store.getItem(keyOf(userId)) !== null;
  } catch {
    return false;
  }
}

export function removeAppCode(store: CodeStore, userId: string): void {
  try {
    store.removeItem(keyOf(userId));
    // The fingerprint is only a quicker way to the same lock: with no code there is nothing for it to open.
    store.removeItem(fingerprintKeyOf(userId));
  } catch {
    // Nothing was kept.
  }
}

const fingerprintKeyOf = (userId: string) => `staysee-app-fingerprint:${userId}`;

/** «Открывать отпечатком» (Android app, 04.12.2026): the person's choice on this device, kept next to the code and gone with it. */
export function hasFingerprint(store: CodeStore, userId: string): boolean {
  try {
    return store.getItem(fingerprintKeyOf(userId)) === '1' && read(store, userId) !== 'none';
  } catch {
    return false;
  }
}

/** false when it could not be kept, or when there is no code to open quicker (it is never on by itself). */
export function setFingerprint(store: CodeStore, userId: string, on: boolean): boolean {
  try {
    if (!on) {
      store.removeItem(fingerprintKeyOf(userId));
      return true;
    }
    if (read(store, userId) === 'none') return false;
    store.setItem(fingerprintKeyOf(userId), '1');
    return store.getItem(fingerprintKeyOf(userId)) === '1';
  } catch {
    return false;
  }
}

export type CodeAnswer = { state: 'right' } | { state: 'wrong'; left: number } | { state: 'exhausted' } | { state: 'none' };

export async function checkAppCode(store: CodeStore, userId: string, code: string): Promise<CodeAnswer> {
  const record = read(store, userId);
  if (record === 'none') return { state: 'none' };
  if (record === 'spoiled' || record.wrong >= WRONG_CODE_LIMIT) return { state: 'exhausted' };
  // Counted before the digits are compared, so that closing the page in the middle buys no free try.
  const wrong = record.wrong + 1;
  try {
    store.setItem(keyOf(userId), JSON.stringify({ ...record, wrong }));
  } catch {
    return { state: 'exhausted' };
  }
  if ((await digest(code, fromHex(record.salt))) === record.hash) {
    try {
      store.setItem(keyOf(userId), JSON.stringify({ ...record, wrong: 0 }));
    } catch {
      // The count stays; the person is in.
    }
    return { state: 'right' };
  }
  return wrong >= WRONG_CODE_LIMIT ? { state: 'exhausted' } : { state: 'wrong', left: WRONG_CODE_LIMIT - wrong };
}

const skippedKey = (userId: string) => `staysee-app-code-skipped:${userId}`;

/** The offer to set a code, made on a device once: «Пропустить» (or switching the code off) is remembered there. */
export function shouldOfferAppCode(store: CodeStore, userId: string): boolean {
  try {
    return store.getItem(keyOf(userId)) === null && store.getItem(skippedKey(userId)) === null;
  } catch {
    // A browser that keeps nothing cannot have a code: it is not offered.
    return false;
  }
}

export function skipAppCodeOffer(store: CodeStore, userId: string): void {
  try {
    store.setItem(skippedKey(userId), '1');
  } catch {
    // Nothing is kept: the offer will come again.
  }
}

export function shouldAskAfterAway(leftAt: number | null, now: number): boolean {
  return leftAt !== null && now - leftAt >= AWAY_LOCK_MS;
}
