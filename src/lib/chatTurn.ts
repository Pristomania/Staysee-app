/** Stable client turn id for one user submit + retries. */

export interface PendingTurn {
  turnId: string;
  content: string;
}

export function createTurnId(): string {
  return crypto.randomUUID();
}

/** Reuse turn id when retrying the same message text; otherwise start a new turn. */
/** The saved pair of a turn, looked for a few times: a reply that did not reach the app may be saved by the server. */
export async function waitForSavedTurn<M extends { content: string }>(
  load: () => Promise<{ user: M | null; ai: M | null }>,
  options: { attempts?: number; delayMs?: number; sleep?: (ms: number) => Promise<void>; stillWanted?: () => boolean } = {},
): Promise<{ user: M | null; ai: M } | null> {
  const { attempts = 5, delayMs = 3000, sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)), stillWanted = () => true } = options;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) await sleep(delayMs);
    if (!stillWanted()) return null;
    try {
      const found = await load();
      if (found.ai?.content.trim()) return { user: found.user, ai: found.ai };
    } catch {
      // No connection: looked again, while there are attempts left.
    }
  }
  return null;
}

export function resolveTurnId(
  pending: PendingTurn | null,
  content: string,
): string {
  if (pending?.content === content) return pending.turnId;
  return createTurnId();
}
