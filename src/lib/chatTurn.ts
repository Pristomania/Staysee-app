/** Stable client turn id for one user submit + retries. */

export interface PendingTurn {
  turnId: string;
  content: string;
}

export function createTurnId(): string {
  return crypto.randomUUID();
}

/** Reuse turn id when retrying the same message text; otherwise start a new turn. */
/** Shown while the message waits for its turn (approved by the owner on 01.12.2026). */
export const QUEUE_NOTICE = 'Сейчас много людей. Твоё сообщение в очереди.';

export const WAITING = {
  /** The first look at the queue while a sent message has no answer yet, and the pause between the looks. */
  firstLookMs: 10_000,
  lookEveryMs: 5_000,
  /** The longest a reply is waited for while the server names the message: three minutes of queue and the reply. */
  longestMs: 6 * 60_000,
} as const;

/** Where a sent message stands. `null`: the server is not working on it; `undefined`: it could not be asked. */
export type TurnStanding = { queued: boolean } | null | undefined;

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const ask = (pending: () => Promise<TurnStanding>) => pending().catch(() => undefined);

/** The standing of one message, from the question about the message of a conversation the server still works on. */
export function standingOfTurn(
  waiting: () => Promise<{ requestId: string; queued: boolean } | null | undefined>,
  requestId: string,
): () => Promise<TurnStanding> {
  return async () => {
    const found = await waiting();
    if (found === undefined) return undefined;
    return found && found.requestId === requestId ? found : null;
  };
}

/**
 * The saved pair of a turn: a reply that did not reach the app may be saved by the server. It is looked for `attempts`
 * times; while the server names the message (`pending`: in the queue or being answered) it is waited for, and the looks
 * are not counted, also through a lost connection.
 */
export async function waitForSavedTurn<M extends { content: string }>(
  load: () => Promise<{ user: M | null; ai: M | null }>,
  options: {
    attempts?: number; delayMs?: number; sleep?: (ms: number) => Promise<void>; now?: () => number; stillWanted?: () => boolean;
    pending?: () => Promise<TurnStanding>; onQueued?: (queued: boolean) => void;
  } = {},
): Promise<{ user: M | null; ai: M } | null> {
  const { attempts = 5, delayMs = 3000, sleep = pause, now = () => Date.now(), stillWanted = () => true, pending, onQueued = () => {} } = options;
  const deadline = now() + WAITING.longestMs;
  let misses = 0;
  let named = false;
  for (;;) {
    if (!stillWanted()) return null;
    // Asked before the look: a reply saved a moment ago is then found.
    const standing = pending ? await ask(pending) : null;
    try {
      const found = await load();
      if (found.ai?.content.trim()) {
        onQueued(false);
        return { user: found.user, ai: found.ai };
      }
    } catch {
      // No connection: looked again.
    }
    if (standing) {
      named = true;
      misses = 0;
      onQueued(standing.queued);
    } else if (!(standing === undefined && named)) {
      named = false;
      misses += 1;
      onQueued(false);
      if (misses >= attempts) return null;
    }
    if (now() >= deadline) {
      onQueued(false);
      return null;
    }
    await sleep(named ? WAITING.lookEveryMs : delayMs);
  }
}

/** While a sent message has no answer yet: says whether it is in the queue. Answers the function that stops it. */
export function watchQueue(input: {
  pending: () => Promise<TurnStanding>; onQueued: (queued: boolean) => void; sleep?: (ms: number) => Promise<void>;
}): () => void {
  const { pending, onQueued, sleep = pause } = input;
  let stopped = false;
  void (async () => {
    await sleep(WAITING.firstLookMs);
    while (!stopped) {
      const standing = await ask(pending);
      if (stopped) return;
      if (standing !== undefined) onQueued(standing?.queued === true);
      await sleep(WAITING.lookEveryMs);
    }
  })();
  return () => { stopped = true; };
}

export function resolveTurnId(
  pending: PendingTurn | null,
  content: string,
): string {
  if (pending?.content === content) return pending.turnId;
  return createTurnId();
}
