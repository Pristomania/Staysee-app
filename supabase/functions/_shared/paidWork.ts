/**
 * The brakes on paid work (security check of 29.11.2026, migration 119). A reply, a voice request and the weekly look
 * back cost money before it is written down, so a program that sends many at once passed every limit. Here a person has a
 * small number of places for work that runs at the same moment; a place is taken in the database and given back at the end
 * (or runs out by itself).
 */

export type PaidWorkKind = "chat" | "dictation" | "speech" | "reflection" | "attachment" | "month";

/** How much of a kind one person may have running, and after how long an unreturned place is free again. */
const PLACES: Record<PaidWorkKind, { max: number; ttlSeconds: number }> = {
  // Two: a person may write in two conversations at once.
  chat: { max: 2, ttlSeconds: 200 },
  // One recording at a time: its minutes are counted before the next one is let in.
  dictation: { max: 1, ttlSeconds: 200 },
  // One: the minutes left are checked per reading. The app tries once more when the one just stopped is still leaving.
  speech: { max: 1, ttlSeconds: 420 },
  reflection: { max: 1, ttlSeconds: 200 },
  // The month summary is made after the answer has left, in a few minutes (migration 122).
  month: { max: 1, ttlSeconds: 420 },
  // A turn with a file or pictures: the month's count is made when the turn is done, so the next one waits for it.
  attachment: { max: 1, ttlSeconds: 200 },
};

interface RpcClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

export type PaidWork =
  | { state: "taken"; release: () => Promise<void> }
  | { state: "busy" }
  /** The database did not answer: nothing paid is started. */
  | { state: "unavailable" };

export async function claimPaidWork(
  client: RpcClient,
  userId: string,
  kind: PaidWorkKind,
  /** An account without limits has one place more of each kind. */
  options: { unlimited?: boolean } = {},
): Promise<PaidWork> {
  try {
    const { data, error } = await client.rpc("claim_paid_work_slot", {
      p_user_id: userId,
      p_kind: kind,
      p_max: PLACES[kind].max + (options.unlimited ? 1 : 0),
      p_ttl_seconds: PLACES[kind].ttlSeconds,
    });
    if (error) return { state: "unavailable" };
    if (typeof data !== "string" || !data) return { state: "busy" };
    let released = false;
    return {
      state: "taken",
      release: async () => {
        if (released) return;
        released = true;
        try {
          await client.rpc("release_paid_work_slot", { p_slot_id: data });
        } catch {
          // The place runs out by itself.
        }
      },
    };
  } catch {
    return { state: "unavailable" };
  }
}

/**
 * Whether paid work must not start because of money (migration 120): the plan's ceiling with the bought packs, or, for an
 * account without limits, the safety ceiling. null when it could not be asked: nothing paid is started then.
 */
export async function paidWorkStopped(client: RpcClient, userId: string): Promise<boolean | null> {
  try {
    const { data, error } = await client.rpc("paid_work_stopped", { p_user_id: userId });
    return !error && typeof data === "boolean" ? data : null;
  } catch {
    return null;
  }
}

/**
 * The number under which a message made from a file takes its file. The app's request id alone let one number carry any
 * number of different files; with the text inside, only the same message sent again takes nothing more.
 */
export async function fileClaimId(userId: string, requestId: string | undefined, text: string): Promise<string> {
  const source = new TextEncoder().encode(JSON.stringify([userId, requestId ?? "", text]));
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", source)).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type OwnerReportTurn = "send" | "already" | "too_many";

/** One «Сообщить в поддержку» from a person in six hours, and no more than twenty from everybody in an hour. */
export async function claimOwnerReport(client: RpcClient, userId: string): Promise<OwnerReportTurn> {
  try {
    const { data, error } = await client.rpc("claim_person_alert", {
      p_user_id: userId,
      p_kind: "spend_ceiling_asked",
      p_window_seconds: 6 * 3600,
      p_all_per_hour: 20,
    });
    return !error && (data === "send" || data === "already") ? data : "too_many";
  } catch {
    return "too_many";
  }
}

/** The report could not be delivered: the turn is given back, so that the person can press again. */
export async function forgetOwnerReport(client: RpcClient, userId: string): Promise<void> {
  try {
    await client.rpc("forget_person_alert", { p_user_id: userId, p_kind: "spend_ceiling_asked" });
  } catch {
    // The window passes by itself.
  }
}

/** The app offers the weekly look back once in seven days; these are the ceilings for whatever else asks. */
export const REFLECTION_LIMITS = { perConversationPerDay: 3, perPersonPerDay: 20 } as const;

interface CountQuery {
  select(columns: string, options: { count: "exact"; head: true }): CountQuery;
  eq(column: string, value: string): CountQuery;
  gte(column: string, value: string): PromiseLike<{ count: number | null; error: unknown }>;
}

/** Counted from the cost records, where every paid call is written. Refused when the count cannot be read. */
export async function reflectionAllowed(
  client: { from(table: string): unknown },
  userId: string,
  conversationId: string,
  now: number = Date.now(),
): Promise<boolean> {
  const since = new Date(now - 24 * 3_600_000).toISOString();
  const calls = () =>
    (client.from("ai_usage_logs") as CountQuery)
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("call_kind", "weekly_reflection");
  try {
    const [here, all] = await Promise.all([calls().eq("conversation_id", conversationId).gte("created_at", since), calls().gte("created_at", since)]);
    if (here.error || all.error || here.count === null || all.count === null) return false;
    return here.count < REFLECTION_LIMITS.perConversationPerDay && all.count < REFLECTION_LIMITS.perPersonPerDay;
  } catch {
    return false;
  }
}
