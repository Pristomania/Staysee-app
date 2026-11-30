/**
 * The queue for replies at the busiest moments (owner's decision of 29.11.2026): premium first, then basic, free last.
 * Cloud.ru limits an organisation to twenty requests a second (its answer of 30.11.2026), not to twenty at once as was
 * thought before. An estimate for a full queue: one message makes about 3.5 requests (5.6 with the search of the past)
 * and holds its place a little longer than the reply takes (4.7 s on average in the live log of 28-30.11), so twenty
 * places come to about 13-15 requests a second. Twenty-five would come to 16-19 and leave almost no room. If many
 * messages search at once even twenty can touch the limit: the reply is then asked again after a pause.
 * The order is kept in the database (migrations 124 and 153), because every turn may run in its own worker. A message
 * waits up to three minutes (decision of 01.12.2026). The server waits, not the app: a closed phone changes nothing.
 *
 * No imports: the cases run it in plain Node.
 */

export const REPLY_QUEUE = {
  places: 20,
  /** The longest a turn waits for its place before the person is asked to send again. */
  maxWaitMs: 180_000,
  /** How often a waiting turn asks: often at the front of the queue, rarely far back, so that a long queue does not load
   * the server. A waiting row dies after ten seconds of silence (migration 124). */
  askEveryMs: 700,
  askBehindEveryMs: 1_500,
  askFarEveryMs: 3_000,
  /** Pauses before a host that answered «too many requests» is asked again. */
  busyPausesMs: [1_500, 3_000] as readonly number[],
} as const;

const MOST_PLACES = 20;

export type ReplyPriority = 1 | 2 | 3;

export function replyPriority(tier: unknown, unlimited: boolean): ReplyPriority {
  if (unlimited || tier === "premium") return 3;
  return tier === "basic" ? 2 : 1;
}

/** STAYSEE_REPLY_PLACES changes the number without a release; anything senseless leaves the usual one. */
export function resolveReplyPlaces(raw?: string): number {
  const places = Number(raw);
  return Number.isInteger(places) && places >= 1 && places <= MOST_PLACES ? places : REPLY_QUEUE.places;
}

/** The pause before the next asking; `position` is the turn's place in the queue, 1 being next. */
export function askPauseMs(position: number, places: number): number {
  if (position <= places) return REPLY_QUEUE.askEveryMs;
  return position <= places * 3 ? REPLY_QUEUE.askBehindEveryMs : REPLY_QUEUE.askFarEveryMs;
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
  turn: { userId: string; priority: ReplyPriority; places: number; requestId: string | null },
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
      // 0: the place is ours. Otherwise the position in the queue.
      const { data, error } = await client.rpc("reply_place_ask", {
        p_ticket: ticket, p_user_id: turn.userId, p_priority: turn.priority, p_capacity: turn.places, p_request_id: turn.requestId,
      });
      if (error || typeof data !== "number") {
        await leave();
        return { state: "unavailable" };
      }
      if (data === 0) return { state: "taken", leave };
      if (time.now() >= deadline) {
        await leave();
        return { state: "busy" };
      }
      await time.sleep(askPauseMs(data, turn.places));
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
