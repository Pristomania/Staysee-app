/**
 * A person stopped by the hidden spending ceiling before their messages ran out (approved 28-29.11.2026): the owner is
 * told at once, and again when the person presses «Сообщить в поддержку». The letter carries the account number only,
 * in its last line: the owner finds the person in the admin panel and gives the resource back.
 */
import { deliverToOwner } from "./ownerAlert.ts";
import { composeOwnerAlert } from "./ownerAlertText.ts";
import { ownerChannels, type ProviderAlertOptions } from "./providerAlert.ts";

export type SpendCeilingEvent = "hit" | "asked";

const WINDOW_MS: Record<SpendCeilingEvent, number> = { hit: 12 * 3_600_000, asked: 10 * 60_000 };
const ACTION = "Откройте админ-панель, найдите человека по номеру аккаунта из последней строки и, если хотите, чтобы он продолжил, нажмите «Восстановить ресурс».";

const TEXTS = {
  hit: {
    title: "у человека сработал предел расходов раньше, чем кончились сообщения",
    happened: "Приложение остановило отправку: расход на этого человека дошёл до предела тарифа, а сообщения ещё есть.",
    effect: "Человек видит, что приложение в бета-тестировании, и кнопку «Сообщить в поддержку».",
    code: "spend_ceiling",
  },
  asked: {
    title: "человек просит восстановить отправку сообщений",
    happened: "Человек, остановленный пределом расходов, нажал «Сообщить в поддержку».",
    effect: "Он ждёт, что отправку сообщений восстановят.",
    code: "spend_ceiling_asked",
  },
} as const;

const lastSentAt = new Map<string, number>();

/** Test hook: forget what was sent. */
export function resetSpendCeilingAlertsForTests(): void {
  lastSentAt.clear();
}

/** True when the owner has it (now or a moment ago); false when nothing could be sent. */
export async function sendSpendCeilingAlertSafely(userId: string, event: SpendCeilingEvent, options: ProviderAlertOptions = {}): Promise<boolean> {
  const key = `${event}:${userId}`;
  try {
    const now = options.now ?? Date.now();
    const previous = lastSentAt.get(key);
    if (previous !== undefined && now - previous < WINDOW_MS[event]) return false;
    const { code, ...parts } = TEXTS[event];
    const channels = ownerChannels(composeOwnerAlert({ ...parts, action: ACTION, marks: `код ${code}, аккаунт ${userId}` }, new Date(now)), options);
    if (channels.length === 0) return false;
    lastSentAt.set(key, now);
    await deliverToOwner(channels);
    return true;
  } catch {
    lastSentAt.delete(key);
    return false;
  }
}
