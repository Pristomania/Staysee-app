/**
 * Known calm error/fallback strings — not real model replies.
 * Mirrors supabase/functions/_shared/cost.ts CALM_ERRORS (exact strings; do not edit here alone).
 */

/**
 * «The model does not answer» (Cloud.ru down or restarting): says what is going on and when to come back (02.12.2026).
 * The message is returned to the input and not spent for every plan (PR #273). Mirrors CALM_ERRORS.unavailable in cost.ts.
 */
export const UNAVAILABLE_REPLY =
  'Сейчас у меня технические работы — я ненадолго пропала. Обычно это занимает несколько минут. Твой текст остался в поле ввода, и сообщение не списалось из лимита. Загляни через 10–15 минут и отправь его ещё раз. Если я не отвечу больше часа, напиши в поддержку.';

/**
 * The same text before 03.12.2026 («не потрачено» left it unclear whether the text or the limit was meant). An old server (or an app opened
 * before the change) still sends it, and it must not be saved as a reply.
 */
const UNAVAILABLE_REPLY_BEFORE_03_12 =
  'Сейчас у меня технические работы — я ненадолго пропала. Обычно это занимает несколько минут. Твоё сообщение не потрачено и осталось в поле ввода: загляни через 10–15 минут и отправь его ещё раз. Если я не отвечу больше часа, напиши в поддержку.';

/** The app's own server is being updated (the gateway answers 502/503/504 for a moment). The wording is the owner's (03.12.2026). */
export const UPDATING_REPLY =
  'Стейси обновляется. Обычно это занимает 2–3 минуты. Твой текст остался в поле ввода, и сообщение не списалось из лимита. Попробуй отправить ещё раз через пару минут.';

/** The phone or computer cannot reach the app. */
export const NO_CONNECTION_REPLY =
  'Не получается связаться с приложением — возможно, пропал интернет. Проверь соединение и отправь сообщение ещё раз: твой текст остался в поле ввода, и сообщение не списалось из лимита.';

/** The general calm texts for a failure with no known cause. */
const GENERAL_FALLBACK_TEXTS: readonly string[] = [
  'Сейчас не могу ответить. Попробуй чуть позже.',
  'Что-то пошло не так. Я здесь, но попробуй ещё раз через момент.',
];

/** The text for a failed request that came back with an error code: an update takes a few minutes, anything else stays general. */
export function replyForHttpFailure(status: number): string {
  if (status === 502 || status === 503 || status === 504) return UPDATING_REPLY;
  return GENERAL_FALLBACK_TEXTS[Math.floor(Math.random() * GENERAL_FALLBACK_TEXTS.length)];
}

/** Edge CALM_ERRORS — exact match only. */
export const SERVER_CALM_ERROR_TEXTS: readonly string[] = [
  UNAVAILABLE_REPLY,
  'Ты уже много работаешь со мной сегодня. Дай себе немного пространства — завтра я снова здесь.',
  'Доступ временно ограничен. Если это ошибка, напиши нам.',
  'Похоже, запрос уже отправляется. Подожди секунду.',
  // No reply came together: the message is given back (migration 126), so it is shown as a failure, not saved as a reply.
  'Сейчас ответ не собрался достаточно надёжно. Давай попробуем ещё раз с этого места.',
  // The text before 02.12.2026: an old server (or an app opened before the change) still sends it, and it must not be saved as a reply.
  'Сейчас не могу ответить. Попробуй немного позже.',
  // The text before 03.12.2026 (see UNAVAILABLE_REPLY_BEFORE_03_12).
  UNAVAILABLE_REPLY_BEFORE_03_12,
];

/** Client-side fetch fallbacks (UI only). */
export const CLIENT_CALM_FALLBACK_TEXTS: readonly string[] = [
  ...GENERAL_FALLBACK_TEXTS,
  UPDATING_REPLY,
  NO_CONNECTION_REPLY,
];

const CALM_EXACT = new Set<string>([
  ...SERVER_CALM_ERROR_TEXTS,
  ...CLIENT_CALM_FALLBACK_TEXTS,
]);

/** True when content is a known calm fallback, not a model-generated reply. */
export function isServerCalmFallback(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed) return false;
  return CALM_EXACT.has(trimmed);
}

/** Classify HTTP 200 body from staysee-chat before treating as model success. */
export function classifyHttp200Content(content: string): {
  status: 'success' | 'server_fallback';
  content?: string;
  userMessage?: string;
} {
  const trimmed = content.trim();
  if (isServerCalmFallback(trimmed)) {
    return { status: 'server_fallback', userMessage: trimmed };
  }
  return { status: 'success', content: trimmed };
}
