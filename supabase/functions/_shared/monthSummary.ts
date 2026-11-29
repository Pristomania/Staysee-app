/**
 * «Итоги месяца» of one conversation (the premium plan), as in the trial the owner approved on 28.11.2026:
 *  - the model gets only the person's own messages. With Stacy's replies in, words of a described picture came back as
 *    the person's;
 *  - every quote is compared with the messages word for word, one correction is asked for, and what still does not match
 *    loses its quote marks: the page never shows invented words as the person's own.
 * The report at the end of the free messages («Твои итоги и открытия», 29.11.2026) is made the same way, over
 * everything the person wrote, with its own sections.
 *
 * No imports: the cases run it in plain Node.
 */

export const MONTH_SUMMARY = {
  windowDays: 30,
  /** Fewer messages of the person than this and there is nothing to look back at. */
  minMessages: 10,
  /** The most of the person's text one request carries, in characters. */
  maxChars: 100_000,
  /** A correction is asked for only when the first answer came sooner than this: the work must end in time. */
  correctOnlyWithinMs: 120_000,
  minAnswerChars: 200,
} as const;

export interface OwnMessage {
  content: string;
  createdAt: string;
}

export interface SummaryChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** The rules of the trial the owner approved: true for both looks back. How days are named differs. */
const rules = (days: string, quotes: string) => `Правила:
- Тебе даны только сообщения самого человека, без твоих ответов. Если по сообщению непонятно, на что оно отвечает или о чём речь (например, о присланной картинке, которую ты здесь не видишь), не истолковывай его и не достраивай.
- Ничего не придумывай: ни событий, ни чувств, ни закономерностей, которых нет в словах человека. Если материала для раздела мало, скажи это прямо и напиши короче.
- ${days}
- Цитаты в «кавычках-ёлочках»: один непрерывный кусок одного сообщения, буква в букву${quotes}. Ничего внутри не исправляй, не склеивай, не меняй окончания. Названия и свои формулировки в «ёлочки» не бери.
- Всё, что в сообщении идёт после строки «Из файла «название»:», это присланный документ, а не слова человека о себе: не цитируй оттуда и не выдавай это за его переживания.
- Проверки приложения и просьбы вроде «запомни» не выдавай за личные переживания; если заметная часть сообщений это проверки, скажи об этом одной фразой.
- Не ставь диагнозов и не давай советов, о которых не просили.
- Пиши по-русски, тепло и просто, на «ты», в том роде, в каком человек говорит о себе; если непонятно, без родовых форм.`;

const MONTH_PROMPT = `Ты Стейси. Напиши для человека личный разбор месяца по его сообщениям тебе. Человек перечитает его и, если захочет, покажет психологу.

${rules("Дата перед сообщением это день, когда человек это написал, а не обязательно день события.", ", рядом дата в виде ДД.ММ")}

Разделы с заголовками:
## Коротко о месяце
2–4 предложения.
## Что было важным
До 5 пунктов: суть, дата, дословная цитата.
## Что менялось
Только то изменение, которое видно по датам; иначе напиши, что явных изменений не видно.
## Что повторялось
Темы, к которым человек возвращался, с датами.
## Два вопроса на следующий месяц`;

const TRIAL_PROMPT = `Ты Стейси. Напиши для человека, что ты уже поняла о нём по его сообщениям тебе за всё это время.

${rules("Дата перед сообщением нужна только тебе, чтобы видеть порядок. Дат в тексте не пиши: ни чисел, ни названий месяцев.", "")}
- Не упоминай оплату, тарифы, лимит сообщений и платные возможности.
- Начинай сразу с заголовка первого раздела: без приветствия, вступления и заключения.
- Весь текст короткий.

Разделы с заголовками:
## Что повторялось
Темы, к которым человек возвращался.
## Что изменилось
Только то изменение, которое видно по порядку сообщений; иначе напиши, что явных изменений пока не видно.
## Что запомнилось
3–5 пунктов: суть и дословная цитата.
## На что обратить внимание
2–3 открытых вопроса, которые человек может задать себе. Каждый опирается на то, что он писал сам. Только вопросы: без советов, оценок и выводов за него.`;

/** What is looked back at and in what words. */
export interface LookBack {
  system: string;
  /** null: the whole history. */
  windowDays: number | null;
  minMessages: number;
  /** false: the model answers without long thinking, many times faster. */
  thinking: boolean;
  /** The first line of what the model is given. */
  header(period: string): string;
}

export const MONTH_LOOK_BACK: LookBack = {
  system: MONTH_PROMPT,
  windowDays: MONTH_SUMMARY.windowDays,
  minMessages: MONTH_SUMMARY.minMessages,
  thinking: true,
  header: (period) => `Сообщения человека за ${period} (одна беседа).`,
};

export const TRIAL_REPORT: LookBack = {
  system: TRIAL_PROMPT,
  windowDays: null,
  // The free messages are thirty: five of the person's own are already something to look at.
  minMessages: 5,
  // The person waits for it on the screen (155 s with thinking on, 29.11.2026).
  thinking: false,
  header: (period) => `Сообщения человека за всё время (${period}, одна беседа).`,
};

/** "02.11": the day in Moscow time, the way the person saw it. */
function dayOf(iso: string): string {
  const day = new Date(new Date(iso).getTime() + 3 * 3_600_000);
  return `${String(day.getUTCDate()).padStart(2, "0")}.${String(day.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Whole messages spread over the whole span, as many as fit; the order of time is kept. */
export function selectMessages(messages: OwnMessage[], maxChars: number): { chosen: OwnMessage[]; all: boolean } {
  const total = messages.reduce((sum, message) => sum + message.content.length, 0);
  if (total <= maxChars) return { chosen: messages, all: true };
  const share = maxChars / total;
  const chosen: OwnMessage[] = [];
  let used = 0;
  // What this share of the text so far entitles us to, less what is already taken.
  let owed = 0;
  for (const message of messages) {
    const length = message.content.length;
    owed += length * share;
    if (owed >= length / 2 && used + length <= maxChars) {
      chosen.push(message);
      used += length;
      owed -= length;
    }
  }
  return { chosen, all: false };
}

export function buildMonthRequest(messages: OwnMessage[], all: boolean, about: LookBack = MONTH_LOOK_BACK): SummaryChatMessage[] {
  const period = `${dayOf(messages[0].createdAt)}–${dayOf(messages[messages.length - 1].createdAt)}`;
  const part = all ? "" : " Здесь только часть сообщений за этот срок, взятая равномерно.";
  const transcript = messages.map((message) => `[${dayOf(message.createdAt)}] ${message.content}`).join("\n");
  return [
    { role: "system", content: about.system },
    { role: "user", content: `${about.header(period)}${part}\n\n${transcript}` },
  ];
}

const QUOTE = /«([^»]{2,})»/g;

const flat = (text: string) =>
  text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim().replace(/^[\s.…,!?]+|[\s.…,!?]+$/g, "");

function quoteMatches(messages: OwnMessage[]): (quote: string) => boolean {
  const own = messages.map((message) => flat(message.content));
  return (quote) => {
    const wanted = flat(quote);
    return wanted.length > 0 && own.some((content) => content.includes(wanted));
  };
}

export function unmatchedQuotes(text: string, messages: OwnMessage[]): string[] {
  const matches = quoteMatches(messages);
  return [...text.matchAll(QUOTE)].map((found) => found[1]).filter((quote) => !matches(quote));
}

export function stripUnmatchedQuotes(text: string, messages: OwnMessage[]): string {
  const matches = quoteMatches(messages);
  return text.replace(QUOTE, (whole, quote: string) => (matches(quote) ? whole : quote));
}

function correctionRequest(wrong: string[]): string {
  return `Эти цитаты не совпадают буква в букву ни с одним сообщением человека:\n${wrong.map((quote) => `- ${quote}`).join("\n")}\nПерепиши разбор целиком: каждую такую цитату замени на точный непрерывный отрывок из одного сообщения или перескажи без «ёлочек», если смысл точно есть в сообщениях; иначе убери это утверждение. Остальное не меняй.`;
}

/**
 * The summary of these messages. `ask` calls the model and throws when there is no complete answer.
 * Throws when the model gave nothing that can be a summary.
 */
export async function makeMonthSummary(
  messages: OwnMessage[],
  ask: (request: SummaryChatMessage[]) => Promise<string>,
  now: () => number = Date.now,
  about: LookBack = MONTH_LOOK_BACK,
): Promise<string> {
  const { chosen, all } = selectMessages(messages, MONTH_SUMMARY.maxChars);
  const request = buildMonthRequest(chosen, all, about);
  const started = now();
  let text = (await ask(request)).trim();
  if (text.length < MONTH_SUMMARY.minAnswerChars) throw new Error("summary_too_short");

  const wrong = unmatchedQuotes(text, chosen);
  if (wrong.length > 0 && now() - started <= MONTH_SUMMARY.correctOnlyWithinMs) {
    try {
      const corrected = (await ask([...request, { role: "assistant", content: text }, { role: "user", content: correctionRequest(wrong) }])).trim();
      if (corrected.length >= MONTH_SUMMARY.minAnswerChars) text = corrected;
    } catch {
      // The first answer stays; its wrong quotes lose their marks below.
    }
  }
  return stripUnmatchedQuotes(text, chosen);
}
