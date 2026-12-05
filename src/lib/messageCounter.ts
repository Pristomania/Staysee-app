import { formatDateRu } from './dateRu';
import { monthsPhrase, planFor } from './plans';

/**
 * The counter of messages the person sees in the cabinet and the warning before the end. It repeats the rules the
 * database applies when a message arrives (reserve_ai_request, migrations 085 to 088), so what is shown is what will
 * happen: a paid plan counts a period of its length from the first message; the free plan's messages come back
 * 3 calendar months after the last answered message; an unlimited account has no counter.
 *
 * Bought messages (migration 090) are added to what is left: they are spent after the plan's own messages.
 *
 * The hidden spending ceiling is not shown and not counted here: the person sees messages only.
 */

/** The warning starts when this many messages are left (and stays until the end). */
export const WARN_AT_REMAINING = 10;

/** The columns of the person's usage row the counter reads. Every one may be missing: the database may be older. */
export interface UsageRow {
  access_source?: 'manual' | 'purchase' | null;
  paid_access_until?: string | null;
  first_real_purchase_at?: string | null;
  tier?: string | null;
  period_requests_used?: number | null;
  period_started_at?: string | null;
  last_request_at?: string | null;
  unlimited_usage?: boolean | null;
  /** A number of conversations given by hand instead of the plan's (migration 087). */
  max_conversations_override?: number | null;
}

/** A pack of bought messages as the database stores it; every column may be missing. */
export interface PackRow {
  messages_left?: number | null;
  expires_at?: string | null;
  voided_at?: string | null;
}

export interface MessageCounter {
  renewalDisabled?: boolean;
  paidUntil?: Date | null;
  unlimited: boolean;
  total: number;
  used: number;
  /** The plan's own messages left. */
  remaining: number;
  /** Bought messages left (packs that are not expired and not voided). */
  packRemaining: number;
  /** Everything the person can still send: the plan's messages and the bought ones. */
  available: number;
  /** When the messages are renewed or come back; null when nothing is known to renew (a fresh period). */
  renewsAt: Date | null;
  /** True from WARN_AT_REMAINING messages available until the end. Never for an unlimited account. */
  warn: boolean;
}

const DAY_MS = 86_400_000;

/** Same as Postgres `timestamp + interval 'n months'`: a day that does not exist in the month becomes its last day. */
function addCalendarMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The bought messages that can still be spent: not used up, not voided, not expired. Same as reserve_ai_request. */
export function packMessagesLeft(packs: PackRow[] | null | undefined, now: Date = new Date()): number {
  let sum = 0;
  for (const pack of packs ?? []) {
    const left = Math.max(0, Math.floor(Number(pack.messages_left ?? 0)) || 0);
    const expires = parseDate(pack.expires_at);
    if (left > 0 && !pack.voided_at && expires && expires.getTime() > now.getTime()) sum += left;
  }
  return sum;
}

export function messageCounter(
  row: UsageRow | null | undefined,
  now: Date = new Date(),
  packs: PackRow[] | null | undefined = null,
): MessageCounter | null {
  if (!row) return null;
  const purchased = row.access_source === 'purchase' && row.unlimited_usage !== true;
  const purchasedEnd = parseDate(row.paid_access_until);
  const expired = purchased && (!purchasedEnd || purchasedEnd.getTime() <= now.getTime());
  const plan = planFor(expired ? 'free' : row.tier);
  const total = plan.messages;
  // A paid term that is over leaves nothing of the free messages.
  const stored = expired ? plan.messages : Math.max(0, Math.floor(Number(row.period_requests_used ?? 0)) || 0);
  const periodStart = parseDate(row.period_started_at);
  const lastRequest = parseDate(row.last_request_at);

  if (row.unlimited_usage === true) {
    const left = Math.max(0, total - stored);
    return { unlimited: true, total, used: stored, remaining: left, packRemaining: 0, available: left, renewsAt: null, warn: false };
  }

  let used = stored;
  let renewsAt: Date | null = null;
  const renewalDisabled = purchased || (plan.id === 'free' && !!row.first_real_purchase_at);

  if (!renewalDisabled && plan.renewAfterIdleMonths !== null) {
    // The free plan: counted from the last answered message (from the period start while nobody answered yet).
    const reference = lastRequest ?? periodStart;
    if (reference) {
      const comeBack = addCalendarMonths(reference, plan.renewAfterIdleMonths);
      if (now.getTime() >= comeBack.getTime()) used = 0;
      else renewsAt = comeBack;
    }
  } else if (!renewalDisabled && plan.periodDays !== null && periodStart) {
    // A paid plan: a period of its length; after it a new one starts with the next message.
    const end = new Date(periodStart.getTime() + plan.periodDays * DAY_MS);
    if (now.getTime() - periodStart.getTime() > plan.periodDays * DAY_MS) used = 0;
    else renewsAt = end;
  }

  const remaining = Math.max(0, total - used);
  const packRemaining = packMessagesLeft(packs, now);
  const available = remaining + packRemaining;
  return { unlimited: false, total, used: Math.min(used, total), remaining, packRemaining, available, renewsAt, warn: available <= WARN_AT_REMAINING, renewalDisabled, paidUntil: purchased && !expired ? purchasedEnd : null };
}

/** "сообщение", "сообщения", "сообщений" for the number. */
export function pluralMessages(count: number): string {
  const n = Math.abs(Math.floor(count));
  const last = n % 10;
  if (n % 100 >= 11 && n % 100 <= 14) return 'сообщений';
  if (last === 1) return 'сообщение';
  if (last >= 2 && last <= 4) return 'сообщения';
  return 'сообщений';
}

/** The line of the counter in the cabinet. */
export function counterLine(counter: MessageCounter): string {
  if (counter.unlimited) return 'Без ограничений';
  if (counter.available === 0) return 'Сообщения закончились';
  // The plan's messages are spent first; the bought ones are named on their own.
  if (counter.packRemaining === 0) return `Осталось ${counter.remaining} из ${counter.total} ${pluralMessages(counter.total)}`;
  if (counter.remaining === 0) return `Осталось ${counter.packRemaining} ${pluralMessages(counter.packRemaining)} из докупленных`;
  return `Осталось ${counter.remaining} из ${counter.total} ${pluralMessages(counter.total)} · докупленных ${counter.packRemaining}`;
}

/**
 * The counter of the cabinet and of the tariffs screen line by line, so that nothing breaks in the middle of a block: the plan's messages,
 * and the bought ones on a line of their own only when there are some (owner's remark of 05.12.2026).
 */
export function counterLines(counter: MessageCounter): string[] {
  if (counter.unlimited || counter.available === 0 || counter.packRemaining === 0 || counter.remaining === 0) return [counterLine(counter)];
  return [
    `Осталось ${counter.remaining} из ${counter.total} ${pluralMessages(counter.total)}`,
    `Докупленных: ${counter.packRemaining} ${pluralMessages(counter.packRemaining)}`,
  ];
}

/**
 * The warning above the composer, from ten messages left. When nothing is left the day the new ones come is named, so
 * that the person can look again in a month and see the same day.
 */
export function lowMessagesLine(counter: MessageCounter, now: Date = new Date()): string {
  if (counter.available === 0) {
    return counter.renewsAt
      ? `Сообщения закончились. Новые будут доступны ${formatDateRu(counter.renewsAt, now)}`
      : 'Сообщения закончились';
  }
  if (counter.available === 1) return 'Остаётся 1 сообщение';
  return `Осталось ${counter.available} ${pluralMessages(counter.available)}`;
}

/**
 * When the messages return or renew; an empty line when nothing is known. Once the plan's own messages are spent it is
 * the exact day. While some are left the free plan keeps the general words: its day moves with every answered message,
 * so a date would be a promise that changes.
 */
export function renewalLine(counter: MessageCounter, tier: unknown, now: Date = new Date()): string {
  if (counter.unlimited) return '';
  if (counter.paidUntil) return `Оплачен до ${new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Moscow'}).format(counter.paidUntil)}`;
  if (counter.renewalDisabled) return '';
  const plan = planFor(tier);
  if (counter.remaining === 0 && counter.renewsAt) {
    return `Новые ${plan.messages} ${pluralMessages(plan.messages)} будут доступны ${formatDateRu(counter.renewsAt, now)}`;
  }
  if (plan.renewAfterIdleMonths !== null) {
    return `Новые ${plan.messages} ${pluralMessages(plan.messages)} появятся через ${monthsPhrase(plan.renewAfterIdleMonths)} после последнего сообщения`;
  }
  if (!counter.renewsAt) return '';
  return `Обновится ${formatDateRu(counter.renewsAt, now)}`;
}

/**
 * The same line for the top block of the tariffs screen, except the paid-until date: the subscription card below it already says
 * "Доступ оплачен до …", and the date twice on one screen read as two subscriptions (owner's remark of 05.12.2026).
 */
export function tariffsRenewalLine(counter: MessageCounter, tier: unknown, now: Date = new Date()): string {
  if (!counter.unlimited && counter.paidUntil) return '';
  return renewalLine(counter, tier, now);
}

/**
 * What a refused message is answered with when nothing is left and the day the messages come back is known; null
 * otherwise (the server's own calm text is shown). Calm: no money, no numbers except the day.
 */
export function exhaustedReply(counter: MessageCounter, tier: unknown, now: Date = new Date(), serverMessage?: string): string | null {
  if (serverMessage?.trim()) return serverMessage;
  if (!counter.unlimited && counter.available === 0 && counter.renewalDisabled) return 'Сообщения закончились. Беседа сохранена.';
  if (counter.unlimited || counter.available > 0 || !counter.renewsAt) return null;
  const plan = planFor(tier);
  const fresh = `Новые ${plan.messages} ${pluralMessages(plan.messages)} будут доступны ${formatDateRu(counter.renewsAt, now)}.`;
  return plan.renewAfterIdleMonths !== null
    ? `Бесплатные сообщения закончились. ${fresh} Чтобы продолжить раньше, нужен тариф.`
    : `Сообщения на этот месяц закончились. ${fresh}`;
}
