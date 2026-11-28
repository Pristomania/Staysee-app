/**
 * A short alert to the founder (Telegram and, when switched on, e-mail) when the model host refuses the key or has no money left.
 * No user data in it. Fail-open: an alert that cannot be sent never breaks a reply. At most one alert of a kind in half an hour
 * per running copy of the function (a restart of the copy may repeat it; that is acceptable for a rare event).
 * The bot and the chat are the ones of the Memory V3 alerts (the same secrets).
 */

import { deliverToOwner, ownerAlertMailer, type OwnerMailer } from "./ownerAlert.ts";
import { composeOwnerAlert, type OwnerAlertParts } from "./ownerAlertText.ts";
import type { SwitchReason } from "./searchProviders.ts";

export type ProviderAlertKind = "balance_empty" | "key_rejected" | "search_balance_empty" | "search_key_rejected" | "search_failed" | "search_switched" | "memory_switched" | "aux_switched" | "voice_refused";

const TOP_UP = "Пополните баланс в кабинете Cloud.ru. Приложение заработает само.";
const TOP_UP_BACK = "Пополните Cloud.ru: приложение само вернётся на него в течение нескольких минут.";
// An empty balance answers 403 «Project not found», the same as a bad key (21.11.2026). The key on the server is a
// temporary one (made about 26.11.2026 for a month): change the date here when it is replaced.
const BALANCE_THEN_KEY =
  "Сначала проверьте баланс в кабинете Cloud.ru: при пустом балансе приходит такой же отказ. Если деньги есть, перешлите это сообщение разработчику: ключ на сервере временный, примерно до 26.12.2026.";
const REFUSED_MARKS = "ответ 401 или 403 (пустой баланс даёт 403 «Project not found»), настройка CLOUDRU_API_KEY";
// OpenRouter refuses the server in Russia («Access denied by security policy», seen 28.11.2026), so a switch to it is only
// an attempt: the request leaves Russia and nothing comes back.
const RESERVE_CLOSED = "С нашего сервера в России OpenRouter сейчас не отвечает, поэтому";

const PARTS: Record<ProviderAlertKind, OwnerAlertParts> = {
  balance_empty: {
    title: "на Cloud.ru закончились деньги",
    happened: "Cloud.ru отказался готовить ответ Стейси: на балансе нет денег.",
    effect: "Люди, скорее всего, видят «Сейчас не могу ответить»: запасная модель тоже на Cloud.ru.",
    action: TOP_UP,
    marks: "ответ 402, основной ответ чата",
  },
  key_rejected: {
    title: "Cloud.ru не принимает ключ или на балансе нет денег",
    happened: "Cloud.ru отклонил запрос ответа Стейси.",
    effect: "Люди, скорее всего, видят «Сейчас не могу ответить»: запасная модель тоже на Cloud.ru.",
    action: BALANCE_THEN_KEY,
    marks: `${REFUSED_MARKS}, основной ответ чата`,
  },
  // The small model and the reranker of the search in the past.
  search_balance_empty: {
    title: "на Cloud.ru закончились деньги, Стейси хуже вспоминает прежнее",
    happened: "Cloud.ru отказался искать по прошлым сообщениям: на балансе нет денег.",
    effect: "Стейси хуже вспоминает прежнее. Без денег не приходят и сами ответы.",
    action: TOP_UP,
    marks: "ответ 402, поиск «вспомни»",
  },
  search_key_rejected: {
    title: "Cloud.ru не принимает запросы поиска, Стейси хуже вспоминает прежнее",
    happened: "Cloud.ru отклонил запрос поиска по прошлым сообщениям.",
    effect: "Стейси хуже вспоминает прежнее.",
    action: BALANCE_THEN_KEY,
    marks: `${REFUSED_MARKS}, поиск «вспомни»`,
  },
  // Sent only when the reserve really answered.
  search_switched: {
    title: "поиск по прошлому идёт через запасной сервис за границей",
    happened: "Cloud.ru не принял запрос поиска (чаще всего закончились деньги), ответил запасной сервис OpenRouter.",
    effect: "Стейси вспоминает как обычно, но слова из переписки уходят за пределы России, а расход идёт с баланса OpenRouter.",
    action: TOP_UP_BACK,
    marks: "ответ 402 или 403, поиск «вспомни», запас OpenRouter",
  },
  // The next two are sent at the moment of the switch, before the reserve has answered.
  memory_switched: {
    title: "память может не записываться, Cloud.ru не принимает запросы",
    happened: "Cloud.ru не принял запрос фоновой памяти (чаще всего закончились деньги). Приложение пробует запасной путь через OpenRouter.",
    effect: `${RESERVE_CLOSED} новое о людях, скорее всего, не запоминается. При этой попытке слова из переписки уходят за пределы России.`,
    action: TOP_UP_BACK,
    marks: "ответ 402 или 403, фоновая память, запас OpenRouter",
  },
  aux_switched: {
    title: "картинки могут не читаться, Cloud.ru не принимает запросы",
    happened: "Cloud.ru не принял запрос для описания картинок и сжатия длинных сообщений (чаще всего закончились деньги). Приложение пробует запасной путь: Gemini через OpenRouter, то есть вне Cloud.ru.",
    effect: `${RESERVE_CLOSED} картинки, скорее всего, не читаются, а длинные сообщения не сжимаются. При этой попытке они уходят за пределы России.`,
    action: TOP_UP_BACK,
    marks: "ответ 402 или 403, картинки и сжатие, запас OpenRouter",
  },
  voice_refused: {
    title: "Cloud.ru не принимает запросы голоса",
    happened: "Cloud.ru отклонил запрос диктовки или озвучки (чаще всего закончились деньги).",
    effect: "Кнопка «Слушать» не работает, а диктовка переходит на распознавание в самом устройстве.",
    action: BALANCE_THEN_KEY,
    marks: "ответ 401, 402 или 403, настройка CLOUDRU_API_KEY, голос",
  },
  // The search by meaning failed (the database refused or the vector of the question could not be made). It was silent on
  // 21.11.2026 (a statement timeout under the person's own rights).
  search_failed: {
    title: "поиск по смыслу не сработал, Стейси хуже вспоминает прежнее",
    happened: "Приложение не смогло поискать в беседе по смыслу (сбой базы или подготовки вопроса).",
    effect: "Ответы приходят, но прошлое Стейси находит только по точным словам.",
    action: "Один раз не страшно. Если повторяется, перешлите это сообщение разработчику.",
    marks: "поиск «вспомни», журнал функции staysee-chat",
  },
};

/** The kind is added to the marks, so that a letter can be matched to the place in the code. */
function textOf(kind: ProviderAlertKind, now: number): string {
  const parts = PARTS[kind];
  return composeOwnerAlert({ ...parts, marks: `${parts.marks}, код ${kind}` }, new Date(now));
}

const BOT_TOKEN = /^\d{5,20}:[A-Za-z0-9_-]{20,100}$/;
const CHAT_ID = /^-?[1-9]\d{0,19}$/;
export const PROVIDER_ALERT_WINDOW_MS = 30 * 60_000;

const lastSentAt = new Map<ProviderAlertKind, number>();

export interface ProviderAlertOptions {
  now?: number;
  botToken?: string | null;
  chatId?: string | null;
  fetchImpl?: (url: string, init: { method: "POST"; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean }>;
  /** The letter to the owner; by default from the settings of the function, null when it is switched off. */
  mailer?: OwnerMailer | null;
}

/** Test hook: forget what was sent. */
export function resetProviderAlertsForTests(): void {
  lastSentAt.clear();
}

export async function sendProviderAlertSafely(kind: ProviderAlertKind, options: ProviderAlertOptions = {}): Promise<boolean> {
  try {
    const now = options.now ?? Date.now();
    const previous = lastSentAt.get(kind);
    if (previous !== undefined && now - previous < PROVIDER_ALERT_WINDOW_MS) return false;

    const botToken = options.botToken ?? (typeof Deno !== "undefined" ? Deno.env.get("STAYSEE_MEMORY_V3_ALERT_TELEGRAM_BOT_TOKEN") : undefined);
    const chatId = options.chatId ?? (typeof Deno !== "undefined" ? Deno.env.get("STAYSEE_MEMORY_V3_ALERT_TELEGRAM_CHAT_ID") : undefined);
    const telegram = typeof botToken === "string" && BOT_TOKEN.test(botToken) && typeof chatId === "string" && CHAT_ID.test(chatId);
    const mailer = options.mailer === undefined ? ownerAlertMailer() : options.mailer;
    if (!telegram && !mailer) return false;

    // Marked before the call: a second failure in the same moment must not send a second alert.
    lastSentAt.set(kind, now);
    const text = textOf(kind, now);
    const channels: Array<() => Promise<boolean>> = [];
    if (telegram) {
      const send = options.fetchImpl ?? ((url, init) => fetch(url, init));
      channels.push(async () => {
        const response = await send(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text }),
          signal: AbortSignal.timeout(3000),
        });
        return response.ok === true;
      });
    }
    if (mailer) channels.push(() => mailer(text));
    await deliverToOwner(channels);
    return true;
  } catch {
    return false;
  }
}


/**
 * Which alert the search raises after the small model or the reranker was asked.
 * A host answered through the reserve because Cloud.ru refused (or was left alone after a refusal): the calm «search_switched».
 * Nobody answered and Cloud.ru refused: the alert about the balance (402) or the key (401, 403): the remembering is worse.
 * Anything else (a timeout, an unreadable answer): no alert.
 */
export function searchAlertKind(outcome: {
  served: boolean;
  refusedStatus?: 401 | 402 | 403;
  switchedBecause?: SwitchReason;
}): ProviderAlertKind | null {
  if (outcome.served) return outcome.switchedBecause === "refused" || outcome.switchedBecause === "paused" ? "search_switched" : null;
  if (outcome.refusedStatus) return outcome.refusedStatus === 402 ? "search_balance_empty" : "search_key_rejected";
  return null;
}
