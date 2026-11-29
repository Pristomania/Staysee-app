/**
 * The queue for replies at the busiest moments (owner's decision of 29.11.2026): premium first, then basic, free last.
 * Cloud.ru runs at most twenty requests of an organisation at once. Replies take at most REPLY_QUEUE.places of them and
 * the rest is left for the memory, the search and the other work around a reply. The order is kept in the database
 * (migration 124), because every turn may run in its own worker.
 *
 * No imports: the cases run it in plain Node.
 */

export const REPLY_QUEUE = {
  places: 14,
  /** The longest a turn waits for its place before the person is asked to send again. */
  maxWaitMs: 45_000,
  askEveryMs: 700,
  /** Pauses before a host that answered «too many requests» is asked again. */
  busyPausesMs: [1_500, 3_000] as readonly number[],
} as const;

const CLOUDRU_AT_ONCE = 20;

export type ReplyPriority = 1 | 2 | 3;

export function replyPriority(tier: unknown, unlimited: boolean): ReplyPriority {
  if (unlimited || tier === "premium") return 3;
  return tier === "basic" ? 2 : 1;
}

/** STAYSEE_REPLY_PLACES changes the number without a release; anything senseless leaves the usual one. */
export function resolveReplyPlaces(raw?: string): number {
  const places = Number(raw);
  return Number.isInteger(places) && places >= 1 && places <= CLOUDRU_AT_ONCE ? places : REPLY_QUEUE.places;
}

interface RpcClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

export type ReplyPlace =
  | { state: "taken"; leave: () => Promise<void> }
  /** Waited the longest time and it is still not this turn. */
  | { state: "busy" }
  /** The queue could not be asked: nobody is held back by a broken queue. */
  | { state: "unavailable" };

const realTime = {
  now: () => Date.now(),
  sleep: (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  newId: () => crypto.randomUUID(),
};

export async function waitForReplyPlace(
  client: RpcClient,
  turn: { userId: string; priority: ReplyPriority; places: number },
  time: typeof realTime = realTime,
): Promise<ReplyPlace> {
  const ticket = time.newId();
  let left = false;
  const leave = async () => {
    if (left) return;
    left = true;
    try {
      await client.rpc("reply_place_leave", { p_ticket: ticket });
    } catch {
      // The place runs out by itself.
    }
  };
  const deadline = time.now() + REPLY_QUEUE.maxWaitMs;
  try {
    for (;;) {
      const { data, error } = await client.rpc("reply_place_take", {
        p_ticket: ticket, p_user_id: turn.userId, p_priority: turn.priority, p_capacity: turn.places,
      });
      if (error || typeof data !== "boolean") {
        await leave();
        return { state: "unavailable" };
      }
      if (data) return { state: "taken", leave };
      if (time.now() >= deadline) {
        await leave();
        return { state: "busy" };
      }
      await time.sleep(REPLY_QUEUE.askEveryMs);
    }
  } catch {
    await leave();
    return { state: "unavailable" };
  }
}

/** The answer of the host, asked again after a pause while it says «too many requests». */
export async function askAgainWhenBusy(
  ask: () => Promise<Response>,
  sleep: (ms: number) => Promise<void> = realTime.sleep,
): Promise<Response> {
  let answer = await ask();
  for (const pause of REPLY_QUEUE.busyPausesMs) {
    if (answer.status !== 429) return answer;
    await answer.body?.cancel().catch(() => {});
    await sleep(pause);
    answer = await ask();
  }
  return answer;
}
