import type { MessageCounter } from './messageCounter';

/**
 * A very short message spends one message of the plan like any other, so the person is asked before it goes (owner's
 * decision of 29.11.2026, on the free plan too: the service cares about this). Decided by the length alone, never by
 * the words. «Больше не напоминать» is remembered on the device, for the person who chose it.
 */
export const SHORT_MESSAGE_SIGNS = 4;

type Segmenter = new (locale: string, options: { granularity: 'grapheme' }) => { segment(text: string): Iterable<unknown> };
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The signs the person sees: an emoji with its colour is one. */
export function messageCharacters(text: string): number {
  const trimmed = text.trim();
  const segmenter = (Intl as unknown as { Segmenter?: Segmenter }).Segmenter;
  return Array.from(segmenter ? new segmenter('ru', { granularity: 'grapheme' }).segment(trimmed) : trimmed).length;
}

export function warnsAboutShortMessage(input: {
  text: string;
  pictures: number;
  counter: Pick<MessageCounter, 'unlimited' | 'available'> | null | undefined;
}): boolean {
  // With nothing left the refusal says so itself. An account without a limit is asked too: the owner wants to see it
  // on her own accounts, and «Больше не напоминать» takes it away.
  if (input.pictures > 0 || !input.counter || (!input.counter.unlimited && input.counter.available <= 0)) return false;
  const signs = messageCharacters(input.text);
  return signs > 0 && signs <= SHORT_MESSAGE_SIGNS;
}

const muteKey = (userId: string) => `staysee:short-message-muted:${userId}`;
/** Also held while the page lives: a browser may refuse to store. */
const mutedNow = new Set<string>();

function deviceStore(): Store | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function isShortWarningMuted(userId: string, store: Store | null = deviceStore()): boolean {
  if (mutedNow.has(userId)) return true;
  try { return store?.getItem(muteKey(userId)) === 'yes'; } catch { return false; }
}

export function muteShortWarning(userId: string, store: Store | null = deviceStore()): void {
  mutedNow.add(userId);
  try { store?.setItem(muteKey(userId), 'yes'); } catch { /* remembered until the page is closed */ }
}
