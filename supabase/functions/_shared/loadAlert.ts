/**
 * The owner is told when the app comes close to what it can answer (her decision of 01.12.2026): when 150 messages come in a
 * minute (about three quarters of the roughly 200 a minute it answers now), and when a message waits long for its place in
 * the queue or gets none. At most one alert of a kind in half an hour per running copy of the function. No user data in it.
 * Fail-open: nothing here ever holds back or breaks a reply.
 */
import { deliverToOwner } from "./ownerAlert.ts";
import { composeOwnerAlert, type OwnerAlertParts } from "./ownerAlertText.ts";
import { ownerChannels, type ProviderAlertOptions } from "./providerAlert.ts";

export const LOAD_ALERT = { messagesPerMinute: 150, longWaitMs: 15_000, windowMs: 30 * 60_000 } as const;

export type LoadAlertKind = "load_high" | "queue_wait" | "queue_full";

const PARTS: Record<LoadAlertKind, Omit<OwnerAlertParts, "marks">> = {
  load_high: {
    title: "наплыв, 150 сообщений за минуту",
    happened: "За одну минуту люди отправили 150 сообщений или больше.",
    effect: "Это около трёх четвертей того, что приложение сейчас успевает (примерно 200 в минуту). Если станет больше, люди начнут ждать в очереди.",
    action: "Один всплеск не страшен. Если это приходит часто, пора расширяться: перешлите сообщение разработчику.",
  },
  queue_wait: {
    title: "люди ждут ответа в очереди",
    happened: "Сообщение ждало своей очереди 15 секунд или дольше.",
    effect: "Ответы приходят, но с задержкой.",
    action: "Один раз не страшно. Если повторяется, перешлите сообщение разработчику: пора расширяться.",
  },
  queue_full: {
    title: "сообщение не дождалось очереди",
    happened: "Сообщение не дождалось своего места в очереди.",
    effect: "Человек увидел, что сейчас очень много людей. Сообщение не списано, отправить его нужно заново.",
    action: "Перешлите сообщение разработчику: сервер или лимит Cloud.ru уже не справляются.",
  },
};

const lastSentAt = new Map<LoadAlertKind, number>();

/** Test hook: forget what was sent. */
export function resetLoadAlertsForTests(): void {
  lastSentAt.clear();
}

async function sendLoadAlertSafely(kind: LoadAlertKind, measured: string, options: ProviderAlertOptions): Promise<boolean> {
  try {
    const now = options.now ?? Date.now();
    const previous = lastSentAt.get(kind);
    if (previous !== undefined && now - previous < LOAD_ALERT.windowMs) return false;
    const channels = ownerChannels(composeOwnerAlert({ ...PARTS[kind], marks: `${measured}, код ${kind}` }, new Date(now)), options);
    if (channels.length === 0) return false;
    // Marked before the call: many messages of the same moment must send one alert.
    lastSentAt.set(kind, now);
    await deliverToOwner(channels);
    return true;
  } catch {
    lastSentAt.delete(kind);
    return false;
  }
}

interface RpcClient {
  rpc(name: string): PromiseLike<{ data: unknown; error: unknown }>;
}

/** One more message has come. It is counted in the database (migration 152), because the turns may run in several workers. */
export async function noteReplyMessageSafely(client: RpcClient, options: ProviderAlertOptions = {}): Promise<boolean> {
  try {
    const { data, error } = await client.rpc("note_reply_message");
    if (error || typeof data !== "number" || data < LOAD_ALERT.messagesPerMinute) return false;
    return await sendLoadAlertSafely("load_high", `сообщений за эту минуту: ${data}`, options);
  } catch {
    return false;
  }
}

/** How the wait for a place ended (replyQueue.ts). */
export async function noteQueueWaitSafely(
  wait: { state: "taken" | "busy" | "unavailable"; waitedMs: number; places: number },
  options: ProviderAlertOptions = {},
): Promise<boolean> {
  const kind: LoadAlertKind | null = wait.state === "busy"
    ? "queue_full"
    : wait.state === "taken" && wait.waitedMs >= LOAD_ALERT.longWaitMs ? "queue_wait" : null;
  if (!kind) return false;
  return await sendLoadAlertSafely(kind, `ожидание ${Math.round(wait.waitedMs / 1000)} с, мест в очереди ${wait.places}`, options);
}
