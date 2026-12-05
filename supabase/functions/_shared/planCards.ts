/**
 * What stands on the three tariff cards, in the app and on the site (the owner's texts of 30.11.2026). The order inside
 * a card: what it is for, what it can do, how much of it, the way to take it. What a plan does not have is listed
 * quietly, for comparison.
 *
 * The numbers come from the tariff constructor, so a card cannot promise another volume than the plan gives.
 * Shared by the site's pages and the app (src/lib/planCards.ts).
 */
import { PLANS, monthsPhrase, type Plan, type PlanId } from "./plans.ts";

/** A paid plan is a subscription with automatic charges (owner's decision of 30.11.2026); packs are bought once. */
export const SUBSCRIPTION_NOTE = "Формат: подписка, списание каждые 30 дней, отключить можно в любой момент.";

export const VOLUME_TITLE = "Включено:";

export interface PlanCard {
  title: string;
  /** What the plan is for. */
  value: string;
  /** What it can do. */
  features: string[];
  /** How much of it: the paid plans only. */
  volume: string[];
  /** What it does not have: shown quieter. */
  excluded: string[];
  /** The way to take it. */
  button: string;
  /** The small words under the button. */
  footnote: string | null;
}

const group = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

function counted(count: number, one: string, few: string, many: string): string {
  const last = count % 10;
  const word = count % 100 >= 11 && count % 100 <= 14 ? many : last === 1 ? one : last >= 2 && last <= 4 ? few : many;
  return `${group(count)} ${word}`;
}

const messages = (plan: Plan) => counted(plan.messages, "сообщение", "сообщения", "сообщений");
const rooms = (plan: Plan) => counted(plan.maxConversations, "беседа", "беседы", "бесед");
const volumeOf = (plan: Plan, voice: string) => [
  messages(plan),
  rooms(plan),
  counted(plan.picturesPerPeriod, "изображение", "изображения", "изображений"),
  counted(plan.filesPerPeriod, "документ", "документа", "документов"),
  voice,
];

const BOTH_PAID_START = ["Помнит важные факты о тебе между беседами", "Память можно посмотреть, удалить лишнее или отключить", "Итоги недели: изменения и повторения"];
const BOTH_PAID_MEDIA = ["Можно разбирать изображения и скриншоты", "Можно прикреплять документы", "Можно говорить вместо того, чтобы печатать"];
const PRIORITY = "Приоритетный доступ при высокой нагрузке";

/**
 * freeRenewable: false for a person who has bought something (the free messages do not come back), null while it is not
 * known yet. Nothing is passed on the site.
 */
export function planCard(id: PlanId, options?: { freeRenewable?: boolean | null }): PlanCard {
  const plan = PLANS[id];
  if (id === "free") {
    const renewable = options?.freeRenewable;
    return {
      title: plan.label,
      value: "Для знакомства",
      features: [
        "Память текущей беседы",
        renewable === false ? "Бесплатные сообщения не возобновляются после покупки"
          : renewable === null ? "Проверяем доступные сообщения"
            : messages(plan),
        rooms(plan),
      ],
      volume: [],
      excluded: ["Память между беседами", "Итоги недели и месяца", "Изображения и документы", "Диктовка и прослушивание", "Приоритетный доступ"],
      button: "Попробовать Стэйси",
      footnote: renewable === false || renewable === null ? null
        : `Если покупок ещё не было, следующие ${messages(plan)} становятся доступны через ${monthsPhrase(plan.renewAfterIdleMonths ?? 3)} после последнего сообщения.`,
    };
  }
  if (id === "basic") {
    return {
      title: plan.label,
      value: "Для поддержки",
      features: ["Больше памяти внутри беседы", ...BOTH_PAID_START, ...BOTH_PAID_MEDIA, PRIORITY],
      volume: volumeOf(plan, `${counted(plan.voiceMinutes, "минута", "минуты", "минут")} диктовки`),
      excluded: ["Итоги месяца", "Прослушивание ответов", "Выбор голоса"],
      button: "Выбрать тариф",
      footnote: SUBSCRIPTION_NOTE,
    };
  }
  return {
    title: plan.label,
    value: "Для глубокого участия",
    features: [
      "Максимум памяти внутри беседы",
      "Помнит больше деталей продолжительного разговора",
      ...BOTH_PAID_START,
      "Итоги месяца: важные изменения и повторяющиеся темы",
      ...BOTH_PAID_MEDIA,
      "Можно слушать ответы Стэйси",
      "Выбор голоса",
      PRIORITY,
    ],
    // One pool of minutes for the dictation and the listening.
    volume: volumeOf(plan, `${counted(plan.voiceMinutes, "минута", "минуты", "минут")} на диктовку и прослушивание вместе`),
    excluded: [],
    button: "Выбрать Премиум",
    footnote: SUBSCRIPTION_NOTE,
  };
}
