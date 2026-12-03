/**
 * The daily reading of the server's journals (scripts/security-watch.mjs, 29.11.2026) sends here only the kind of what it
 * saw and how many times. The words are fixed here, so nothing from outside gets into a message to the owner.
 */
import { composeOwnerAlert } from "./ownerAlertText.ts";

const LINES = {
  password_tries: (n: number) => `кто-то подбирал пароль к приложению: ${n} неудачных попыток за сутки`,
  admin_call: (n: number) => `чужой адрес получил ответ от служебной функции базы (деньги или админка): ${n} раз`,
  maintenance_call: (n: number) => `чужой адрес получил ответ от служебной программы сервера: ${n} раз`,
  flood: (n: number) => `сервер притормаживал слишком частые запросы: ${n} раз за сутки`,
  ssh_login: (n: number) => `был вход на сервер с незнакомым ключом или по паролю: ${n} раз`,
  keys_changed: (n: number) => `изменился список ключей, которыми входят на сервер (${n})`,
  spend: (n: number) => `у некоторых аккаунтов расход за сутки больше 300 ₽: ${n}`,
  backup: () => "ежедневная копия базы не сделана или повреждена",
  offsite_backup: () => "ночная копия базы не отправлена в Яндекс",
} as const;

export type SecurityFinding = { code: keyof typeof LINES; count: number };

export function parseFindings(body: unknown): SecurityFinding[] | null {
  const list = (body as { findings?: unknown } | null)?.findings;
  if (!Array.isArray(list) || list.length === 0 || list.length > 20) return null;
  const found: SecurityFinding[] = [];
  for (const item of list) {
    const { code, count } = (item ?? {}) as { code?: unknown; count?: unknown };
    if (typeof code !== "string" || !Object.hasOwn(LINES, code) || !Number.isSafeInteger(count) || (count as number) < 1) return null;
    found.push({ code: code as SecurityFinding["code"], count: count as number });
  }
  return found;
}

/** Sent once when the watch is switched on, so that the way to the owner is seen to work. */
export function composeSecurityHello(at: Date): string {
  return composeOwnerAlert({
    title: "разбор журналов подключён",
    happened: "Это проверочное сообщение: ничего плохого не произошло.",
    effect: "Раз в сутки, около 9:00 по Москве, сервер читает свои журналы и пишет вам, только если нашёл подозрительное.",
    action: "Ничего делать не нужно.",
    marks: "разбор журналов, проверка связи",
  }, at);
}

export function composeSecurityNotice(findings: SecurityFinding[], at: Date): string {
  if (findings.every((finding) => finding.code === "backup")) {
    return composeOwnerAlert({
      title: "не сделана копия базы",
      happened: "Ночная копия переписок и аккаунтов не появилась или повреждена.",
      effect: "Если сейчас что-то сломается, пропадёт всё, что появилось после последней целой копии.",
      action: "Перешлите это сообщение разработчику.",
      marks: "разбор журналов, код backup",
    }, at);
  }
  if (findings.every((finding) => finding.code === "offsite_backup")) {
    return composeOwnerAlert({
      title: "копия базы не ушла в Яндекс",
      happened: "Ночная копия на самом сервере есть, а вторая, вне сервера, не отправилась.",
      effect: "Если пропадёт сам сервер, пропадёт всё, что появилось после последней отправленной копии.",
      action: "Перешлите это сообщение разработчику.",
      marks: "разбор журналов, код offsite_backup",
    }, at);
  }
  return composeOwnerAlert({
    title: "проверка журналов нашла подозрительное",
    happened: findings.map(({ code, count }) => `• ${LINES[code](count)}`).join("\n"),
    effect: "Это может быть чья-то проверка защиты из интернета, а может быть и ваша или моя работа. Само сообщение не значит, что кто-то проник.",
    action: "Перешлите это сообщение разработчику. Если вы сами в это время ничего не делали на сервере и пришло «вход на сервер», напишите сразу.",
    marks: `разбор журналов, коды ${findings.map((finding) => finding.code).join(", ")}`,
  }, at);
}

// ── The term of a key (03.12.2026) ─────────────────────────────────────────────
// The keys of the model hosts are made for a term (Cloud.ru: at most a year). The daily watch counts the days left to the dates it was given
// and sends here only the name of the key and the number of days; the words are fixed here.

const KEYS = {
  cloudru: {
    name: "ключ Cloud.ru (ответы Стейси, память, голос)",
    effect: "ответы Стейси пойдут через запасной вариант на Яндексе (он слабее и дороже), а голос, картинки и поиск «вспомни» перестанут работать",
    cabinet: "Cloud.ru",
  },
  yandex: {
    name: "ключ Яндекса (запасной вариант ответов, памяти и голоса)",
    effect: "запасной вариант перестанет работать: пока Cloud.ru в порядке, это не видно, но при его сбое Стейси не ответит",
    cabinet: "Яндекса",
  },
  postbox: {
    name: "ключ почты Яндекса Postbox (письма людям и вам)",
    effect: "письма перестанут уходить: подтверждение и вход по почте, смена пароля у людей и письма-оповещения вам; оповещения в Telegram продолжатся",
    cabinet: "Яндекса",
  },
  yandex_backup: {
    name: "ключ ночных копий базы в Яндекс",
    effect: "ночные копии перестанут уходить в Яндекс и останутся только на самом сервере",
    cabinet: "Яндекса",
  },
} as const;

export type KeyReminder = { key: keyof typeof KEYS; days: number };

/** More than a year ahead or behind is a mistake in the list of dates, not a reminder. */
const MAX_KEY_DAYS = 400;

export function parseKeyReminders(body: unknown): KeyReminder[] | null {
  const list = (body as { keys?: unknown } | null)?.keys;
  if (!Array.isArray(list) || list.length === 0 || list.length > 10) return null;
  const found: KeyReminder[] = [];
  for (const item of list) {
    const { key, days } = (item ?? {}) as { key?: unknown; days?: unknown };
    if (typeof key !== "string" || !Object.hasOwn(KEYS, key) || !Number.isSafeInteger(days) || Math.abs(days as number) > MAX_KEY_DAYS) return null;
    found.push({ key: key as KeyReminder["key"], days: days as number });
  }
  return found;
}

function dayWord(count: number): string {
  const last = count % 10;
  const tens = count % 100;
  if (last === 1 && tens !== 11) return "день";
  if (last >= 2 && last <= 4 && !(tens >= 12 && tens <= 14)) return "дня";
  return "дней";
}

function daysPhrase(days: number): string {
  if (days === 0) return "срок заканчивается сегодня";
  if (days < 0) return `срок закончился ${-days} ${dayWord(-days)} назад`;
  const last = days % 10;
  const tens = days % 100;
  return last === 1 && tens !== 11 ? `остался ${days} день` : `осталось ${days} ${dayWord(days)}`;
}

export function composeKeyExpiryNotice(reminders: KeyReminder[], at: Date): string {
  const over = reminders.some(({ days }) => days < 0);
  const effects = [...new Set(reminders.map(({ key }) => KEYS[key].effect))];
  const cabinets = [...new Set(reminders.map(({ key }) => KEYS[key].cabinet))];
  return composeOwnerAlert({
    title: over ? "срок ключа закончился" : "срок ключа скоро закончится",
    happened: reminders.map(({ key, days }) => `• ${KEYS[key].name}: ${daysPhrase(days)}`).join("\n"),
    effect: `Без нового ключа ${effects.join("; ")}.`,
    action: `Создайте новый ключ в кабинете ${cabinets.join(" и ")} и скажите разработчику, чтобы его заменили. Старый ключ не удаляйте, пока его не заменили.${over ? "" : " Приложение пока работает как обычно."}`,
    marks: `проверка сроков ключей, ${reminders.map(({ key }) => key).join(", ")}`,
  }, at);
}
